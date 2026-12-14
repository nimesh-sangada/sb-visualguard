import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import { computeReadiness, shareLinkSchema, type RunConfigSnapshot } from "@sbvg/contracts";
import { s, writeAudit } from "@sbvg/db";
import type { Actor, Ctx } from "../ctx";
import { notFound } from "../errors";
import { requireRun } from "./access";
import { signedArtifactUrl } from "./artifacts";

export const REPORT_LIMITATIONS = [
  "Captures use Chromium responsive viewports, not physical devices or other browsers.",
  "Visual testing does not replace functional QA, accessibility audits or real-device testing.",
  "Layout findings are heuristic and were reviewed by people; a pixel change is not automatically a defect.",
  "Masked regions are excluded from the changed-pixel percentage and were not compared.",
];

async function buildReportForRun(ctx: Ctx, runId: string, opts: { includeInternal: boolean }) {
  const run = await ctx.db.query.testRuns.findFirst({ where: eq(s.testRuns.id, runId) });
  if (!run) throw notFound("Run");
  const snap = run.configSnapshot as RunConfigSnapshot;
  const [project, jobs, cmps, fnds, env, bv] = await Promise.all([
    ctx.db.query.projects.findFirst({ where: eq(s.projects.id, run.projectId) }),
    ctx.db.select().from(s.captureJobs).where(eq(s.captureJobs.runId, runId)),
    ctx.db.select().from(s.comparisons).where(eq(s.comparisons.runId, runId)),
    ctx.db.select().from(s.findings).where(eq(s.findings.runId, runId)),
    ctx.db.query.environments.findFirst({ where: eq(s.environments.id, run.environmentId) }),
    run.baselineVersionId ? ctx.db.query.baselineVersions.findFirst({ where: eq(s.baselineVersions.id, run.baselineVersionId) }) : null,
  ]);
  const decisions = fnds.length
    ? await ctx.db
        .select({ d: s.reviewDecisions, actorName: s.users.name })
        .from(s.reviewDecisions)
        .innerJoin(s.users, eq(s.users.id, s.reviewDecisions.actorId))
        .where(inArray(s.reviewDecisions.findingId, fnds.map((f) => f.id)))
    : [];
  const readiness = computeReadiness({
    kind: run.kind,
    status: run.status,
    captures: jobs,
    comparisons: cmps,
    findings: fnds,
  });
  const rows = jobs
    .map((j) => {
      const page = snap.pages.find((p) => p.id === j.pageId);
      const device = snap.devices.find((d) => d.id === j.deviceProfileId);
      const cmp = cmps.find((c) => c.captureJobId === j.id);
      const f = fnds.filter((x) => x.captureJobId === j.id);
      return {
        captureJobId: j.id,
        route: page?.routeKey ?? "?",
        pageName: page?.name ?? "?",
        device: device ? `${device.name} ${device.width}×${device.height}` : "?",
        deviceSort: snap.devices.findIndex((d) => d.id === j.deviceProfileId),
        pageSort: snap.pages.findIndex((p) => p.id === j.pageId),
        captureStatus: j.status,
        errorCode: j.errorCode,
        httpStatus: j.httpStatus,
        stable: j.stable,
        capturedAt: j.finishedAt,
        diffState: cmp?.diffState ?? null,
        changedPercent: cmp?.changedPercent ?? null,
        changedPixels: cmp?.changedPixels ?? null,
        comparablePixels: cmp?.comparablePixels ?? null,
        maskedPixels: cmp?.maskedPixels ?? null,
        dimensions: cmp ? { baseline: [cmp.baselineWidth, cmp.baselineHeight], current: [cmp.currentWidth, cmp.currentHeight] } : null,
        comparisonId: cmp?.id ?? null,
        images: { current: signedArtifactUrl(ctx, cmp?.currentArtifactId ?? j.artifactId, 3600), diff: signedArtifactUrl(ctx, cmp?.diffArtifactId, 3600) },
        findings: f.map((x) => ({
          id: x.id,
          type: x.type,
          severity: x.severity,
          originalSeverity: x.originalSeverity,
          title: x.title,
          preExisting: x.preExisting,
          reviewState: x.reviewState,
          evidenceStrength: x.evidenceStrength,
          decisions: decisions.filter((d) => d.d.findingId === x.id).map((d) => ({ action: d.d.action, by: d.actorName, at: d.d.createdAt, reason: opts.includeInternal ? d.d.reason : null })),
        })),
      };
    })
    .sort((a, b) => a.pageSort - b.pageSort || a.deviceSort - b.deviceSort);
  return {
    generatedAt: new Date(),
    project: { id: project!.id, name: project!.name, clientName: project!.clientName, isDemo: project!.isDemo },
    run: { id: run.id, number: run.number, kind: run.kind, status: run.status, releaseLabel: run.releaseLabel, notes: opts.includeInternal ? run.notes : null, commitId: run.commitId, createdAt: run.createdAt, startedAt: run.startedAt, finishedAt: run.finishedAt },
    environment: env ? { name: env.name, kind: env.kind, baseUrl: env.baseUrl } : null,
    baselineVersion: bv ? { version: bv.version, createdAt: bv.createdAt } : null,
    settings: snap.settings,
    profileRevision: snap.profileRevision,
    masks: snap.pages.map((p) => ({ route: p.routeKey, selectors: p.maskSelectors })).filter((m) => m.selectors.length),
    required: snap.pages.map((p) => ({ route: p.routeKey, selectors: p.requiredSelectors })),
    readiness,
    rows,
    limitations: REPORT_LIMITATIONS,
  };
}

export type RunReport = Awaited<ReturnType<typeof buildReportForRun>>;

export async function getRunReport(ctx: Ctx, actor: Actor, runId: string) {
  await requireRun(ctx.db, actor, runId, "report.view");
  return buildReportForRun(ctx, runId, { includeInternal: true });
}

const csvCell = (v: unknown) => {
  const str = v === null || v === undefined ? "" : String(v);
  // Neutralise spreadsheet formula injection.
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function reportToCsv(r: RunReport): string {
  const head = ["run", "route", "device", "capture_status", "error_code", "http_status", "stable", "diff_state", "changed_percent", "changed_pixels", "comparable_pixels", "masked_pixels", "finding_type", "severity", "pre_existing", "review_state", "finding_title", "captured_at"];
  const lines = [head.join(",")];
  for (const row of r.rows) {
    const base = [r.run.number, row.route, row.device, row.captureStatus, row.errorCode, row.httpStatus, row.stable, row.diffState, row.changedPercent, row.changedPixels, row.comparablePixels, row.maskedPixels];
    if (!row.findings.length) lines.push([...base, "", "", "", "", "", row.capturedAt?.toISOString()].map(csvCell).join(","));
    for (const f of row.findings) lines.push([...base, f.type, f.severity, f.preExisting, f.reviewState, f.title, row.capturedAt?.toISOString()].map(csvCell).join(","));
  }
  return lines.join("\n") + "\n";
}

const th = (t: string) => createHash("sha256").update(t).digest("hex");

export async function createShareLink(ctx: Ctx, actor: Actor, runId: string, input: unknown) {
  const { expiresInHours } = shareLinkSchema.parse(input);
  const { run } = await requireRun(ctx.db, actor, runId, "report.view");
  const token = randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + expiresInHours * 3600_000);
  const [link] = await ctx.db.insert(s.shareLinks).values({ projectId: run.projectId, runId, tokenHash: th(token), expiresAt, createdBy: actor.userId }).returning();
  await writeAudit(ctx.db, { orgId: actor.orgId, projectId: run.projectId, actorId: actor.userId, action: "report.share", targetType: "share_link", targetId: link!.id, metadata: { runId, expiresAt } });
  return { url: `/share/${token}`, expiresAt };
}

/** Public, read-only report via unexpired share token (no internal notes or review reasons). */
export async function getSharedReport(ctx: Ctx, token: string) {
  if (!token || token.length > 100) return null;
  const link = await ctx.db.query.shareLinks.findFirst({ where: and(eq(s.shareLinks.tokenHash, th(token)), gt(s.shareLinks.expiresAt, new Date()), isNull(s.shareLinks.revokedAt)) });
  if (!link) return null;
  return { report: await buildReportForRun(ctx, link.runId, { includeInternal: false }), expiresAt: link.expiresAt };
}
