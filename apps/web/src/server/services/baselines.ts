import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { activateBaselineSchema, approveBaselineSchema, canPromoteComparison, promoteSchema } from "@sbvg/contracts";
import { s, writeAudit, type DbOrTx } from "@sbvg/db";
import type { Actor, Ctx } from "../ctx";
import { badRequest, conflict, notFound } from "../errors";
import { requireProject, requireRun } from "./access";

type NewItem = { pageId: string; deviceProfileId: string; artifactId: string; captureJobId: string; fingerprint: string };

/**
 * Create a new immutable baseline version = parent's items overlaid with `items`, then move the
 * project's active pointer with compare-and-swap on the expected active version (optimistic
 * concurrency). Old versions and artifacts are never modified or deleted.
 */
async function createVersion(tx: DbOrTx, actor: Actor, projectId: string, sourceRunId: string, expectedActive: string | null, reason: string, items: NewItem[]) {
  // Serialise baseline changes per project (row lock), then compare-and-swap on the expected version.
  const [project] = await tx.select().from(s.projects).where(eq(s.projects.id, projectId)).for("update");
  if (!project) throw notFound("Project");
  if ((project.activeBaselineVersionId ?? null) !== expectedActive) {
    throw conflict("The active baseline changed since you loaded this page. Reload and review again.", { expected: expectedActive, actual: project.activeBaselineVersionId });
  }
  const parentItems = expectedActive ? await tx.select().from(s.baselineItems).where(eq(s.baselineItems.baselineVersionId, expectedActive)) : [];
  const merged = new Map<string, NewItem>();
  for (const p of parentItems) merged.set(`${p.pageId}:${p.deviceProfileId}`, { pageId: p.pageId, deviceProfileId: p.deviceProfileId, artifactId: p.artifactId, captureJobId: p.captureJobId, fingerprint: p.fingerprint });
  for (const it of items) merged.set(`${it.pageId}:${it.deviceProfileId}`, it);

  const [{ next }] = (await tx.select({ next: sql<number>`coalesce(max(${s.baselineVersions.version}), 0) + 1` }).from(s.baselineVersions).where(eq(s.baselineVersions.projectId, projectId))) as [{ next: number }];
  const [version] = await tx.insert(s.baselineVersions).values({ projectId, version: next, sourceRunId, parentVersionId: expectedActive, reason, createdBy: actor.userId }).returning();
  await tx.insert(s.baselineItems).values([...merged.values()].map((m) => ({ ...m, baselineVersionId: version!.id, projectId })));
  // Compare-and-swap of the active pointer.
  const swapped = await tx
    .update(s.projects)
    .set({ activeBaselineVersionId: version!.id, updatedAt: new Date() })
    .where(and(eq(s.projects.id, projectId), expectedActive ? eq(s.projects.activeBaselineVersionId, expectedActive) : isNull(s.projects.activeBaselineVersionId)))
    .returning({ id: s.projects.id });
  if (!swapped.length) throw conflict("Concurrent baseline promotion detected. Reload and try again.");
  // Baseline evidence is retained until explicitly archived.
  await tx.update(s.screenshotArtifacts).set({ retainUntil: null }).where(inArray(s.screenshotArtifacts.id, items.map((i) => i.artifactId)));
  return { version: version!, itemCount: merged.size };
}

/** Approve selected candidate captures of a BASELINE run as a new baseline version. */
export async function approveBaseline(ctx: Ctx, actor: Actor, projectId: string, input: unknown) {
  const data = approveBaselineSchema.parse(input);
  return ctx.db.transaction(async (tx) => {
    await requireProject(tx, actor, projectId, "baseline.approve");
    const { run } = await requireRun(tx, actor, data.runId, "baseline.approve");
    if (run.projectId !== projectId) throw notFound("Run");
    if (run.kind !== "BASELINE") throw badRequest("Only baseline capture runs can be approved as a baseline. Use promotion for comparison runs.");
    if (run.status !== "COMPLETED") throw conflict("Baseline run has not completed");
    const jobs = await tx.select().from(s.captureJobs).where(and(eq(s.captureJobs.runId, run.id), inArray(s.captureJobs.id, data.captureJobIds)));
    if (jobs.length !== new Set(data.captureJobIds).size) throw notFound("Capture");
    const bad = jobs.filter((j) => j.status !== "SUCCEEDED" || !j.artifactId || !j.fingerprint || j.stable === false);
    if (bad.length) throw conflict(`${bad.length} selected capture(s) failed or were unstable and cannot become baseline items.`, { captureJobIds: bad.map((b) => b.id) });
    const res = await createVersion(
      tx, actor, projectId, run.id, data.expectedActiveVersionId, data.reason,
      jobs.map((j) => ({ pageId: j.pageId, deviceProfileId: j.deviceProfileId, artifactId: j.artifactId!, captureJobId: j.id, fingerprint: j.fingerprint! })),
    );
    await writeAudit(tx, { orgId: actor.orgId, projectId, actorId: actor.userId, action: "baseline.approve", targetType: "baseline_version", targetId: res.version.id, metadata: { version: res.version.version, runId: run.id, captures: jobs.length, reason: data.reason } });
    return res;
  });
}

/** Explicitly promote approved candidate captures of a COMPARISON run into a new baseline version. */
export async function promoteBaseline(ctx: Ctx, actor: Actor, projectId: string, input: unknown) {
  const data = promoteSchema.parse(input);
  return ctx.db.transaction(async (tx) => {
    await requireProject(tx, actor, projectId, "baseline.promote");
    const { run } = await requireRun(tx, actor, data.runId, "baseline.promote");
    if (run.projectId !== projectId) throw notFound("Run");
    if (run.kind !== "COMPARISON") throw badRequest("Only comparison runs can be promoted");
    if (run.status !== "COMPLETED") throw conflict("Run has not completed");
    const cmps = await tx.select().from(s.comparisons).where(and(eq(s.comparisons.runId, run.id), inArray(s.comparisons.id, data.comparisonIds)));
    if (cmps.length !== new Set(data.comparisonIds).size) throw notFound("Comparison");
    const jobs = await tx.select().from(s.captureJobs).where(inArray(s.captureJobs.id, cmps.map((c) => c.captureJobId)));
    const fs = await tx.select().from(s.findings).where(inArray(s.findings.comparisonId, cmps.map((c) => c.id)));
    const blocked: { comparisonId: string; reason: string }[] = [];
    for (const c of cmps) {
      const job = jobs.find((j) => j.id === c.captureJobId)!;
      const verdict = canPromoteComparison({ diffState: c.diffState, captureStatus: job.status, findings: fs.filter((f) => f.comparisonId === c.id) });
      if (!verdict.ok) blocked.push({ comparisonId: c.id, reason: verdict.reason! });
      else if (job.stable === false) blocked.push({ comparisonId: c.id, reason: "Unstable capture" });
    }
    if (blocked.length) throw conflict(`${blocked.length} selected result(s) are not eligible for promotion.`, blocked);
    const res = await createVersion(
      tx, actor, projectId, run.id, data.expectedActiveVersionId, data.reason,
      jobs.map((j) => ({ pageId: j.pageId, deviceProfileId: j.deviceProfileId, artifactId: j.artifactId!, captureJobId: j.id, fingerprint: j.fingerprint! })),
    );
    await writeAudit(tx, { orgId: actor.orgId, projectId, actorId: actor.userId, action: "baseline.promote", targetType: "baseline_version", targetId: res.version.id, metadata: { version: res.version.version, runId: run.id, comparisons: cmps.length, reason: data.reason } });
    return res;
  });
}

/** Move the active pointer to an existing version (baseline revert — not a website rollback). */
export async function activateBaselineVersion(ctx: Ctx, actor: Actor, projectId: string, input: unknown) {
  const data = activateBaselineSchema.parse(input);
  return ctx.db.transaction(async (tx) => {
    await requireProject(tx, actor, projectId, "baseline.promote");
    await tx.select({ id: s.projects.id }).from(s.projects).where(eq(s.projects.id, projectId)).for("update");
    const v = await tx.query.baselineVersions.findFirst({ where: and(eq(s.baselineVersions.id, data.versionId), eq(s.baselineVersions.projectId, projectId)) });
    if (!v) throw notFound("Baseline version");
    const swapped = await tx
      .update(s.projects)
      .set({ activeBaselineVersionId: v.id, updatedAt: new Date() })
      .where(and(eq(s.projects.id, projectId), data.expectedActiveVersionId ? eq(s.projects.activeBaselineVersionId, data.expectedActiveVersionId) : isNull(s.projects.activeBaselineVersionId)))
      .returning({ id: s.projects.id });
    if (!swapped.length) throw conflict("The active baseline changed since you loaded this page. Reload and try again.");
    await writeAudit(tx, { orgId: actor.orgId, projectId, actorId: actor.userId, action: "baseline.activate", targetType: "baseline_version", targetId: v.id, metadata: { version: v.version, from: data.expectedActiveVersionId, reason: data.reason } });
    return v;
  });
}

export async function listBaselineVersions(ctx: Ctx, actor: Actor, projectId: string) {
  const { project } = await requireProject(ctx.db, actor, projectId, "project.view");
  const versions = await ctx.db
    .select({ v: s.baselineVersions, createdByName: s.users.name, runNumber: s.testRuns.number, runKind: s.testRuns.kind })
    .from(s.baselineVersions)
    .leftJoin(s.users, eq(s.users.id, s.baselineVersions.createdBy))
    .leftJoin(s.testRuns, eq(s.testRuns.id, s.baselineVersions.sourceRunId))
    .where(eq(s.baselineVersions.projectId, projectId))
    .orderBy(desc(s.baselineVersions.version));
  const items = versions.length
    ? await ctx.db
        .select({ i: s.baselineItems, routeKey: s.pages.routeKey, device: s.deviceProfiles.name, sourceRunId: s.captureJobs.runId })
        .from(s.baselineItems)
        .innerJoin(s.pages, eq(s.pages.id, s.baselineItems.pageId))
        .innerJoin(s.deviceProfiles, eq(s.deviceProfiles.id, s.baselineItems.deviceProfileId))
        .innerJoin(s.captureJobs, eq(s.captureJobs.id, s.baselineItems.captureJobId))
        .where(inArray(s.baselineItems.baselineVersionId, versions.map((v) => v.v.id)))
    : [];
  return { project, versions: versions.map((v) => ({ ...v, items: items.filter((i) => i.i.baselineVersionId === v.v.id) })) };
}
