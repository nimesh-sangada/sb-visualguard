import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { DEFAULT_CAPTURE_SETTINGS, DEFAULT_DEVICES, type CaptureSettings } from "@sbvg/contracts";
import type { Db, DbOrTx } from "./client";
import { hashPassword } from "./password";
import * as s from "./schema";

export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

export function configHash(settings: CaptureSettings): string {
  return createHash("sha256").update(stableStringify(settings)).digest("hex").slice(0, 32);
}

export const DEMO_USERS = [
  { email: "admin@visualguard.local", name: "Asha Admin", orgRole: "SUPER_ADMIN" as const, canCreate: true, projectRole: "PROJECT_ADMIN" as const },
  { email: "pm@visualguard.local", name: "Priya PM", orgRole: "MEMBER" as const, canCreate: true, projectRole: "PROJECT_ADMIN" as const },
  { email: "qa@visualguard.local", name: "Quinn QA", orgRole: "MEMBER" as const, canCreate: false, projectRole: "REVIEWER" as const },
  { email: "dev@visualguard.local", name: "Dev Patel", orgRole: "MEMBER" as const, canCreate: false, projectRole: "DEVELOPER" as const },
  { email: "viewer@visualguard.local", name: "Vik Viewer", orgRole: "MEMBER" as const, canCreate: false, projectRole: "VIEWER" as const },
];

export interface SeedResult {
  orgId: string;
  otherOrgId: string;
  projectId: string;
  otherProjectId: string;
  environmentId: string;
  users: Record<string, string>;
  otherUserId: string;
}

export async function createProjectConfig(
  tx: DbOrTx,
  p: {
    orgId: string;
    projectId: string;
    actorId: string | null;
    baseUrl: string;
    envKind: "PRODUCTION" | "UAT" | "STAGING" | "LOCAL_FIXTURE";
    envName: string;
    routes: { routeKey: string; name: string }[];
    settings?: CaptureSettings;
  },
) {
  const origin = new URL(p.baseUrl).origin.toLowerCase();
  const [env] = await tx
    .insert(s.environments)
    .values({ projectId: p.projectId, name: p.envName, kind: p.envKind, baseUrl: p.baseUrl.replace(/\/$/, ""), origin })
    .returning();
  await tx.insert(s.authorizedDomains).values({ projectId: p.projectId, origin, kind: "PAGE", createdBy: p.actorId }).onConflictDoNothing();
  const pageRows = p.routes.length
    ? await tx
        .insert(s.pages)
        .values(p.routes.map((r, i) => ({ projectId: p.projectId, routeKey: r.routeKey, name: r.name, sort: i })))
        .returning()
    : [];
  const devices = await tx
    .insert(s.deviceProfiles)
    .values(DEFAULT_DEVICES.map((d, i) => ({ projectId: p.projectId, key: d.key, name: d.name, width: d.width, height: d.height, sort: i })))
    .returning();
  const settings = p.settings ?? DEFAULT_CAPTURE_SETTINGS;
  await tx.insert(s.captureProfileVersions).values({ projectId: p.projectId, revision: 1, settings, configHash: configHash(settings), createdBy: p.actorId });
  return { env: env!, pages: pageRows, devices };
}

/** Idempotent demo seed. Clearly labelled DEMO; refuses to run in production. */
export async function seedDemo(db: Db, opts: { password: string; fixtureBaseUrl: string }): Promise<SeedResult> {
  if (process.env.NODE_ENV === "production" || process.env.APP_ENV === "production" || process.env.APP_ENV === "staging") throw new Error("Refusing to seed demo data in production/staging.");
  if (opts.password.length < 12) throw new Error("Demo password must be at least 12 characters.");

  return db.transaction(async (tx) => {
    const existing = await tx.query.organizations.findFirst({ where: eq(s.organizations.slug, "sb-demo") });
    if (existing) {
      const proj = await tx.query.projects.findFirst({ where: and(eq(s.projects.orgId, existing.id), eq(s.projects.name, "Demo Realty website")) });
      const other = await tx.query.organizations.findFirst({ where: eq(s.organizations.slug, "other-agency-demo") });
      const otherProj = other ? await tx.query.projects.findFirst({ where: eq(s.projects.orgId, other.id) }) : null;
      const env = proj ? await tx.query.environments.findFirst({ where: eq(s.environments.projectId, proj.id) }) : null;
      const users: Record<string, string> = {};
      for (const u of DEMO_USERS) {
        const row = await tx.query.users.findFirst({ where: eq(s.users.email, u.email) });
        if (row) users[u.email] = row.id;
      }
      const otherUser = await tx.query.users.findFirst({ where: eq(s.users.email, "outsider@other-agency.local") });
      return {
        orgId: existing.id,
        otherOrgId: other!.id,
        projectId: proj!.id,
        otherProjectId: otherProj!.id,
        environmentId: env!.id,
        users,
        otherUserId: otherUser!.id,
      };
    }

    const passwordHash = await hashPassword(opts.password);
    const [org] = await tx.insert(s.organizations).values({ name: "SB Demo Workspace (DEMO)", slug: "sb-demo", isDemo: true }).returning();
    const users: Record<string, string> = {};
    for (const u of DEMO_USERS) {
      const [row] = await tx.insert(s.users).values({ email: u.email, name: u.name, passwordHash }).returning();
      users[u.email] = row!.id;
      await tx.insert(s.memberships).values({ orgId: org!.id, userId: row!.id, role: u.orgRole, canCreateProjects: u.canCreate });
    }
    const [project] = await tx
      .insert(s.projects)
      .values({ orgId: org!.id, clientName: "Demo Realty (fictional)", name: "Demo Realty website", isDemo: true, ownerId: users["pm@visualguard.local"] })
      .returning();
    for (const u of DEMO_USERS) {
      await tx.insert(s.projectMembers).values({ projectId: project!.id, userId: users[u.email]!, role: u.projectRole });
    }
    const cfg = await createProjectConfig(tx, {
      orgId: org!.id,
      projectId: project!.id,
      actorId: users["pm@visualguard.local"]!,
      baseUrl: opts.fixtureBaseUrl,
      envKind: "LOCAL_FIXTURE",
      envName: "Fixture (local)",
      routes: [
        { routeKey: "/", name: "Home" },
        { routeKey: "/contact-us", name: "Contact us" },
        { routeKey: "/projects", name: "Projects" },
      ],
      settings: { ...DEFAULT_CAPTURE_SETTINGS, readinessSelector: '[data-testid="site-footer"]' },
    });
    const pageId = (rk: string) => cfg.pages.find((p) => p.routeKey === rk)!.id;
    await tx.insert(s.requiredElementRules).values([
      { projectId: project!.id, selector: '[data-testid="primary-nav"]', description: "Primary navigation", createdBy: users["pm@visualguard.local"] },
      { projectId: project!.id, pageId: pageId("/"), selector: '[data-testid="hero-cta"]', description: "Hero 'Book a viewing' CTA", createdBy: users["pm@visualguard.local"] },
      { projectId: project!.id, pageId: pageId("/contact-us"), selector: '[data-testid="contact-submit"]', description: "Contact form submit button", createdBy: users["pm@visualguard.local"] },
      { projectId: project!.id, pageId: pageId("/projects"), selector: '[data-testid="projects-cta"]', description: "Projects enquiry CTA", createdBy: users["pm@visualguard.local"] },
    ]);

    // Second tenant for isolation tests / demos.
    const [other] = await tx.insert(s.organizations).values({ name: "Other Agency (DEMO)", slug: "other-agency-demo", isDemo: true }).returning();
    const [outsider] = await tx.insert(s.users).values({ email: "outsider@other-agency.local", name: "Olly Outsider", passwordHash }).returning();
    await tx.insert(s.memberships).values({ orgId: other!.id, userId: outsider!.id, role: "SUPER_ADMIN", canCreateProjects: true });
    const [otherProject] = await tx
      .insert(s.projects)
      .values({ orgId: other!.id, clientName: "Other Client (fictional)", name: "Other client site", isDemo: true, ownerId: outsider!.id })
      .returning();
    await tx.insert(s.projectMembers).values({ projectId: otherProject!.id, userId: outsider!.id, role: "PROJECT_ADMIN" });
    await createProjectConfig(tx, {
      orgId: other!.id,
      projectId: otherProject!.id,
      actorId: outsider!.id,
      baseUrl: opts.fixtureBaseUrl,
      envKind: "LOCAL_FIXTURE",
      envName: "Fixture (local)",
      routes: [{ routeKey: "/", name: "Home" }],
    });

    return {
      orgId: org!.id,
      otherOrgId: other!.id,
      projectId: project!.id,
      otherProjectId: otherProject!.id,
      environmentId: cfg.env.id,
      users,
      otherUserId: outsider!.id,
    };
  });
}
