import type { OrgRole, ProjectRole } from "./enums";

/**
 * Server-side permission matrix. UI hiding is never authorization — every API/service call
 * must check these. Super Admin manages the organisation but does NOT get implicit access to
 * project screenshots: they must hold an explicit (audited) project membership.
 */
export const PROJECT_PERMISSIONS = [
  "project.view",
  "project.configure",
  "project.manageMembers",
  "run.create",
  "run.cancel",
  "finding.comment",
  "finding.assign",
  "finding.markReady",
  "finding.approve",
  "baseline.approve",
  "baseline.promote",
  "report.view",
  "artifact.view",
] as const;
export type ProjectPermission = (typeof PROJECT_PERMISSIONS)[number];

export const ORG_PERMISSIONS = ["org.manageUsers", "org.createProject", "org.viewAudit", "org.viewWorkers", "org.manageSettings"] as const;
export type OrgPermission = (typeof ORG_PERMISSIONS)[number];

const MATRIX: Record<ProjectRole, ReadonlySet<ProjectPermission>> = {
  PROJECT_ADMIN: new Set(PROJECT_PERMISSIONS),
  REVIEWER: new Set<ProjectPermission>([
    "project.view",
    "run.create",
    "run.cancel",
    "finding.comment",
    "finding.assign",
    "finding.markReady",
    "finding.approve",
    "baseline.approve",
    "baseline.promote",
    "report.view",
    "artifact.view",
  ]),
  DEVELOPER: new Set<ProjectPermission>([
    "project.view",
    "run.create",
    "run.cancel",
    "finding.comment",
    "finding.markReady",
    "report.view",
    "artifact.view",
  ]),
  VIEWER: new Set<ProjectPermission>(["project.view", "report.view", "artifact.view"]),
};

export function projectCan(role: ProjectRole | null | undefined, perm: ProjectPermission): boolean {
  if (!role) return false;
  return MATRIX[role].has(perm);
}

export function orgCan(role: OrgRole | null | undefined, perm: OrgPermission): boolean {
  if (!role) return false;
  if (role === "SUPER_ADMIN") return true;
  return false;
}

/** Project creation: org Super Admins, or members flagged as project creators (PM). */
export function canCreateProject(orgRole: OrgRole, isProjectCreator: boolean): boolean {
  return orgRole === "SUPER_ADMIN" || isProjectCreator;
}
