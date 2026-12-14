import { and, eq } from "drizzle-orm";
import { projectCan, type ProjectPermission, type ProjectRole } from "@sbvg/contracts";
import { s, type DbOrTx } from "@sbvg/db";
import type { Actor } from "../ctx";
import { forbidden, notFound } from "../errors";

export type ProjectRow = typeof s.projects.$inferSelect;

/**
 * Load a project within the actor's organisation and check a permission.
 * Non-members (including other tenants) get 404 so existence is not leaked;
 * members lacking the permission get 403. Super Admins need explicit membership.
 */
export async function requireProject(db: DbOrTx, actor: Actor, projectId: string, perm: ProjectPermission): Promise<{ project: ProjectRow; role: ProjectRole }> {
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) throw notFound("Project");
  const rows = await db
    .select({ project: s.projects, role: s.projectMembers.role })
    .from(s.projects)
    .leftJoin(s.projectMembers, and(eq(s.projectMembers.projectId, s.projects.id), eq(s.projectMembers.userId, actor.userId)))
    .where(and(eq(s.projects.id, projectId), eq(s.projects.orgId, actor.orgId)))
    .limit(1);
  const r = rows[0];
  if (!r || !r.role) throw notFound("Project");
  if (!projectCan(r.role, perm)) throw forbidden();
  return { project: r.project, role: r.role };
}

export async function projectRole(db: DbOrTx, actor: Actor, projectId: string): Promise<ProjectRole | null> {
  const r = await db
    .select({ role: s.projectMembers.role })
    .from(s.projectMembers)
    .innerJoin(s.projects, eq(s.projects.id, s.projectMembers.projectId))
    .where(and(eq(s.projectMembers.projectId, projectId), eq(s.projectMembers.userId, actor.userId), eq(s.projects.orgId, actor.orgId)))
    .limit(1);
  return r[0]?.role ?? null;
}

/** Resolve the project that owns a run and check permission. */
export async function requireRun(db: DbOrTx, actor: Actor, runId: string, perm: ProjectPermission) {
  if (!/^[0-9a-f-]{36}$/i.test(runId)) throw notFound("Run");
  const run = await db.query.testRuns.findFirst({ where: and(eq(s.testRuns.id, runId), eq(s.testRuns.orgId, actor.orgId)) });
  if (!run) throw notFound("Run");
  const p = await requireProject(db, actor, run.projectId, perm).catch((e) => {
    if ((e as { status?: number }).status === 404) throw notFound("Run");
    throw e;
  });
  return { run, ...p };
}

export async function requireFinding(db: DbOrTx, actor: Actor, findingId: string, perm: ProjectPermission) {
  if (!/^[0-9a-f-]{36}$/i.test(findingId)) throw notFound("Finding");
  const f = await db.query.findings.findFirst({ where: eq(s.findings.id, findingId) });
  if (!f) throw notFound("Finding");
  const p = await requireProject(db, actor, f.projectId, perm).catch((e) => {
    if ((e as { status?: number }).status === 404) throw notFound("Finding");
    throw e;
  });
  return { finding: f, ...p };
}
