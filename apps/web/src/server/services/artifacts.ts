import { and, asc, eq, isNull } from "drizzle-orm";
import { s } from "@sbvg/db";
import { signAccess, verifyAccess } from "@sbvg/storage";
import type { Actor, Ctx } from "../ctx";
import { notFound } from "../errors";
import { requireProject } from "./access";
import { findingHistory } from "./review";

const TTL_SEC = 15 * 60;

export function signedArtifactUrl(ctx: Ctx, artifactId: string | null | undefined, ttlSec = TTL_SEC): string | null {
  if (!artifactId) return null;
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return `/api/artifacts/${artifactId}/raw?exp=${exp}&sig=${signAccess(ctx.env.APP_SECRET, artifactId, exp)}`;
}

/** Authorise access (project membership + artifact.view) before issuing a short-lived URL. */
export async function artifactAccess(ctx: Ctx, actor: Actor, artifactId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(artifactId)) throw notFound("Artifact");
  const a = await ctx.db.query.screenshotArtifacts.findFirst({ where: and(eq(s.screenshotArtifacts.id, artifactId), eq(s.screenshotArtifacts.orgId, actor.orgId), isNull(s.screenshotArtifacts.deletedAt)) });
  if (!a) throw notFound("Artifact");
  await requireProject(ctx.db, actor, a.projectId, "artifact.view").catch((e) => {
    if ((e as { status?: number }).status === 404) throw notFound("Artifact");
    throw e;
  });
  return { url: signedArtifactUrl(ctx, a.id)!, expiresInSec: TTL_SEC, width: a.width, height: a.height, sha256: a.sha256 };
}

export async function readSignedArtifact(ctx: Ctx, artifactId: string, exp: number, sig: string) {
  if (!verifyAccess(ctx.env.APP_SECRET, artifactId, exp, sig)) return null;
  const a = await ctx.db.query.screenshotArtifacts.findFirst({ where: and(eq(s.screenshotArtifacts.id, artifactId), isNull(s.screenshotArtifacts.deletedAt)) });
  if (!a) return null;
  return { bytes: await ctx.storage.get(a.storageKey), contentType: a.contentType, sha256: a.sha256 };
}

/** Everything the comparison workspace needs, scoped and with signed URLs. */
export async function getComparisonDetail(ctx: Ctx, actor: Actor, comparisonId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(comparisonId)) throw notFound("Comparison");
  const cmp = await ctx.db.query.comparisons.findFirst({ where: eq(s.comparisons.id, comparisonId) });
  if (!cmp) throw notFound("Comparison");
  const { project, role } = await requireProject(ctx.db, actor, cmp.projectId, "project.view").catch((e) => {
    if ((e as { status?: number }).status === 404) throw notFound("Comparison");
    throw e;
  });
  const [run, job, regions, findings, members] = await Promise.all([
    ctx.db.query.testRuns.findFirst({ where: eq(s.testRuns.id, cmp.runId) }),
    ctx.db.query.captureJobs.findFirst({ where: eq(s.captureJobs.id, cmp.captureJobId) }),
    ctx.db.select().from(s.diffRegions).where(eq(s.diffRegions.comparisonId, cmp.id)).orderBy(asc(s.diffRegions.idx)),
    ctx.db.select().from(s.findings).where(eq(s.findings.comparisonId, cmp.id)),
    ctx.db
      .select({ userId: s.users.id, name: s.users.name, role: s.projectMembers.role })
      .from(s.projectMembers)
      .innerJoin(s.users, eq(s.users.id, s.projectMembers.userId))
      .where(eq(s.projectMembers.projectId, cmp.projectId)),
  ]);
  const [page, device, baselineItem] = await Promise.all([
    ctx.db.query.pages.findFirst({ where: eq(s.pages.id, job!.pageId) }),
    ctx.db.query.deviceProfiles.findFirst({ where: eq(s.deviceProfiles.id, job!.deviceProfileId) }),
    cmp.baselineItemId ? ctx.db.query.baselineItems.findFirst({ where: eq(s.baselineItems.id, cmp.baselineItemId) }) : null,
  ]);
  const baselineVersion = baselineItem ? await ctx.db.query.baselineVersions.findFirst({ where: eq(s.baselineVersions.id, baselineItem.baselineVersionId) }) : null;
  const baselineJob = baselineItem ? await ctx.db.query.captureJobs.findFirst({ where: eq(s.captureJobs.id, baselineItem.captureJobId), columns: { finishedAt: true, runId: true } }) : null;
  const siblings = await ctx.db
    .select({ id: s.comparisons.id, pageId: s.captureJobs.pageId, deviceProfileId: s.captureJobs.deviceProfileId, diffState: s.comparisons.diffState })
    .from(s.comparisons)
    .innerJoin(s.captureJobs, eq(s.captureJobs.id, s.comparisons.captureJobId))
    .where(eq(s.comparisons.runId, cmp.runId));
  const history = await findingHistory(ctx, findings.map((f) => f.id));
  return {
    comparison: cmp,
    project,
    role,
    run: run!,
    job: { id: job!.id, status: job!.status, httpStatus: job!.httpStatus, finishedAt: job!.finishedAt, stable: job!.stable, errorCode: job!.errorCode, errorMessage: job!.errorMessage, consoleErrors: job!.consoleErrors as string[] | null, blockedRequests: job!.blockedRequests as { url: string; reason: string }[] | null, fingerprint: job!.fingerprint },
    page: page!,
    device: device!,
    baselineVersion,
    baselineCapturedAt: baselineJob?.finishedAt ?? null,
    regions,
    findings,
    members,
    siblings,
    history,
    urls: {
      baseline: signedArtifactUrl(ctx, cmp.baselineArtifactId),
      current: signedArtifactUrl(ctx, cmp.currentArtifactId),
      diff: signedArtifactUrl(ctx, cmp.diffArtifactId),
    },
  };
}
