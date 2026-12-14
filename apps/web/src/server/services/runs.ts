import { and, asc, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import {
  computeReadiness,
  createRunSchema,
  type RunConfigSnapshot,
} from "@sbvg/contracts";
import { checkUrlStatic } from "@sbvg/config/url-policy";
import { fixtureAllowed, fixtureHosts } from "@sbvg/config";
import { s, writeAudit } from "@sbvg/db";
import type { Actor, Ctx } from "../ctx";
import { AppError, badRequest, conflict, notFound } from "../errors";
import { requireProject, requireRun } from "./access";
import { latestProfile } from "./projects";

export async function createRun(ctx: Ctx, actor: Actor, projectId: string, input: unknown) {
  const { project } = await requireProject(ctx.db, actor, projectId, "run.create");
  const data = createRunSchema.parse(input);
  if (project.status !== "ACTIVE") throw conflict("Project is archived");

  return ctx.db.transaction(async (tx) => {
    // Row lock serialises run numbering per project.
    await tx.select({ id: s.projects.id }).from(s.projects).where(eq(s.projects.id, projectId)).for("update");
    const env = await tx.query.environments.findFirst({ where: and(eq(s.environments.id, data.environmentId), eq(s.environments.projectId, projectId)) });
    if (!env) throw notFound("Environment");
    const allPages = await tx.select().from(s.pages).where(and(eq(s.pages.projectId, projectId), eq(s.pages.enabled, true))).orderBy(asc(s.pages.sort));
    const allDevices = await tx.select().from(s.deviceProfiles).where(and(eq(s.deviceProfiles.projectId, projectId), eq(s.deviceProfiles.enabled, true))).orderBy(asc(s.deviceProfiles.sort));
    const pages = data.pageIds ? allPages.filter((p) => data.pageIds!.includes(p.id)) : allPages;
    const devices = data.deviceIds ? allDevices.filter((d) => data.deviceIds!.includes(d.id)) : allDevices;
    if (data.pageIds && pages.length !== data.pageIds.length) throw badRequest("Unknown or disabled page selected");
    if (data.deviceIds && devices.length !== data.deviceIds.length) throw badRequest("Unknown or disabled device selected");
    if (!pages.length || !devices.length) throw badRequest("Select at least one page and one device");

    let baselineVersion: { id: string; version: number } | null = null;
    if (data.kind === "COMPARISON") {
      const bvId = data.baselineVersionId ?? project.activeBaselineVersionId;
      if (!bvId) throw conflict("No approved baseline yet. Capture and approve a baseline before running a comparison.");
      const bv = await tx.query.baselineVersions.findFirst({ where: and(eq(s.baselineVersions.id, bvId), eq(s.baselineVersions.projectId, projectId)) });
      if (!bv) throw notFound("Baseline version");
      baselineVersion = { id: bv.id, version: bv.version };
    }
    if (data.parentRunId) {
      const parent = await tx.query.testRuns.findFirst({ where: and(eq(s.testRuns.id, data.parentRunId), eq(s.testRuns.projectId, projectId)) });
      if (!parent) throw notFound("Parent run");
    }

    // Quotas
    const org = (await tx.query.organizations.findFirst({ where: eq(s.organizations.id, actor.orgId) }))!;
    const jobsCount = pages.length * devices.length;
    const since = new Date(Date.now() - 24 * 3600_000);
    const [{ used }] = (await tx
      .select({ used: sql<number>`count(*)::int` })
      .from(s.captureJobs)
      .innerJoin(s.projects, eq(s.projects.id, s.captureJobs.projectId))
      .where(and(eq(s.projects.orgId, actor.orgId), gte(s.captureJobs.createdAt, since)))) as [{ used: number }];
    if (used + jobsCount > org.dailyCaptureQuota) throw new AppError(429, "QUOTA_EXCEEDED", `Daily capture quota of ${org.dailyCaptureQuota} would be exceeded (${used} used in the last 24h).`);

    const profile = await latestProfile(tx, projectId);
    const masks = await tx.select().from(s.maskRules).where(and(eq(s.maskRules.projectId, projectId), eq(s.maskRules.enabled, true)));
    const required = await tx.select().from(s.requiredElementRules).where(and(eq(s.requiredElementRules.projectId, projectId), eq(s.requiredElementRules.enabled, true)));
    const domains = await tx.select().from(s.authorizedDomains).where(eq(s.authorizedDomains.projectId, projectId));

    const snapshot: RunConfigSnapshot = {
      version: 1,
      kind: data.kind,
      environment: { id: env.id, name: env.name, kind: env.kind, baseUrl: env.baseUrl, origin: env.origin },
      authorizedOrigins: domains.filter((d) => d.kind === "PAGE").map((d) => d.origin),
      assetOrigins: domains.filter((d) => d.kind === "ASSET").map((d) => d.origin),
      settings: profile.settings,
      profileRevision: profile.revision,
      configHash: profile.configHash,
      retentionDays: org.retentionDays,
      pages: pages.map((p) => ({
        id: p.id,
        routeKey: p.routeKey,
        name: p.name,
        maskSelectors: masks.filter((m) => !m.pageId || m.pageId === p.id).map((m) => m.selector),
        requiredSelectors: required.filter((r) => !r.pageId || r.pageId === p.id).map((r) => r.selector),
      })),
      devices: devices.map((d) => ({ id: d.id, key: d.key, name: d.name, width: d.width, height: d.height, deviceScaleFactor: d.deviceScaleFactor })),
      baselineVersion,
    };

    const allowFixture = fixtureAllowed(ctx.env) && env.kind === "LOCAL_FIXTURE";
    for (const p of pages) {
      const url = env.baseUrl + p.routeKey;
      const chk = checkUrlStatic(url, { allowedOrigins: snapshot.authorizedOrigins, allowLocalFixture: allowFixture, fixtureHosts: fixtureHosts(ctx.env) });
      if (!chk.ok) throw badRequest(`Target ${p.routeKey} is not capturable: ${chk.reason}`);
    }

    const [{ next }] = (await tx.select({ next: sql<number>`coalesce(max(${s.testRuns.number}), 0) + 1` }).from(s.testRuns).where(eq(s.testRuns.projectId, projectId))) as [{ next: number }];
    const [run] = await tx
      .insert(s.testRuns)
      .values({
        orgId: actor.orgId,
        projectId,
        number: next,
        kind: data.kind,
        environmentId: env.id,
        baselineVersionId: baselineVersion?.id ?? null,
        parentRunId: data.parentRunId ?? null,
        releaseLabel: data.releaseLabel ?? null,
        notes: data.notes ?? null,
        commitId: data.commitId ?? null,
        configSnapshot: snapshot,
        profileVersionId: profile.id,
        totalJobs: jobsCount,
        createdBy: actor.userId,
      })
      .returning();
    const jobs = await tx
      .insert(s.captureJobs)
      .values(
        pages.flatMap((p) =>
          devices.map((d) => ({
            runId: run!.id,
            projectId,
            pageId: p.id,
            deviceProfileId: d.id,
            idempotencyKey: `${run!.id}:${p.id}:${d.id}:r${profile.revision}`,
            targetUrl: env.baseUrl + p.routeKey,
          })),
        ),
      )
      .returning({ id: s.captureJobs.id });
    // Database queue: the QUEUED capture_jobs rows committed in this transaction ARE the queue entries,
    // so a run can never exist without its work (and vice versa). Drainers claim rows with a conditional UPDATE.
    void jobs;
    await writeAudit(tx, {
      orgId: actor.orgId,
      projectId,
      actorId: actor.userId,
      action: data.kind === "BASELINE" ? "run.baseline.create" : "run.comparison.create",
      targetType: "run",
      targetId: run!.id,
      metadata: { jobs: jobsCount, environment: env.name, baselineVersion: baselineVersion?.version ?? null, releaseLabel: data.releaseLabel },
    });
    return run!;
  });
}

export async function cancelRun(ctx: Ctx, actor: Actor, runId: string) {
  const { run } = await requireRun(ctx.db, actor, runId, "run.cancel");
  if (run.status === "COMPLETED" || run.status === "CANCELED") throw conflict(`Run is already ${run.status.toLowerCase()}`);
  await ctx.db.transaction(async (tx) => {
    await tx.update(s.testRuns).set({ cancelRequested: true }).where(eq(s.testRuns.id, runId));
    await tx.update(s.captureJobs).set({ status: "CANCELED", errorCode: "CANCELED", finishedAt: new Date() }).where(and(eq(s.captureJobs.runId, runId), eq(s.captureJobs.status, "QUEUED")));
    await tx.execute(sql`
      UPDATE test_runs SET status = 'CANCELED', finished_at = now()
      WHERE id = ${runId} AND status IN ('QUEUED','RUNNING')
        AND NOT EXISTS (SELECT 1 FROM capture_jobs WHERE run_id = ${runId} AND status IN ('QUEUED','RUNNING'))`);
    await writeAudit(tx, { orgId: actor.orgId, projectId: run.projectId, actorId: actor.userId, action: "run.cancel", targetType: "run", targetId: runId });
  });
}

/** Rerun as a NEW immutable run against the same baseline (failed captures only, or everything). */
export async function retryRun(ctx: Ctx, actor: Actor, runId: string, scope: "failed" | "all") {
  const { run } = await requireRun(ctx.db, actor, runId, "run.create");
  const jobs = await ctx.db.select().from(s.captureJobs).where(eq(s.captureJobs.runId, runId));
  const selected = scope === "failed" ? jobs.filter((j) => j.status === "FAILED" || j.status === "CANCELED") : jobs;
  if (!selected.length) throw conflict("Nothing to rerun");
  const pageIds = [...new Set(selected.map((j) => j.pageId))];
  const deviceIds = [...new Set(selected.map((j) => j.deviceProfileId))];
  return createRun(ctx, actor, run.projectId, {
    kind: run.kind,
    environmentId: run.environmentId,
    pageIds,
    deviceIds,
    baselineVersionId: run.baselineVersionId ?? undefined,
    parentRunId: run.id,
    releaseLabel: run.releaseLabel ?? undefined,
    notes: `Rerun (${scope}) of run #${run.number}`,
  });
}

export async function listRuns(ctx: Ctx, actor: Actor, projectId: string, limit = 25) {
  await requireProject(ctx.db, actor, projectId, "project.view");
  return ctx.db.select().from(s.testRuns).where(eq(s.testRuns.projectId, projectId)).orderBy(desc(s.testRuns.createdAt)).limit(limit);
}

/** Full run view: per-capture status matrix, comparisons, findings and derived readiness. */
export async function getRunDetail(ctx: Ctx, actor: Actor, runId: string) {
  const { run, project, role } = await requireRun(ctx.db, actor, runId, "project.view");
  const snap = run.configSnapshot as RunConfigSnapshot;
  const [jobs, cmps, fnds, env, baselineVersion, parent, children, createdBy, derivedVersion] = await Promise.all([
    ctx.db.select().from(s.captureJobs).where(eq(s.captureJobs.runId, runId)),
    ctx.db.select().from(s.comparisons).where(eq(s.comparisons.runId, runId)),
    ctx.db.select().from(s.findings).where(eq(s.findings.runId, runId)),
    ctx.db.query.environments.findFirst({ where: eq(s.environments.id, run.environmentId) }),
    run.baselineVersionId ? ctx.db.query.baselineVersions.findFirst({ where: eq(s.baselineVersions.id, run.baselineVersionId) }) : null,
    run.parentRunId ? ctx.db.query.testRuns.findFirst({ where: eq(s.testRuns.id, run.parentRunId), columns: { id: true, number: true } }) : null,
    ctx.db.select({ id: s.testRuns.id, number: s.testRuns.number }).from(s.testRuns).where(eq(s.testRuns.parentRunId, runId)),
    run.createdBy ? ctx.db.query.users.findFirst({ where: eq(s.users.id, run.createdBy), columns: { name: true } }) : null,
    ctx.db.select({ id: s.baselineVersions.id, version: s.baselineVersions.version }).from(s.baselineVersions).where(eq(s.baselineVersions.sourceRunId, runId)),
  ]);
  const readiness = computeReadiness({
    kind: run.kind,
    status: run.status,
    captures: jobs.map((j) => ({ status: j.status })),
    comparisons: cmps.map((c) => ({ diffState: c.diffState })),
    findings: fnds.map((f) => ({ severity: f.severity, reviewState: f.reviewState, preExisting: f.preExisting })),
  });
  const cells = jobs.map((j) => {
    const cmp = cmps.find((c) => c.captureJobId === j.id) ?? null;
    const f = fnds.filter((x) => x.captureJobId === j.id);
    return {
      job: {
        id: j.id, pageId: j.pageId, deviceProfileId: j.deviceProfileId, status: j.status, errorCode: j.errorCode, errorMessage: j.errorMessage,
        httpStatus: j.httpStatus, stable: j.stable, thumbnailArtifactId: j.thumbnailArtifactId, artifactId: j.artifactId, attempts: j.attempts,
        timings: j.timings as Record<string, number> | null, blockedRequests: (j.blockedRequests as { url: string; reason: string }[] | null) ?? [],
        startedAt: j.startedAt, finishedAt: j.finishedAt,
      },
      comparison: cmp,
      findings: f,
    };
  });
  return { run, project, role, snapshot: snap, environment: env, baselineVersion, parent, children, createdByName: createdBy?.name ?? null, cells, readiness, derivedVersions: derivedVersion };
}

export async function runProgress(ctx: Ctx, actor: Actor, runId: string) {
  const { run } = await requireRun(ctx.db, actor, runId, "project.view");
  const rows = await ctx.db
    .select({ status: s.captureJobs.status, n: sql<number>`count(*)::int` })
    .from(s.captureJobs)
    .where(eq(s.captureJobs.runId, runId))
    .groupBy(s.captureJobs.status);
  const counts = Object.fromEntries(rows.map((r) => [r.status, r.n]));
  return { status: run.status, total: run.totalJobs, counts };
}

export async function recentRunsForActor(ctx: Ctx, actor: Actor, since: Date | null, limit = 10) {
  return ctx.db
    .select({ run: s.testRuns, projectName: s.projects.name })
    .from(s.testRuns)
    .innerJoin(s.projects, eq(s.projects.id, s.testRuns.projectId))
    .innerJoin(s.projectMembers, and(eq(s.projectMembers.projectId, s.projects.id), eq(s.projectMembers.userId, actor.userId)))
    .where(and(eq(s.testRuns.orgId, actor.orgId), since ? gte(s.testRuns.createdAt, since) : or(isNull(s.testRuns.finishedAt), sql`true`)))
    .orderBy(desc(s.testRuns.createdAt))
    .limit(limit);
}

export async function runIdsForProjects(ctx: Ctx, projectIds: string[]) {
  if (!projectIds.length) return [];
  return ctx.db.select({ id: s.testRuns.id }).from(s.testRuns).where(inArray(s.testRuns.projectId, projectIds));
}
