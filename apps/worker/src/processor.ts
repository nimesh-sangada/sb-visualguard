import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Browser } from "playwright-core";
import type { AppEnv } from "@sbvg/config";
import { fixtureAllowed, fixtureHosts } from "@sbvg/config";
import type { Resolver } from "@sbvg/config/url-policy";
import type { RunConfigSnapshot } from "@sbvg/contracts";
import { s, type Db, type DbOrTx } from "@sbvg/db";
import { artifactKey, type ObjectStorage } from "@sbvg/storage";
import {
  analyzeDom,
  classifyComparison,
  compareImages,
  decodePng,
  makeThumbnail,
  maskRectsFromSnapshots,
  maskWarnings,
  sha256,
  type DetectedFinding,
  type DiffState,
  type DomSnapshot,
} from "@sbvg/visual-engine";
import { captureOnce, type CaptureResult } from "./capture";
import type { Logger } from "./log";

export interface WorkerDeps {
  db: Db;
  storage: ObjectStorage;
  getBrowser: () => Promise<Browser>;
  env: AppEnv;
  workerId: string;
  log: Logger;
  resolver?: Resolver;
}

type ArtifactKind = "SCREENSHOT" | "DIFF" | "THUMBNAIL";

async function storeArtifact(
  deps: WorkerDeps,
  tx: DbOrTx,
  p: { orgId: string; projectId: string; runId: string; captureJobId: string; kind: ArtifactKind; png: Buffer; width: number; height: number; retentionDays: number },
): Promise<string> {
  const artifactId = randomUUID();
  const key = artifactKey({ ...p, artifactId });
  await deps.storage.put(key, p.png, "image/png");
  await tx.insert(s.screenshotArtifacts).values({
    id: artifactId,
    orgId: p.orgId,
    projectId: p.projectId,
    runId: p.runId,
    captureJobId: p.captureJobId,
    kind: p.kind,
    storageKey: key,
    sha256: sha256(p.png),
    bytes: p.png.length,
    width: p.width,
    height: p.height,
    retainUntil: new Date(Date.now() + p.retentionDays * 86400_000),
  });
  return artifactId;
}

/** Mark run RUNNING on first claim; COMPLETED/CANCELED once every job is terminal. */
export async function finalizeRun(db: DbOrTx, runId: string): Promise<void> {
  await db.execute(sql`
    UPDATE test_runs SET
      status = CASE WHEN cancel_requested THEN 'CANCELED'::run_status ELSE 'COMPLETED'::run_status END,
      finished_at = now()
    WHERE id = ${runId} AND status IN ('QUEUED','RUNNING')
      AND NOT EXISTS (SELECT 1 FROM capture_jobs WHERE run_id = ${runId} AND status IN ('QUEUED','RUNNING'))`);
}

function finding(runId: string, projectId: string, captureJobId: string, comparisonId: string | null, f: DetectedFinding) {
  return {
    projectId,
    runId,
    captureJobId,
    comparisonId,
    type: f.type,
    severity: f.severity,
    originalSeverity: f.severity,
    title: f.title.slice(0, 300),
    description: f.description.slice(0, 2000),
    preExisting: f.preExisting,
    evidenceStrength: f.evidenceStrength,
    selector: f.selector ?? null,
    rect: f.rect ?? null,
    evidence: f.evidence,
  };
}

/**
 * Process one capture job. Idempotent: the job is claimed with a conditional update, so duplicate
 * queue deliveries are no-ops, and completed evidence is never overwritten.
 */
export async function processCaptureJob(deps: WorkerDeps, captureJobId: string): Promise<"skipped" | "succeeded" | "failed" | "canceled"> {
  const { db } = deps;
  const claimed = await db
    .update(s.captureJobs)
    .set({ status: "RUNNING", attempts: sql`${s.captureJobs.attempts} + 1`, startedAt: new Date(), workerId: deps.workerId })
    .where(and(eq(s.captureJobs.id, captureJobId), eq(s.captureJobs.status, "QUEUED")))
    .returning();
  const job = claimed[0];
  if (!job) return "skipped";

  const run = await db.query.testRuns.findFirst({ where: eq(s.testRuns.id, job.runId) });
  if (!run) throw new Error(`Run ${job.runId} missing for capture ${captureJobId}`);
  const log = deps.log.child({ runId: run.id, captureJobId, projectId: run.projectId });
  await db
    .update(s.testRuns)
    .set({ status: "RUNNING", startedAt: sql`coalesce(${s.testRuns.startedAt}, now())` })
    .where(and(eq(s.testRuns.id, run.id), eq(s.testRuns.status, "QUEUED")));

  const snap = run.configSnapshot as RunConfigSnapshot;
  const page = snap.pages.find((p) => p.id === job.pageId);
  const device = snap.devices.find((d) => d.id === job.deviceProfileId);
  if (!page || !device) throw new Error("Capture job references page/device not in run snapshot");

  const isCanceled = async () => {
    const r = await db.query.testRuns.findFirst({ where: eq(s.testRuns.id, run.id), columns: { cancelRequested: true } });
    return !!r?.cancelRequested;
  };
  if (await isCanceled()) {
    await db.update(s.captureJobs).set({ status: "CANCELED", finishedAt: new Date(), errorCode: "CANCELED" }).where(eq(s.captureJobs.id, job.id));
    await finalizeRun(db, run.id);
    return "canceled";
  }

  log.info("capture.start", { url: job.targetUrl, device: device.key });
  const browser = await deps.getBrowser();
  const result: CaptureResult = await captureOnce(browser, {
    url: job.targetUrl,
    device,
    settings: snap.settings,
    maskSelectors: page.maskSelectors,
    requiredSelectors: page.requiredSelectors,
    policy: {
      allowedOrigins: snap.authorizedOrigins,
      assetOrigins: snap.assetOrigins,
      allowLocalFixture: fixtureAllowed(deps.env),
      fixtureHosts: fixtureHosts(deps.env),
    },
    timeoutMs: deps.env.CAPTURE_TIMEOUT_MS,
    resolver: deps.resolver,
    isCanceled,
  });

  const evidenceCols = {
    httpStatus: result.httpStatus,
    finalUrl: result.finalUrl,
    timings: result.timings,
    consoleErrors: result.consoleErrors,
    failedRequests: result.failedRequests,
    blockedRequests: result.blockedRequests,
    fingerprint: result.fingerprint,
    fingerprintData: result.fingerprintData,
    finishedAt: new Date(),
  };

  if (!result.ok && result.code === "CANCELED") {
    await db.update(s.captureJobs).set({ ...evidenceCols, status: "CANCELED", errorCode: "CANCELED", errorMessage: result.message }).where(eq(s.captureJobs.id, job.id));
    await finalizeRun(db, run.id);
    log.info("capture.canceled");
    return "canceled";
  }

  let outcome: "succeeded" | "failed";
  if (result.ok) {
    const thumb = await makeThumbnail(result.png);
    const thumbMeta = decodePng(thumb);
    await db.transaction(async (tx) => {
      const artifactId = await storeArtifact(deps, tx, {
        orgId: run.orgId, projectId: run.projectId, runId: run.id, captureJobId: job.id, kind: "SCREENSHOT",
        png: result.png, width: result.width, height: result.height, retentionDays: snap.retentionDays,
      });
      const thumbId = await storeArtifact(deps, tx, {
        orgId: run.orgId, projectId: run.projectId, runId: run.id, captureJobId: job.id, kind: "THUMBNAIL",
        png: thumb, width: thumbMeta.width ?? 0, height: thumbMeta.height ?? 0, retentionDays: snap.retentionDays,
      });
      await tx
        .update(s.captureJobs)
        .set({ ...evidenceCols, status: "SUCCEEDED", stable: result.stable, domSnapshot: result.dom, artifactId, thumbnailArtifactId: thumbId, errorMessage: result.stable ? null : `Unstable: ${result.stabilityDetail}` })
        .where(and(eq(s.captureJobs.id, job.id), eq(s.captureJobs.status, "RUNNING")));
    });
    outcome = "succeeded";
    log.info("capture.succeeded", { width: result.width, height: result.height, stable: result.stable, ms: result.timings.totalMs });
  } else {
    await db
      .update(s.captureJobs)
      .set({ ...evidenceCols, status: "FAILED", errorCode: result.code, errorMessage: result.message })
      .where(and(eq(s.captureJobs.id, job.id), eq(s.captureJobs.status, "RUNNING")));
    outcome = "failed";
    log.warn("capture.failed", { code: result.code, message: result.message });
  }

  if (run.kind === "COMPARISON") {
    await compareCapture(deps, run.id, job.id, log);
  }
  await finalizeRun(db, run.id);
  return outcome;
}

/** Create the comparison, regions and findings for one capture of a COMPARISON run. Idempotent per capture. */
export async function compareCapture(deps: WorkerDeps, runId: string, captureJobId: string, log: Logger): Promise<void> {
  const { db } = deps;
  const existing = await db.query.comparisons.findFirst({ where: eq(s.comparisons.captureJobId, captureJobId) });
  if (existing) return;
  const run = (await db.query.testRuns.findFirst({ where: eq(s.testRuns.id, runId) }))!;
  const job = (await db.query.captureJobs.findFirst({ where: eq(s.captureJobs.id, captureJobId) }))!;
  const snap = run.configSnapshot as RunConfigSnapshot;
  const base = { runId, projectId: run.projectId, captureJobId };

  const baselineItem = run.baselineVersionId
    ? await db.query.baselineItems.findFirst({
        where: and(eq(s.baselineItems.baselineVersionId, run.baselineVersionId), eq(s.baselineItems.pageId, job.pageId), eq(s.baselineItems.deviceProfileId, job.deviceProfileId)),
      })
    : undefined;

  const insertSimple = async (diffState: DiffState, reason: string, extraFindings: DetectedFinding[] = []) => {
    await db.transaction(async (tx) => {
      const [cmp] = await tx
        .insert(s.comparisons)
        .values({
          ...base,
          diffState,
          reason,
          baselineItemId: baselineItem?.id ?? null,
          baselineArtifactId: baselineItem?.artifactId ?? null,
          currentArtifactId: job.artifactId,
        })
        .onConflictDoNothing()
        .returning();
      if (cmp && extraFindings.length) await tx.insert(s.findings).values(extraFindings.map((f) => finding(runId, run.projectId, captureJobId, cmp.id, f)));
    });
  };

  if (job.status !== "SUCCEEDED") {
    return insertSimple("CAPTURE_FAILED", `${job.errorCode ?? "FAILED"}: ${job.errorMessage ?? ""}`.trim(), [
      {
        type: "CAPTURE_FAILED",
        severity: "CRITICAL",
        title: `Capture failed: ${job.errorCode ?? "UNKNOWN"}`,
        description: job.errorMessage ?? "The page could not be captured.",
        preExisting: false,
        evidenceStrength: "BROWSER",
        evidence: { code: job.errorCode, message: job.errorMessage, httpStatus: job.httpStatus, finalUrl: job.finalUrl, blockedRequests: job.blockedRequests },
      },
    ]);
  }
  if (!baselineItem) return insertSimple("NO_BASELINE", "No approved baseline item for this page and device.");

  const baseJob = (await db.query.captureJobs.findFirst({ where: eq(s.captureJobs.id, baselineItem.captureJobId) }))!;
  if (baselineItem.fingerprint !== job.fingerprint) {
    const a = (baseJob.fingerprintData ?? {}) as Record<string, unknown>;
    const b = (job.fingerprintData ?? {}) as Record<string, unknown>;
    const diffKeys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
    return insertSimple("INCOMPATIBLE", `Capture fingerprint differs from baseline (${diffKeys.join(", ") || "unknown"}). Recapture the baseline or explicitly create a new one.`);
  }

  const [baseArt, curArt] = await Promise.all([
    db.query.screenshotArtifacts.findFirst({ where: eq(s.screenshotArtifacts.id, baselineItem.artifactId) }),
    db.query.screenshotArtifacts.findFirst({ where: eq(s.screenshotArtifacts.id, job.artifactId!) }),
  ]);
  const [basePng, curPng] = await Promise.all([deps.storage.get(baseArt!.storageKey), deps.storage.get(curArt!.storageKey)]);
  const baseDom = (baseJob.domSnapshot ?? null) as DomSnapshot | null;
  const curDom = (job.domSnapshot ?? null) as DomSnapshot | null;
  const masks = maskRectsFromSnapshots(baseDom, curDom);
  const out = compareImages(basePng, curPng, { masks, threshold: snap.settings.pixelThreshold });
  if (out.kind === "INCOMPATIBLE") return insertSimple("INCOMPATIBLE", out.reason);
  const r = out.result;

  const domFindings = curDom ? analyzeDom(curDom, baseDom) : [];
  const cls = classifyComparison(r, domFindings, curDom, { ignoreBelowPercent: snap.settings.ignoreBelowPercent, reviewAbovePercent: snap.settings.reviewAbovePercent });
  let diffState: DiffState = cls.diffState;
  const allFindings = [...cls.findings];
  if (job.stable === false) {
    diffState = "UNSTABLE";
    allFindings.unshift({
      type: "UNSTABLE_CAPTURE",
      severity: "HIGH",
      title: "Capture was not stable between consecutive screenshots",
      description: `${job.errorMessage ?? "Consecutive screenshots differed."} Mask the dynamic region or fix the page, then rerun.`,
      preExisting: false,
      evidenceStrength: "PIXEL",
      evidence: { detail: job.errorMessage },
    });
  }
  if (diffState === "ALL_MASKED") {
    allFindings.unshift({
      type: "VISUAL_CHANGE",
      severity: "HIGH",
      title: "Every comparable pixel is masked",
      description: "Masks cover the entire capture, so no visual comparison was possible. Review the mask rules.",
      preExisting: false,
      evidenceStrength: "PIXEL",
      evidence: { maskedPixels: r.maskedPixels, totalPixels: r.totalPixels },
    });
  }

  const warnings = maskWarnings(curDom, baseDom);
  const diffThumbNeeded = r.changedPixels > 0;
  await db.transaction(async (tx) => {
    const diffArtifactId = diffThumbNeeded
      ? await storeArtifact(deps, tx, {
          orgId: run.orgId, projectId: run.projectId, runId, captureJobId, kind: "DIFF", png: r.diffPng, width: r.canvas.width, height: r.canvas.height, retentionDays: snap.retentionDays,
        })
      : null;
    const [cmp] = await tx
      .insert(s.comparisons)
      .values({
        ...base,
        baselineItemId: baselineItem.id,
        baselineArtifactId: baselineItem.artifactId,
        currentArtifactId: job.artifactId,
        diffArtifactId,
        diffState,
        changedPixels: r.changedPixels,
        comparablePixels: r.comparablePixels,
        maskedPixels: r.maskedPixels,
        totalPixels: r.totalPixels,
        changedPercent: r.changedPercent,
        dimensionChanged: r.dimensionChanged,
        baselineWidth: r.baseline.width,
        baselineHeight: r.baseline.height,
        currentWidth: r.current.width,
        currentHeight: r.current.height,
        algorithmVersion: r.algorithmVersion,
        config: { ...r.config, overlapChangedPixels: r.overlapChangedPixels, bandChangedPixels: r.bandChangedPixels, denominator: r.denominatorDefinition, regionsTruncated: r.regionsTruncated, policy: { ignoreBelowPercent: snap.settings.ignoreBelowPercent, reviewAbovePercent: snap.settings.reviewAbovePercent } },
        maskRects: masks,
        warnings,
      })
      .onConflictDoNothing()
      .returning();
    if (!cmp) return; // another delivery already compared this capture
    if (r.regions.length) {
      await tx.insert(s.diffRegions).values(r.regions.map((g) => ({ comparisonId: cmp.id, idx: g.index, x: g.x, y: g.y, width: g.width, height: g.height, changedPixels: g.changedPixels })));
    }
    if (allFindings.length) await tx.insert(s.findings).values(allFindings.map((f) => finding(runId, run.projectId, captureJobId, cmp.id, f)));
  });
  log.info("comparison.done", { diffState, changedPercent: r.changedPercent, findings: allFindings.length });
}

/** Recover jobs left RUNNING by a crashed worker. */
/**
 * RUNNING jobs whose drainer died (process killed, function timed out) are put back in the queue,
 * or marked FAILED once they have used all attempts. `onlyId` restricts recovery to one job.
 */
export async function recoverStaleJobs(db: Db, staleMs: number, onlyId?: string): Promise<string[]> {
  const cutoff = new Date(Date.now() - staleMs);
  const stale = await db
    .select({ id: s.captureJobs.id, runId: s.captureJobs.runId, attempts: s.captureJobs.attempts })
    .from(s.captureJobs)
    .where(and(eq(s.captureJobs.status, "RUNNING"), sql`${s.captureJobs.startedAt} <= ${cutoff}`, onlyId ? eq(s.captureJobs.id, onlyId) : undefined));
  const requeue: string[] = [];
  for (const j of stale) {
    if (j.attempts < 3) {
      await db.update(s.captureJobs).set({ status: "QUEUED" }).where(and(eq(s.captureJobs.id, j.id), eq(s.captureJobs.status, "RUNNING")));
      requeue.push(j.id);
    } else {
      await db
        .update(s.captureJobs)
        .set({ status: "FAILED", errorCode: "WORKER_LOST", errorMessage: "Worker stopped responding during capture (max attempts reached).", finishedAt: new Date() })
        .where(and(eq(s.captureJobs.id, j.id), eq(s.captureJobs.status, "RUNNING")));
      await finalizeRun(db, j.runId);
    }
  }
  return requeue;
}

export async function cancelQueuedJobs(db: DbOrTx, runId: string): Promise<void> {
  await db
    .update(s.captureJobs)
    .set({ status: "CANCELED", errorCode: "CANCELED", finishedAt: new Date() })
    .where(and(eq(s.captureJobs.runId, runId), inArray(s.captureJobs.status, ["QUEUED"])));
}
