import { and, asc, eq, inArray, isNotNull, isNull, lt, notInArray, sql } from "drizzle-orm";
import { s, type Db } from "@sbvg/db";
import { processCaptureJob, recoverStaleJobs, type WorkerDeps } from "./processor";

/**
 * Database-backed queue. A capture job row with status QUEUED *is* the queued message, so run
 * creation and enqueueing are one transaction by construction (no Redis, no outbox).
 * Workers claim jobs with a conditional UPDATE (see processCaptureJob), so any number of
 * concurrent drainers — local worker loops or Netlify Function invocations — are safe.
 */
export async function nextQueuedJobIds(db: Db, runId?: string, limit = 5): Promise<string[]> {
  const rows = await db
    .select({ id: s.captureJobs.id })
    .from(s.captureJobs)
    .innerJoin(s.testRuns, eq(s.testRuns.id, s.captureJobs.runId))
    .where(and(eq(s.captureJobs.status, "QUEUED"), eq(s.testRuns.cancelRequested, false), runId ? eq(s.captureJobs.runId, runId) : undefined))
    .orderBy(asc(s.captureJobs.createdAt), asc(s.captureJobs.id))
    .limit(limit);
  return rows.map((r) => r.id);
}

export async function countQueued(db: Db, runId?: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(s.captureJobs)
    .where(and(inArray(s.captureJobs.status, ["QUEUED", "RUNNING"]), runId ? eq(s.captureJobs.runId, runId) : undefined));
  return row?.n ?? 0;
}

export interface DrainOptions {
  /** Absolute time (ms since epoch) by which this call must return. */
  deadline: number;
  /** Do not start another capture unless at least this much time is left. */
  minRemainingMs: number;
  runId?: string;
  maxJobs?: number;
  recoverStale?: boolean;
}

export interface DrainResult {
  processed: number;
  outcomes: string[];
  /** QUEUED + RUNNING jobs left (for the run when runId is given). */
  remaining: number;
  /** An infrastructure error stopped this call early; callers should back off before retrying. */
  errored: boolean;
}

export async function drainQueue(deps: WorkerDeps, opts: DrainOptions): Promise<DrainResult> {
  if (opts.recoverStale !== false) await recoverStaleJobs(deps.db, deps.env.STALE_JOB_MS);
  const outcomes: string[] = [];
  let guard = 0;
  let misses = 0;
  while (guard++ < 200) {
    if (opts.maxJobs !== undefined && outcomes.length >= opts.maxJobs) break;
    if (Date.now() + opts.minRemainingMs > opts.deadline) break;
    const ids = await nextQueuedJobIds(deps.db, opts.runId);
    if (!ids.length) break;
    let claimed = false;
    for (const id of ids) {
      let r: Awaited<ReturnType<typeof processCaptureJob>>;
      try {
        r = await processCaptureJob(deps, id);
      } catch (e) {
        // Infrastructure error (browser crash, storage/DB hiccup): put the job back for a bounded retry.
        deps.log.error("job.error", { captureJobId: id, err: String((e as Error).stack ?? e) });
        await deps.db
          .update(s.captureJobs)
          .set({ status: "QUEUED" })
          .where(and(eq(s.captureJobs.id, id), eq(s.captureJobs.status, "RUNNING"), lt(s.captureJobs.attempts, 3)));
        await recoverStaleJobs(deps.db, 0, id); // attempts exhausted → mark FAILED and finalize the run
        outcomes.push("error");
        // Stop this call so the next attempt happens after a back-off instead of immediately.
        return { processed: outcomes.filter((o) => o !== "error").length, outcomes, remaining: await countQueued(deps.db, opts.runId), errored: true };
      }
      if (r !== "skipped") {
        outcomes.push(r);
        claimed = true;
        break;
      }
    }
    if (!claimed && ++misses > 3) break; // repeatedly beaten by other drainers — let them finish
  }
  return { processed: outcomes.length, outcomes, remaining: await countQueued(deps.db, opts.runId), errored: false };
}

/** Delete expired non-baseline artifacts (never baseline-referenced or legal-hold ones). */
export async function sweepRetention(deps: WorkerDeps, limit = 100): Promise<number> {
  const { db, storage } = deps;
  const referenced = db.select({ id: s.baselineItems.artifactId }).from(s.baselineItems);
  const expired = await db
    .select({ id: s.screenshotArtifacts.id, key: s.screenshotArtifacts.storageKey })
    .from(s.screenshotArtifacts)
    .where(
      and(
        isNotNull(s.screenshotArtifacts.retainUntil),
        lt(s.screenshotArtifacts.retainUntil, new Date()),
        eq(s.screenshotArtifacts.legalHold, false),
        isNull(s.screenshotArtifacts.deletedAt),
        notInArray(s.screenshotArtifacts.id, referenced),
      ),
    )
    .limit(limit);
  for (const a of expired) {
    await storage.delete(a.key);
    await db.update(s.screenshotArtifacts).set({ deletedAt: new Date() }).where(eq(s.screenshotArtifacts.id, a.id));
  }
  return expired.length;
}
