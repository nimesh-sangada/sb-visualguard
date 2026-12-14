import { projectCan } from "@sbvg/contracts";
import { CompareWorkspace } from "@/components/client/CompareWorkspace";
import { getCtx } from "@/server/ctx";
import { pageGuard, requireActor } from "@/server/page-auth";
import { getComparisonDetail } from "@/server/services/artifacts";

export const metadata = { title: "Compare" };

export default async function ComparisonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireActor();
  const ctx = getCtx();
  const d = await pageGuard(getComparisonDetail(ctx, actor, id));
  const snap = d.run.configSnapshot as { pages: { id: string; routeKey: string }[]; devices: { id: string; name: string }[] };
  const c = d.comparison;
  const iso = (x: Date | null | undefined) => (x ? x.toISOString() : null);
  return (
    <CompareWorkspace
      comparisonId={c.id}
      runId={d.run.id}
      runNumber={d.run.number}
      releaseLabel={d.run.releaseLabel}
      project={{ id: d.project.id, name: d.project.name }}
      page={{ routeKey: d.page.routeKey, name: d.page.name }}
      device={{ name: d.device.name, width: d.device.width, height: d.device.height }}
      baselineVersion={d.baselineVersion?.version ?? null}
      baselineCapturedAt={iso(d.baselineCapturedAt)}
      currentCapturedAt={iso(d.job.finishedAt)}
      diffState={c.diffState}
      reason={c.reason}
      metrics={{
        changedPixels: c.changedPixels,
        comparablePixels: c.comparablePixels,
        maskedPixels: c.maskedPixels,
        changedPercent: c.changedPercent,
        dimensionChanged: c.dimensionChanged,
        baseline: [c.baselineWidth, c.baselineHeight],
        current: [c.currentWidth, c.currentHeight],
        algorithmVersion: c.algorithmVersion,
        config: (c.config as Record<string, unknown> | null) ?? null,
      }}
      urls={d.urls}
      regions={d.regions.map((r) => ({ idx: r.idx, x: r.x, y: r.y, width: r.width, height: r.height, changedPixels: r.changedPixels }))}
      maskRects={(c.maskRects as { x: number; y: number; width: number; height: number }[] | null) ?? []}
      warnings={(c.warnings as string[] | null) ?? []}
      findings={d.findings
        .sort((a, b) => ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"].indexOf(a.severity) - ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"].indexOf(b.severity) || Number(a.preExisting) - Number(b.preExisting))
        .map((f) => ({
          id: f.id, type: f.type, severity: f.severity, originalSeverity: f.originalSeverity, severityOverrideReason: f.severityOverrideReason, title: f.title, description: f.description,
          preExisting: f.preExisting, evidenceStrength: f.evidenceStrength, selector: f.selector, rect: (f.rect as never) ?? null, evidence: (f.evidence as Record<string, unknown>) ?? {},
          reviewState: f.reviewState, assigneeId: f.assigneeId, dueDate: f.dueDate,
        }))}
      members={d.members}
      perms={{ approve: projectCan(d.role, "finding.approve"), markReady: projectCan(d.role, "finding.markReady"), comment: projectCan(d.role, "finding.comment"), assign: projectCan(d.role, "finding.assign") }}
      me={actor.userId}
      history={{
        decisions: d.history.decisions.map((x) => ({ id: x.d.id, findingId: x.d.findingId, action: x.d.action, actorName: x.actorName, reason: x.d.reason, createdAt: x.d.createdAt.toISOString(), toState: x.d.toState })),
        comments: d.history.comments.map((x) => ({ id: x.c.id, findingId: x.c.findingId, authorName: x.authorName, body: x.c.body, createdAt: x.c.createdAt.toISOString() })),
      }}
      siblings={d.siblings
        .map((sb) => ({
          id: sb.id,
          label: `${snap.pages.find((p) => p.id === sb.pageId)?.routeKey ?? "?"} · ${snap.devices.find((x) => x.id === sb.deviceProfileId)?.name ?? "?"}`,
          current: sb.id === c.id,
          diffState: sb.diffState,
          order: snap.pages.findIndex((p) => p.id === sb.pageId) * 100 + snap.devices.findIndex((x) => x.id === sb.deviceProfileId),
        }))
        .sort((a, b) => a.order - b.order)}
      capture={{ httpStatus: d.job.httpStatus, consoleErrors: d.job.consoleErrors ?? [], blockedRequests: d.job.blockedRequests ?? [], stable: d.job.stable, errorMessage: d.job.errorMessage }}
    />
  );
}
