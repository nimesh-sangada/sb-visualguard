import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  canCreateProject,
  captureSettingsSchema,
  createProjectSchema,
  DEFAULT_CAPTURE_SETTINGS,
  deviceProfileSchema,
  environmentSchema,
  maskRuleSchema,
  memberSchema,
  pagesSchema,
  requiredElementSchema,
  updateProjectSchema,
  type CaptureSettings,
} from "@sbvg/contracts";
import { checkUrlStatic, normalizeOrigin } from "@sbvg/config/url-policy";
import { fixtureAllowed, fixtureHosts } from "@sbvg/config";
import { configHash, createProjectConfig, s, writeAudit, type DbOrTx } from "@sbvg/db";
import type { Actor, Ctx } from "../ctx";
import { badRequest, conflict, forbidden, notFound } from "../errors";
import { requireProject } from "./access";

/** Validate a base URL for capture authorisation (SSRF-safe static checks; fixture exception dev-only). */
export function validateBaseUrl(ctx: Ctx, url: string, kind: string): string {
  const origin = normalizeOrigin(url);
  if (!origin) throw badRequest("Invalid URL");
  const allowFixture = fixtureAllowed(ctx.env);
  if (kind === "LOCAL_FIXTURE" && !allowFixture) throw badRequest("Local fixture environments are only available in development.");
  const res = checkUrlStatic(url, { allowedOrigins: [origin], allowLocalFixture: allowFixture && kind === "LOCAL_FIXTURE", fixtureHosts: fixtureHosts(ctx.env) });
  if (!res.ok) throw badRequest(`URL not allowed: ${res.reason}`);
  return origin;
}

export async function listProjects(ctx: Ctx, actor: Actor) {
  const rows = await ctx.db
    .select({ project: s.projects, role: s.projectMembers.role })
    .from(s.projects)
    .leftJoin(s.projectMembers, and(eq(s.projectMembers.projectId, s.projects.id), eq(s.projectMembers.userId, actor.userId)))
    .where(eq(s.projects.orgId, actor.orgId))
    .orderBy(asc(s.projects.name));
  const visible = rows.filter((r) => r.role || actor.orgRole === "SUPER_ADMIN");
  const ids = visible.map((r) => r.project.id);
  if (!ids.length) return [];
  const envs = await ctx.db.select().from(s.environments).where(inArray(s.environments.projectId, ids));
  const lastRuns = await ctx.db
    .selectDistinctOn([s.testRuns.projectId], { projectId: s.testRuns.projectId, id: s.testRuns.id, kind: s.testRuns.kind, status: s.testRuns.status, createdAt: s.testRuns.createdAt, number: s.testRuns.number, releaseLabel: s.testRuns.releaseLabel })
    .from(s.testRuns)
    .where(inArray(s.testRuns.projectId, ids))
    .orderBy(s.testRuns.projectId, desc(s.testRuns.createdAt));
  const pageCounts = await ctx.db
    .select({ projectId: s.pages.projectId, n: sql<number>`count(*)::int` })
    .from(s.pages)
    .where(inArray(s.pages.projectId, ids))
    .groupBy(s.pages.projectId);
  const owners = await ctx.db.select({ id: s.users.id, name: s.users.name }).from(s.users).where(inArray(s.users.id, visible.map((v) => v.project.ownerId).filter(Boolean) as string[]));
  return visible.map((r) => ({
    ...r.project,
    role: r.role,
    environments: envs.filter((e) => e.projectId === r.project.id),
    lastRun: lastRuns.find((l) => l.projectId === r.project.id) ?? null,
    pageCount: pageCounts.find((p) => p.projectId === r.project.id)?.n ?? 0,
    ownerName: owners.find((o) => o.id === r.project.ownerId)?.name ?? null,
  }));
}

export async function createProject(ctx: Ctx, actor: Actor, input: unknown) {
  if (!canCreateProject(actor.orgRole, actor.canCreateProjects)) throw forbidden("Only Super Admins and project creators can create projects");
  const data = createProjectSchema.parse(input);
  validateBaseUrl(ctx, data.productionUrl, "PRODUCTION");
  if (data.uatUrl) validateBaseUrl(ctx, data.uatUrl, "UAT");
  const org = await ctx.db.query.organizations.findFirst({ where: eq(s.organizations.id, actor.orgId) });
  if (data.pages.length > (org?.maxPagesPerProject ?? 200)) throw badRequest("Page limit exceeded");
  return ctx.db.transaction(async (tx) => {
    const [project] = await tx.insert(s.projects).values({ orgId: actor.orgId, clientName: data.clientName, name: data.name, ownerId: actor.userId }).returning();
    await tx.insert(s.projectMembers).values({ projectId: project!.id, userId: actor.userId, role: "PROJECT_ADMIN" });
    const uniq = [...new Map(data.pages.map((p) => [p.routeKey, p])).values()];
    await createProjectConfig(tx, {
      orgId: actor.orgId,
      projectId: project!.id,
      actorId: actor.userId,
      baseUrl: data.productionUrl,
      envKind: "PRODUCTION",
      envName: "Production",
      routes: uniq.map((p) => ({ routeKey: p.routeKey, name: p.name ?? (p.routeKey === "/" ? "Home" : p.routeKey) })),
      settings: DEFAULT_CAPTURE_SETTINGS,
    });
    if (data.uatUrl) {
      const origin = normalizeOrigin(data.uatUrl)!;
      await tx.insert(s.environments).values({ projectId: project!.id, name: "UAT", kind: "UAT", baseUrl: data.uatUrl.replace(/\/$/, ""), origin });
      await tx.insert(s.authorizedDomains).values({ projectId: project!.id, origin, createdBy: actor.userId }).onConflictDoNothing();
    }
    await writeAudit(tx, { orgId: actor.orgId, projectId: project!.id, actorId: actor.userId, action: "project.create", targetType: "project", targetId: project!.id, metadata: { name: data.name } });
    return project!;
  });
}

export async function getProjectDetail(ctx: Ctx, actor: Actor, projectId: string) {
  const { project, role } = await requireProject(ctx.db, actor, projectId, "project.view");
  const [pages, envs, devices, masks, required, members, profile, domains] = await Promise.all([
    ctx.db.select().from(s.pages).where(eq(s.pages.projectId, projectId)).orderBy(asc(s.pages.sort), asc(s.pages.routeKey)),
    ctx.db.select().from(s.environments).where(eq(s.environments.projectId, projectId)).orderBy(asc(s.environments.createdAt)),
    ctx.db.select().from(s.deviceProfiles).where(eq(s.deviceProfiles.projectId, projectId)).orderBy(asc(s.deviceProfiles.sort)),
    ctx.db.select().from(s.maskRules).where(eq(s.maskRules.projectId, projectId)).orderBy(asc(s.maskRules.createdAt)),
    ctx.db.select().from(s.requiredElementRules).where(eq(s.requiredElementRules.projectId, projectId)).orderBy(asc(s.requiredElementRules.createdAt)),
    ctx.db
      .select({ id: s.projectMembers.id, userId: s.users.id, name: s.users.name, email: s.users.email, role: s.projectMembers.role })
      .from(s.projectMembers)
      .innerJoin(s.users, eq(s.users.id, s.projectMembers.userId))
      .where(eq(s.projectMembers.projectId, projectId))
      .orderBy(asc(s.users.name)),
    latestProfile(ctx.db, projectId),
    ctx.db.select().from(s.authorizedDomains).where(eq(s.authorizedDomains.projectId, projectId)),
  ]);
  return { project, role, pages, environments: envs, devices, masks, required, members, profile, domains };
}

export async function latestProfile(db: DbOrTx, projectId: string) {
  const p = await db.query.captureProfileVersions.findFirst({ where: eq(s.captureProfileVersions.projectId, projectId), orderBy: [desc(s.captureProfileVersions.revision)] });
  if (!p) throw notFound("Capture profile");
  return { ...p, settings: { ...DEFAULT_CAPTURE_SETTINGS, ...(p.settings as Partial<CaptureSettings>) } };
}

async function audit(ctx: Ctx, actor: Actor, projectId: string, action: string, targetType: string, targetId: string | null, metadata: Record<string, unknown> = {}) {
  await writeAudit(ctx.db, { orgId: actor.orgId, projectId, actorId: actor.userId, action, targetType, targetId, metadata });
}

export async function updateProject(ctx: Ctx, actor: Actor, projectId: string, input: unknown) {
  await requireProject(ctx.db, actor, projectId, "project.configure");
  const data = updateProjectSchema.parse(input);
  const [p] = await ctx.db.update(s.projects).set({ ...data, updatedAt: new Date() }).where(eq(s.projects.id, projectId)).returning();
  await audit(ctx, actor, projectId, "project.update", "project", projectId, data);
  return p;
}

export async function addPages(ctx: Ctx, actor: Actor, projectId: string, input: unknown) {
  await requireProject(ctx.db, actor, projectId, "project.configure");
  const { pages } = pagesSchema.parse(input);
  const org = await ctx.db.query.organizations.findFirst({ where: eq(s.organizations.id, actor.orgId) });
  const [{ n }] = (await ctx.db.select({ n: sql<number>`count(*)::int` }).from(s.pages).where(eq(s.pages.projectId, projectId))) as [{ n: number }];
  if (n + pages.length > (org?.maxPagesPerProject ?? 200)) throw badRequest(`Page limit (${org?.maxPagesPerProject}) exceeded`);
  const rows = await ctx.db
    .insert(s.pages)
    .values(pages.map((p, i) => ({ projectId, routeKey: p.routeKey, name: p.name ?? (p.routeKey === "/" ? "Home" : p.routeKey), sort: n + i })))
    .onConflictDoNothing()
    .returning();
  await audit(ctx, actor, projectId, "page.add", "page", null, { routes: rows.map((r) => r.routeKey) });
  return rows;
}

export async function setPageEnabled(ctx: Ctx, actor: Actor, projectId: string, pageId: string, enabled: boolean) {
  await requireProject(ctx.db, actor, projectId, "project.configure");
  const [p] = await ctx.db.update(s.pages).set({ enabled }).where(and(eq(s.pages.id, pageId), eq(s.pages.projectId, projectId))).returning();
  if (!p) throw notFound("Page");
  await audit(ctx, actor, projectId, enabled ? "page.enable" : "page.disable", "page", pageId);
  return p;
}

export async function addEnvironment(ctx: Ctx, actor: Actor, projectId: string, input: unknown) {
  await requireProject(ctx.db, actor, projectId, "project.configure");
  const data = environmentSchema.parse(input);
  const origin = validateBaseUrl(ctx, data.baseUrl, data.kind);
  const [env] = await ctx.db
    .insert(s.environments)
    .values({ projectId, name: data.name, kind: data.kind, baseUrl: data.baseUrl.replace(/\/$/, ""), origin })
    .onConflictDoNothing()
    .returning();
  if (!env) throw conflict("An environment with this name already exists");
  await ctx.db.insert(s.authorizedDomains).values({ projectId, origin, createdBy: actor.userId }).onConflictDoNothing();
  await audit(ctx, actor, projectId, "environment.add", "environment", env.id, { origin, kind: data.kind });
  return env;
}

export async function upsertDevice(ctx: Ctx, actor: Actor, projectId: string, input: unknown) {
  await requireProject(ctx.db, actor, projectId, "project.configure");
  const d = deviceProfileSchema.parse(input);
  const [row] = await ctx.db
    .insert(s.deviceProfiles)
    .values({ projectId, key: d.key, name: d.name, width: d.width, height: d.height, enabled: d.enabled, sort: 10 })
    .onConflictDoUpdate({ target: [s.deviceProfiles.projectId, s.deviceProfiles.key], set: { name: d.name, enabled: d.enabled } })
    .returning();
  await audit(ctx, actor, projectId, "device.upsert", "device", row!.id, d);
  return row;
}

/** Settings changes create a new immutable profile revision; old runs keep their snapshot. */
export async function updateCaptureSettings(ctx: Ctx, actor: Actor, projectId: string, input: unknown) {
  await requireProject(ctx.db, actor, projectId, "project.configure");
  const settings = captureSettingsSchema.parse(input);
  if (settings.ignoreBelowPercent > settings.reviewAbovePercent) throw badRequest("Ignore threshold must not exceed review threshold");
  return ctx.db.transaction(async (tx) => {
    const cur = await latestProfile(tx, projectId);
    const [row] = await tx
      .insert(s.captureProfileVersions)
      .values({ projectId, revision: cur.revision + 1, settings, configHash: configHash(settings), createdBy: actor.userId })
      .returning();
    await writeAudit(tx, { orgId: actor.orgId, projectId, actorId: actor.userId, action: "profile.revise", targetType: "capture_profile", targetId: row!.id, metadata: { revision: row!.revision } });
    return row;
  });
}

async function assertPageInProject(db: DbOrTx, projectId: string, pageId?: string | null) {
  if (!pageId) return;
  const p = await db.query.pages.findFirst({ where: and(eq(s.pages.id, pageId), eq(s.pages.projectId, projectId)) });
  if (!p) throw notFound("Page");
}

export async function addMask(ctx: Ctx, actor: Actor, projectId: string, input: unknown) {
  await requireProject(ctx.db, actor, projectId, "project.configure");
  const d = maskRuleSchema.parse(input);
  await assertPageInProject(ctx.db, projectId, d.pageId);
  const [row] = await ctx.db.insert(s.maskRules).values({ projectId, pageId: d.pageId ?? null, selector: d.selector, reason: d.reason, createdBy: actor.userId }).returning();
  await audit(ctx, actor, projectId, "mask.add", "mask_rule", row!.id, d);
  return row;
}

export async function removeMask(ctx: Ctx, actor: Actor, projectId: string, id: string) {
  await requireProject(ctx.db, actor, projectId, "project.configure");
  const [row] = await ctx.db.update(s.maskRules).set({ enabled: false }).where(and(eq(s.maskRules.id, id), eq(s.maskRules.projectId, projectId))).returning();
  if (!row) throw notFound("Mask rule");
  await audit(ctx, actor, projectId, "mask.disable", "mask_rule", id);
}

export async function addRequired(ctx: Ctx, actor: Actor, projectId: string, input: unknown) {
  await requireProject(ctx.db, actor, projectId, "project.configure");
  const d = requiredElementSchema.parse(input);
  await assertPageInProject(ctx.db, projectId, d.pageId);
  const [row] = await ctx.db.insert(s.requiredElementRules).values({ projectId, pageId: d.pageId ?? null, selector: d.selector, description: d.description, createdBy: actor.userId }).returning();
  await audit(ctx, actor, projectId, "required.add", "required_rule", row!.id, d);
  return row;
}

export async function removeRequired(ctx: Ctx, actor: Actor, projectId: string, id: string) {
  await requireProject(ctx.db, actor, projectId, "project.configure");
  const [row] = await ctx.db.update(s.requiredElementRules).set({ enabled: false }).where(and(eq(s.requiredElementRules.id, id), eq(s.requiredElementRules.projectId, projectId))).returning();
  if (!row) throw notFound("Required element rule");
  await audit(ctx, actor, projectId, "required.disable", "required_rule", id);
}

export async function setMember(ctx: Ctx, actor: Actor, projectId: string, input: unknown) {
  await requireProject(ctx.db, actor, projectId, "project.manageMembers");
  const d = memberSchema.parse(input);
  const inOrg = await ctx.db.query.memberships.findFirst({ where: and(eq(s.memberships.userId, d.userId), eq(s.memberships.orgId, actor.orgId)) });
  if (!inOrg) throw notFound("User");
  await ctx.db
    .insert(s.projectMembers)
    .values({ projectId, userId: d.userId, role: d.role })
    .onConflictDoUpdate({ target: [s.projectMembers.projectId, s.projectMembers.userId], set: { role: d.role } });
  await audit(ctx, actor, projectId, "member.set", "user", d.userId, { role: d.role });
}

export async function removeMember(ctx: Ctx, actor: Actor, projectId: string, userId: string) {
  await requireProject(ctx.db, actor, projectId, "project.manageMembers");
  const admins = await ctx.db.select().from(s.projectMembers).where(and(eq(s.projectMembers.projectId, projectId), eq(s.projectMembers.role, "PROJECT_ADMIN")));
  if (admins.length === 1 && admins[0]!.userId === userId) throw conflict("A project needs at least one Project Admin");
  await ctx.db.delete(s.projectMembers).where(and(eq(s.projectMembers.projectId, projectId), eq(s.projectMembers.userId, userId)));
  await audit(ctx, actor, projectId, "member.remove", "user", userId);
}

/** Super Admin support access: explicit, audited self-assignment (no silent blanket access). */
export async function superAdminJoin(ctx: Ctx, actor: Actor, projectId: string, reason: string) {
  if (actor.orgRole !== "SUPER_ADMIN") throw forbidden();
  if (!reason || reason.trim().length < 5) throw badRequest("A reason is required for support access");
  const project = await ctx.db.query.projects.findFirst({ where: and(eq(s.projects.id, projectId), eq(s.projects.orgId, actor.orgId)) });
  if (!project) throw notFound("Project");
  await ctx.db.insert(s.projectMembers).values({ projectId, userId: actor.userId, role: "PROJECT_ADMIN" }).onConflictDoNothing();
  await audit(ctx, actor, projectId, "support.join", "project", projectId, { reason: reason.trim().slice(0, 500) });
}

export async function orgUsers(ctx: Ctx, actor: Actor) {
  return ctx.db
    .select({ id: s.users.id, name: s.users.name, email: s.users.email, role: s.memberships.role, canCreateProjects: s.memberships.canCreateProjects, lastLoginAt: s.users.lastLoginAt })
    .from(s.memberships)
    .innerJoin(s.users, eq(s.users.id, s.memberships.userId))
    .where(eq(s.memberships.orgId, actor.orgId))
    .orderBy(asc(s.users.name));
}
