import { and, desc, eq, inArray } from "drizzle-orm";
import {
  assignSchema,
  commentSchema,
  findingNeedsReview,
  overrideFindingSchema,
  projectCan,
  reviewSchema,
  type ReviewAction,
  type ReviewState,
} from "@sbvg/contracts";
import { s, writeAudit, type DbOrTx } from "@sbvg/db";
import type { Actor, Ctx } from "../ctx";
import { badRequest, conflict, forbidden, notFound } from "../errors";
import { requireFinding, requireProject } from "./access";

const TRANSITIONS: Record<ReviewAction, { from: ReviewState[]; to: ReviewState; perm: "finding.markReady" | "finding.approve"; reasonRequired: boolean }> = {
  MARK_READY: { from: ["OPEN", "CHANGES_REQUESTED"], to: "IN_REVIEW", perm: "finding.markReady", reasonRequired: false },
  APPROVE: { from: ["OPEN", "IN_REVIEW", "CHANGES_REQUESTED"], to: "APPROVED", perm: "finding.approve", reasonRequired: false },
  REQUEST_CHANGES: { from: ["OPEN", "IN_REVIEW", "APPROVED"], to: "CHANGES_REQUESTED", perm: "finding.approve", reasonRequired: true },
  RESOLVE: { from: ["OPEN", "IN_REVIEW", "CHANGES_REQUESTED"], to: "RESOLVED", perm: "finding.approve", reasonRequired: true },
  REOPEN: { from: ["APPROVED", "RESOLVED"], to: "OPEN", perm: "finding.approve", reasonRequired: true },
};

/** Apply a review action atomically with audit. Uses row-version optimistic concurrency. */
async function applyReview(tx: DbOrTx, actor: Actor, finding: typeof s.findings.$inferSelect, project: typeof s.projects.$inferSelect, role: Parameters<typeof projectCan>[0], action: ReviewAction, reason?: string) {
  const t = TRANSITIONS[action];
  if (!projectCan(role, t.perm)) throw forbidden(action === "APPROVE" ? "Your role cannot approve findings" : undefined);
  if (t.reasonRequired && !reason?.trim()) throw badRequest("A reason is required for this action");
  if (!t.from.includes(finding.reviewState)) throw conflict(`Cannot ${action.toLowerCase().replace("_", " ")} a finding in state ${finding.reviewState}`);
  if (action === "APPROVE" && project.requireSeparateReviewer) {
    // Separation of duties: whoever marked it ready (the fixer) cannot also approve it.
    const lastReady = await tx.query.reviewDecisions.findFirst({
      where: and(eq(s.reviewDecisions.findingId, finding.id), eq(s.reviewDecisions.action, "MARK_READY")),
      orderBy: [desc(s.reviewDecisions.createdAt)],
    });
    if (lastReady?.actorId === actor.userId) throw forbidden("Separation of duties: you marked this finding ready, so another reviewer must approve it");
    if (finding.assigneeId === actor.userId) throw forbidden("Separation of duties: the assignee cannot approve their own finding");
  }
  const updated = await tx
    .update(s.findings)
    .set({ reviewState: t.to, rowVersion: finding.rowVersion + 1, updatedAt: new Date() })
    .where(and(eq(s.findings.id, finding.id), eq(s.findings.rowVersion, finding.rowVersion)))
    .returning();
  if (!updated.length) throw conflict("This finding was changed by someone else. Reload and try again.");
  await tx.insert(s.reviewDecisions).values({ findingId: finding.id, actorId: actor.userId, action, fromState: finding.reviewState, toState: t.to, reason: reason?.trim() || null });
  await writeAudit(tx, { orgId: actor.orgId, projectId: finding.projectId, actorId: actor.userId, action: `finding.${action.toLowerCase()}`, targetType: "finding", targetId: finding.id, metadata: { from: finding.reviewState, to: t.to, reason: reason?.slice(0, 500) } });
  return updated[0]!;
}

export async function reviewFinding(ctx: Ctx, actor: Actor, findingId: string, input: unknown) {
  const { action, reason } = reviewSchema.parse(input);
  return ctx.db.transaction(async (tx) => {
    const { finding, project, role } = await requireFinding(tx, actor, findingId, "project.view");
    return applyReview(tx, actor, finding, project, role, action, reason);
  });
}

/** Apply one decision to every reviewable finding of a comparison (e.g. "Approve intentional change"). */
export async function reviewComparison(ctx: Ctx, actor: Actor, comparisonId: string, input: unknown) {
  const { action, reason } = reviewSchema.parse(input);
  return ctx.db.transaction(async (tx) => {
    const cmp = await tx.query.comparisons.findFirst({ where: eq(s.comparisons.id, comparisonId) });
    if (!cmp) throw notFound("Comparison");
    const { project, role } = await requireProject(tx, actor, cmp.projectId, "project.view").catch((e) => {
      if ((e as { status?: number }).status === 404) throw notFound("Comparison");
      throw e;
    });
    const fs = await tx.select().from(s.findings).where(eq(s.findings.comparisonId, comparisonId));
    const targets = fs.filter((f) => findingNeedsReview(f) && TRANSITIONS[action].from.includes(f.reviewState));
    if (!targets.length) throw conflict("No findings in this result can take that action");
    const out = [];
    for (const f of targets) out.push(await applyReview(tx, actor, f, project, role, action, reason));
    return out;
  });
}

export async function commentOnFinding(ctx: Ctx, actor: Actor, findingId: string, input: unknown) {
  const { body } = commentSchema.parse(input);
  const { finding } = await requireFinding(ctx.db, actor, findingId, "finding.comment");
  const [c] = await ctx.db.insert(s.comments).values({ findingId, authorId: actor.userId, body }).returning();
  await writeAudit(ctx.db, { orgId: actor.orgId, projectId: finding.projectId, actorId: actor.userId, action: "finding.comment", targetType: "finding", targetId: findingId });
  return c;
}

export async function assignFinding(ctx: Ctx, actor: Actor, findingId: string, input: unknown) {
  const { assigneeId, dueDate } = assignSchema.parse(input);
  return ctx.db.transaction(async (tx) => {
    const { finding } = await requireFinding(tx, actor, findingId, "finding.assign");
    if (assigneeId) {
      const member = await tx.query.projectMembers.findFirst({ where: and(eq(s.projectMembers.projectId, finding.projectId), eq(s.projectMembers.userId, assigneeId)) });
      if (!member) throw badRequest("Assignee must be a member of this project");
    }
    const [f] = await tx.update(s.findings).set({ assigneeId, dueDate: dueDate ?? null, rowVersion: finding.rowVersion + 1, updatedAt: new Date() }).where(eq(s.findings.id, findingId)).returning();
    await writeAudit(tx, { orgId: actor.orgId, projectId: finding.projectId, actorId: actor.userId, action: "finding.assign", targetType: "finding", targetId: findingId, metadata: { assigneeId, dueDate } });
    if (assigneeId && assigneeId !== actor.userId) {
      await tx.insert(s.notifications).values({ orgId: actor.orgId, userId: assigneeId, kind: "finding.assigned", payload: { findingId, title: finding.title, by: actor.name } });
    }
    return f;
  });
}

/** Reviewer override of severity, always with a reason; original severity is preserved. */
export async function overrideSeverity(ctx: Ctx, actor: Actor, findingId: string, input: unknown) {
  const { severity, reason } = overrideFindingSchema.parse(input);
  return ctx.db.transaction(async (tx) => {
    const { finding } = await requireFinding(tx, actor, findingId, "finding.approve");
    const [f] = await tx.update(s.findings).set({ severity, severityOverrideReason: reason, rowVersion: finding.rowVersion + 1, updatedAt: new Date() }).where(eq(s.findings.id, findingId)).returning();
    await writeAudit(tx, { orgId: actor.orgId, projectId: finding.projectId, actorId: actor.userId, action: "finding.override_severity", targetType: "finding", targetId: findingId, metadata: { from: finding.severity, to: severity, reason } });
    return f;
  });
}

export async function findingHistory(ctx: Ctx, findingIds: string[]) {
  if (!findingIds.length) return { decisions: [], comments: [] };
  const [decisions, comments] = await Promise.all([
    ctx.db
      .select({ d: s.reviewDecisions, actorName: s.users.name })
      .from(s.reviewDecisions)
      .innerJoin(s.users, eq(s.users.id, s.reviewDecisions.actorId))
      .where(inArray(s.reviewDecisions.findingId, findingIds))
      .orderBy(s.reviewDecisions.createdAt),
    ctx.db
      .select({ c: s.comments, authorName: s.users.name })
      .from(s.comments)
      .innerJoin(s.users, eq(s.users.id, s.comments.authorId))
      .where(inArray(s.comments.findingId, findingIds))
      .orderBy(s.comments.createdAt),
  ]);
  return { decisions, comments };
}

/** Review inbox: unresolved findings assigned to me, plus (for reviewers) awaiting-review items. */
export async function reviewInbox(ctx: Ctx, actor: Actor) {
  const rows = await ctx.db
    .select({ f: s.findings, project: { id: s.projects.id, name: s.projects.name }, role: s.projectMembers.role, run: { id: s.testRuns.id, number: s.testRuns.number, releaseLabel: s.testRuns.releaseLabel }, page: { routeKey: s.pages.routeKey }, device: { name: s.deviceProfiles.name } })
    .from(s.findings)
    .innerJoin(s.projects, eq(s.projects.id, s.findings.projectId))
    .innerJoin(s.projectMembers, and(eq(s.projectMembers.projectId, s.projects.id), eq(s.projectMembers.userId, actor.userId)))
    .innerJoin(s.testRuns, eq(s.testRuns.id, s.findings.runId))
    .innerJoin(s.captureJobs, eq(s.captureJobs.id, s.findings.captureJobId))
    .innerJoin(s.pages, eq(s.pages.id, s.captureJobs.pageId))
    .innerJoin(s.deviceProfiles, eq(s.deviceProfiles.id, s.captureJobs.deviceProfileId))
    .where(and(eq(s.projects.orgId, actor.orgId), inArray(s.findings.reviewState, ["OPEN", "IN_REVIEW", "CHANGES_REQUESTED"]), eq(s.findings.preExisting, false)))
    .orderBy(desc(s.findings.createdAt))
    .limit(300);
  // Only findings from each project's latest run of that kind are actionable; older runs are superseded.
  const latest = await ctx.db
    .selectDistinctOn([s.testRuns.projectId], { projectId: s.testRuns.projectId, id: s.testRuns.id })
    .from(s.testRuns)
    .where(and(eq(s.testRuns.orgId, actor.orgId), eq(s.testRuns.kind, "COMPARISON")))
    .orderBy(s.testRuns.projectId, desc(s.testRuns.createdAt));
  const latestIds = new Set(latest.map((l) => l.id));
  return rows
    .filter((r) => r.f.severity !== "INFO")
    .map((r) => ({ ...r, superseded: !latestIds.has(r.run.id), assignedToMe: r.f.assigneeId === actor.userId }));
}
