import { and, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { BLOCKING_SEVERITIES, computeReadiness, findingNeedsReview, SEVERITY_ORDER, type SeverityT } from "@sbvg/contracts";
import { s } from "@sbvg/db";
import type { Actor, Ctx } from "../ctx";

export type RangeKey = "7d" | "30d" | "90d" | "all";
export function rangeStart(r: RangeKey): Date | null {
  const d = { "7d": 7, "30d": 30, "90d": 90 } as const;
  return r === "all" ? null : new Date(Date.now() - d[r] * 86400_000);
}

// Distinct priorities so the recommendation never depends on the order captures happened to finish in.
// A covered interactive control (users cannot act) outranks a missing element.
export const TYPE_PRIORITY: Record<string, number> = { CAPTURE_FAILED: 7, ELEMENT_OBSTRUCTED: 6, REQUIRED_ELEMENT_MISSING: 5, HORIZONTAL_OVERFLOW: 4, OFFSCREEN_ELEMENT: 4, UNSTABLE_CAPTURE: 3, BROKEN_IMAGE: 3, TEXT_OVERFLOW: 2, LAYOUT_SHIFT: 1, VISUAL_CHANGE: 1 };

export function recommendationText(f: { type: string; selector: string | null; title: string }, where: string): string {
  switch (f.type) {
    case "ELEMENT_OBSTRUCTED":
      return `Fix the element covering ${f.selector ?? "a critical control"} on ${where} before release.`;
    case "REQUIRED_ELEMENT_MISSING":
      return `Restore the missing required element ${f.selector ?? ""} on ${where} before release.`;
    case "CAPTURE_FAILED":
      return `Investigate the failed capture of ${where}; the release cannot be verified until it succeeds.`;
    case "HORIZONTAL_OVERFLOW":
      return `Remove the horizontal overflow on ${where} before release.`;
    case "UNSTABLE_CAPTURE":
      return `Stabilise or mask the changing region on ${where}, then rerun.`;
    default:
      return `Review “${f.title}” on ${where}.`;
  }
}

/**
 * Overview metrics — every number comes from the database for projects the actor belongs to.
 * Blockers/approvals use each project's latest comparison run so superseded runs do not inflate counts.
 */
export async function getOverview(ctx: Ctx, actor: Actor, range: RangeKey) {
  const since = rangeStart(range);
  const memberProjects = await ctx.db
    .select({ id: s.projects.id, name: s.projects.name, isDemo: s.projects.isDemo, activeBaselineVersionId: s.projects.activeBaselineVersionId, clientName: s.projects.clientName })
    .from(s.projects)
    .innerJoin(s.projectMembers, and(eq(s.projectMembers.projectId, s.projects.id), eq(s.projectMembers.userId, actor.userId)))
    .where(and(eq(s.projects.orgId, actor.orgId), eq(s.projects.status, "ACTIVE")));
  const ids = memberProjects.map((p) => p.id);
  const empty = { projects: memberProjects, counts: { projects: ids.length, runs: 0, captured: 0, failed: 0, openBlockers: 0, pendingApprovals: 0, baselinesAwaitingApproval: 0 }, recentRuns: [], recommendation: null, readinessByProject: [] as { projectId: string; readiness: string; runId: string; runNumber: number }[], hasDemo: memberProjects.some((p) => p.isDemo) };
  if (!ids.length) return empty;

  const runWhere = since ? and(inArray(s.testRuns.projectId, ids), gte(s.testRuns.createdAt, since)) : inArray(s.testRuns.projectId, ids);
  const [[runCount], captureCounts, recentRuns] = await Promise.all([
    ctx.db.select({ n: sql<number>`count(*)::int` }).from(s.testRuns).where(runWhere),
    ctx.db
      .select({ status: s.captureJobs.status, n: sql<number>`count(*)::int` })
      .from(s.captureJobs)
      .where(since ? and(inArray(s.captureJobs.projectId, ids), gte(s.captureJobs.createdAt, since)) : inArray(s.captureJobs.projectId, ids))
      .groupBy(s.captureJobs.status),
    ctx.db
      .select({ run: s.testRuns, projectName: s.projects.name })
      .from(s.testRuns)
      .innerJoin(s.projects, eq(s.projects.id, s.testRuns.projectId))
      .where(runWhere)
      .orderBy(desc(s.testRuns.createdAt))
      .limit(8),
  ]);

  const latestCmp = await ctx.db
    .selectDistinctOn([s.testRuns.projectId], { id: s.testRuns.id, projectId: s.testRuns.projectId, number: s.testRuns.number, status: s.testRuns.status, kind: s.testRuns.kind })
    .from(s.testRuns)
    .where(and(inArray(s.testRuns.projectId, ids), eq(s.testRuns.kind, "COMPARISON")))
    .orderBy(s.testRuns.projectId, desc(s.testRuns.createdAt));
  const latestIds = latestCmp.map((r) => r.id);
  const latestFindings = latestIds.length
    ? await ctx.db
        .select({ f: s.findings, routeKey: s.pages.routeKey, device: s.deviceProfiles.name, comparisonId: s.findings.comparisonId })
        .from(s.findings)
        .innerJoin(s.captureJobs, eq(s.captureJobs.id, s.findings.captureJobId))
        .innerJoin(s.pages, eq(s.pages.id, s.captureJobs.pageId))
        .innerJoin(s.deviceProfiles, eq(s.deviceProfiles.id, s.captureJobs.deviceProfileId))
        .where(inArray(s.findings.runId, latestIds))
    : [];
  const unresolved = latestFindings.filter((x) => !["APPROVED", "RESOLVED"].includes(x.f.reviewState) && !x.f.preExisting);
  const openBlockers = unresolved.filter((x) => BLOCKING_SEVERITIES.includes(x.f.severity)).length;
  const pendingApprovals = unresolved.filter((x) => findingNeedsReview(x.f)).length;

  // Baseline runs completed but never approved into a version.
  const baselineRuns = await ctx.db
    .select({ id: s.testRuns.id })
    .from(s.testRuns)
    .where(and(inArray(s.testRuns.projectId, ids), eq(s.testRuns.kind, "BASELINE"), eq(s.testRuns.status, "COMPLETED"), sql`NOT EXISTS (SELECT 1 FROM baseline_versions b WHERE b.source_run_id = ${s.testRuns.id})`, since ? gte(s.testRuns.createdAt, since) : isNotNull(s.testRuns.id)));

  const top = [...unresolved]
    .filter((x) => findingNeedsReview(x.f))
    .sort(
      (a, b) =>
        SEVERITY_ORDER[b.f.severity as SeverityT] - SEVERITY_ORDER[a.f.severity as SeverityT] ||
        (TYPE_PRIORITY[b.f.type] ?? 0) - (TYPE_PRIORITY[a.f.type] ?? 0) ||
        a.routeKey.localeCompare(b.routeKey) ||
        a.device.localeCompare(b.device) ||
        a.f.id.localeCompare(b.f.id),
    )[0];
  const recommendation = top
    ? (() => {
        const p = memberProjects.find((m) => m.id === top.f.projectId)!;
        const where = `${p.name} ${top.routeKey} (${top.device})`;
        return { text: recommendationText(top.f, where), findingId: top.f.id, comparisonId: top.comparisonId, severity: top.f.severity };
      })()
    : null;

  const readinessByProject = [] as { projectId: string; readiness: string; runId: string; runNumber: number }[];
  for (const r of latestCmp) {
    const [jobs, cmps] = await Promise.all([
      ctx.db.select({ status: s.captureJobs.status }).from(s.captureJobs).where(eq(s.captureJobs.runId, r.id)),
      ctx.db.select({ diffState: s.comparisons.diffState }).from(s.comparisons).where(eq(s.comparisons.runId, r.id)),
    ]);
    const res = computeReadiness({ kind: "COMPARISON", status: r.status, captures: jobs, comparisons: cmps, findings: latestFindings.filter((x) => x.f.runId === r.id).map((x) => x.f) });
    readinessByProject.push({ projectId: r.projectId, readiness: res.readiness, runId: r.id, runNumber: r.number });
  }

  const cc = Object.fromEntries(captureCounts.map((c) => [c.status, c.n]));
  return {
    projects: memberProjects,
    counts: { projects: ids.length, runs: runCount?.n ?? 0, captured: cc.SUCCEEDED ?? 0, failed: cc.FAILED ?? 0, openBlockers, pendingApprovals, baselinesAwaitingApproval: baselineRuns.length },
    recentRuns,
    recommendation,
    readinessByProject,
    hasDemo: memberProjects.some((p) => p.isDemo),
  };
}
