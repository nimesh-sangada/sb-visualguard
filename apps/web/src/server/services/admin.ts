import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { s } from "@sbvg/db";
import type { Actor, Ctx } from "../ctx";
import { forbidden } from "../errors";

export async function listAudit(ctx: Ctx, actor: Actor, opts: { projectId?: string; limit?: number } = {}) {
  let projectFilter: string[] | null = null;
  if (actor.orgRole !== "SUPER_ADMIN") {
    const admin = await ctx.db
      .select({ id: s.projectMembers.projectId })
      .from(s.projectMembers)
      .where(and(eq(s.projectMembers.userId, actor.userId), eq(s.projectMembers.role, "PROJECT_ADMIN")));
    projectFilter = admin.map((a) => a.id);
    if (!projectFilter.length) throw forbidden("Audit history is available to Super Admins and Project Admins");
  }
  const where = and(
    eq(s.auditEvents.orgId, actor.orgId),
    opts.projectId ? eq(s.auditEvents.projectId, opts.projectId) : undefined,
    projectFilter ? inArray(s.auditEvents.projectId, projectFilter) : undefined,
  );
  return ctx.db
    .select({ e: s.auditEvents, actorName: s.users.name, projectName: s.projects.name })
    .from(s.auditEvents)
    .leftJoin(s.users, eq(s.users.id, s.auditEvents.actorId))
    .leftJoin(s.projects, eq(s.projects.id, s.auditEvents.projectId))
    .where(where)
    .orderBy(desc(s.auditEvents.createdAt))
    .limit(Math.min(opts.limit ?? 200, 500));
}

export async function systemHealth(ctx: Ctx, actor: Actor) {
  if (actor.orgRole !== "SUPER_ADMIN") throw forbidden();
  const [workers, queue, jobs, storage] = await Promise.all([
    ctx.db.select().from(s.workerHeartbeats).orderBy(desc(s.workerHeartbeats.lastSeenAt)),
    ctx.db
      .select({ queued: sql<number>`count(*) filter (where ${s.captureJobs.status} = 'QUEUED')::int`, running: sql<number>`count(*) filter (where ${s.captureJobs.status} = 'RUNNING')::int`, oldest: sql<Date | null>`min(${s.captureJobs.createdAt}) filter (where ${s.captureJobs.status} = 'QUEUED')` })
      .from(s.captureJobs)
      .innerJoin(s.projects, eq(s.projects.id, s.captureJobs.projectId))
      .where(eq(s.projects.orgId, actor.orgId)),
    ctx.db
      .select({ status: s.captureJobs.status, n: sql<number>`count(*)::int` })
      .from(s.captureJobs)
      .innerJoin(s.projects, eq(s.projects.id, s.captureJobs.projectId))
      .where(and(eq(s.projects.orgId, actor.orgId), sql`${s.captureJobs.createdAt} > now() - interval '24 hours'`))
      .groupBy(s.captureJobs.status),
    ctx.db
      .select({ projectId: s.screenshotArtifacts.projectId, name: s.projects.name, bytes: sql<number>`coalesce(sum(${s.screenshotArtifacts.bytes}),0)::bigint`, count: sql<number>`count(*)::int`, baselineRetained: sql<number>`count(*) filter (where ${s.screenshotArtifacts.retainUntil} is null)::int` })
      .from(s.screenshotArtifacts)
      .innerJoin(s.projects, eq(s.projects.id, s.screenshotArtifacts.projectId))
      .where(and(eq(s.screenshotArtifacts.orgId, actor.orgId), isNull(s.screenshotArtifacts.deletedAt)))
      .groupBy(s.screenshotArtifacts.projectId, s.projects.name),
  ]);
  const now = Date.now();
  return {
    workers: workers.map((w) => ({ ...w, online: now - w.lastSeenAt.getTime() < 30_000 })),
    queue: { queued: queue[0]?.queued ?? 0, running: queue[0]?.running ?? 0, oldestQueuedAt: queue[0]?.oldest ? new Date(queue[0].oldest) : null },
    deployTarget: ctx.env.DEPLOY_TARGET,
    captureBrowser: ctx.env.CAPTURE_BROWSER,
    jobs24h: Object.fromEntries(jobs.map((j) => [j.status, j.n])),
    storage: storage.map((x) => ({ ...x, bytes: Number(x.bytes) })),
    storageDriver: ctx.storage.driver,
    fixtureMode: ctx.env.ALLOW_LOCAL_FIXTURE,
  };
}

export async function listNotifications(ctx: Ctx, actor: Actor) {
  return ctx.db.select().from(s.notifications).where(and(eq(s.notifications.userId, actor.userId), eq(s.notifications.orgId, actor.orgId))).orderBy(desc(s.notifications.createdAt)).limit(30);
}

export async function orgInfo(ctx: Ctx, actor: Actor) {
  return ctx.db.query.organizations.findFirst({ where: eq(s.organizations.id, actor.orgId) });
}
