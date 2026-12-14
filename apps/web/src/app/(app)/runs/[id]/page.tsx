import Link from "next/link";
import { AlertTriangle, Download, FileText, RotateCcw, XCircle } from "lucide-react";
import { canPromoteComparison, projectCan } from "@sbvg/contracts";
import { ButtonLink, Callout, Card, CardHeader, cx, DemoBadge, fmtDate, fmtPct, PageHeader, Stat } from "@/components/ui";
import { CaptureChip, DiffChip, ReadinessChip, RunStatusChip, SeverityChip } from "@/components/status";
import { ActionButton } from "@/components/client/ActionButton";
import { RunLive } from "@/components/client/RunLive";
import { SelectionPanel, type SelectableItem } from "@/components/client/SelectionPanels";
import { ShareButton } from "@/components/client/ShareButton";
import { signAccess } from "@sbvg/storage";
import { getCtx } from "@/server/ctx";
import { pageGuard, requireActor } from "@/server/page-auth";
import { signedArtifactUrl } from "@/server/services/artifacts";
import { getRunDetail, runProgress } from "@/server/services/runs";

export const metadata = { title: "Run results" };

const FILTERS = [
  { key: "all", label: "All" },
  { key: "changes", label: "Changes" },
  { key: "failed", label: "Failed / non-pass" },
  { key: "approved", label: "Approved" },
];

export default async function RunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ device?: string; filter?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const actor = await requireActor();
  const ctx = getCtx();
  const d = await pageGuard(getRunDetail(ctx, actor, id));
  const progress = await runProgress(ctx, actor, id);
  const isBaseline = d.run.kind === "BASELINE";
  const deviceKey = d.snapshot.devices.find((x) => x.key === sp.device)?.key ?? "all";
  const filter = FILTERS.find((f) => f.key === sp.filter)?.key ?? "all";
  const devices = deviceKey === "all" ? d.snapshot.devices : d.snapshot.devices.filter((x) => x.key === deviceKey);
  const active = d.run.status === "QUEUED" || d.run.status === "RUNNING";
  const hasFailed = d.cells.some((c) => c.job.status === "FAILED" || c.job.status === "CANCELED");
  const canRun = projectCan(d.role, "run.create");
  // "page" capture mode (Netlify): this page drives the capture function with a short-lived signed token.
  const drive =
    active && ctx.env.CAPTURE_MODE === "page"
      ? (() => {
          const exp = Math.floor(Date.now() / 1000) + 6 * 3600;
          return { url: ctx.env.CAPTURE_STEP_URL, runId: id, exp, sig: signAccess(ctx.env.APP_SECRET, id, exp, "drive") };
        })()
      : undefined;

  const passesFilter = (c: (typeof d.cells)[number]) => {
    if (filter === "all") return true;
    if (filter === "failed") return c.job.status === "FAILED" || c.job.status === "CANCELED" || (!!c.comparison && ["INCOMPATIBLE", "NO_BASELINE", "CAPTURE_FAILED", "UNSTABLE", "ALL_MASKED"].includes(c.comparison.diffState)) || c.job.stable === false;
    if (filter === "changes") return !!c.comparison && ["CHANGED", "NEEDS_REVIEW"].includes(c.comparison.diffState);
    if (filter === "approved") return c.findings.length > 0 && c.findings.every((f) => ["APPROVED", "RESOLVED"].includes(f.reviewState) || f.preExisting || f.severity === "INFO");
    return true;
  };
  const qs = (o: Record<string, string>) => `?${new URLSearchParams({ device: deviceKey, filter, ...o }).toString()}`;

  // Selection panels
  const baselineItems: SelectableItem[] = isBaseline
    ? d.cells.map((c) => {
        const p = d.snapshot.pages.find((x) => x.id === c.job.pageId)!;
        const dv = d.snapshot.devices.find((x) => x.id === c.job.deviceProfileId)!;
        const ok = c.job.status === "SUCCEEDED" && c.job.stable !== false;
        return { id: c.job.id, label: `${p.routeKey} · ${dv.name}`, sub: `${dv.width}×${dv.height}`, eligible: ok, reason: ok ? undefined : c.job.status === "SUCCEEDED" ? "Unstable capture" : `Capture ${c.job.status.toLowerCase()}` };
      })
    : [];
  const promoteItems: SelectableItem[] = !isBaseline
    ? d.cells
        .filter((c) => c.comparison && ["CHANGED", "NEEDS_REVIEW"].includes(c.comparison.diffState))
        .map((c) => {
          const p = d.snapshot.pages.find((x) => x.id === c.job.pageId)!;
          const dv = d.snapshot.devices.find((x) => x.id === c.job.deviceProfileId)!;
          const v = canPromoteComparison({ diffState: c.comparison!.diffState, captureStatus: c.job.status, findings: c.findings });
          return { id: c.comparison!.id, label: `${p.routeKey} · ${dv.name}`, sub: `${fmtPct(c.comparison!.changedPercent, 3)} changed`, eligible: v.ok && c.job.stable !== false, reason: v.reason };
        })
    : [];
  const alreadyApproved = d.derivedVersions.length > 0;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Projects", href: "/projects" }, { label: d.project.name, href: `/projects/${d.project.id}` }, { label: `Run #${d.run.number}` }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {isBaseline ? "Baseline capture" : "Release verification"} · Run #{d.run.number}
            {d.project.isDemo ? <DemoBadge /> : null}
          </span>
        }
        subtitle={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <RunStatusChip status={d.run.status} />
            <ReadinessChip readiness={d.readiness.readiness} />
            {d.run.releaseLabel ? <span className="font-medium text-ink">{d.run.releaseLabel}</span> : null}
            <span>{d.environment?.name}</span>
            {!isBaseline ? <span>vs baseline v{d.baselineVersion?.version}</span> : null}
            <span>by {d.createdByName ?? "—"} · {fmtDate(d.run.createdAt)}</span>
            {d.parent ? <Link className="underline" href={`/runs/${d.parent.id}`}>rerun of #{d.parent.number}</Link> : null}
            {d.children.map((c) => <Link key={c.id} className="underline" href={`/runs/${c.id}`}>rerun #{c.number}</Link>)}
          </span>
        }
        actions={
          <>
            {active && projectCan(d.role, "run.cancel") ? (
              <ActionButton endpoint={`/api/runs/${id}/cancel`} variant="danger" confirm={{ title: "Cancel this run?", text: "Queued captures stop immediately; running captures stop at the next safe checkpoint. Completed evidence is kept.", cta: "Cancel run" }} success="Run cancellation requested">
                <XCircle className="h-4 w-4" /> Cancel
              </ActionButton>
            ) : null}
            {!active && canRun && hasFailed ? (
              <ActionButton endpoint={`/api/runs/${id}/retry`} body={{ scope: "failed" }} redirectTo={{ prefix: "/runs/", path: "run.id" }} testId="rerun-failed">
                <RotateCcw className="h-4 w-4" /> Rerun failed
              </ActionButton>
            ) : null}
            {!active && canRun ? (
              <ActionButton endpoint={`/api/runs/${id}/retry`} body={{ scope: "all" }} redirectTo={{ prefix: "/runs/", path: "run.id" }} testId="rerun-all" confirm={{ title: "Rerun all captures?", text: `A new immutable run is created${isBaseline ? "" : ` against the same baseline (v${d.baselineVersion?.version})`}. This run and its decisions are preserved.`, cta: "Start rerun" }}>
                <RotateCcw className="h-4 w-4" /> Rerun all
              </ActionButton>
            ) : null}
            {!active ? (
              <>
                <ButtonLink href={`/runs/${id}/report`}><FileText className="h-4 w-4" /> Report</ButtonLink>
                <a className="inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-white px-4 text-sm font-semibold hover:bg-gray-50" href={`/api/runs/${id}/report?format=csv`}><Download className="h-4 w-4" /> CSV</a>
                <ShareButton runId={id} />
              </>
            ) : null}
          </>
        }
      />

      <div className="space-y-6">
        <RunLive runId={id} initial={progress} drive={drive} />

        {d.readiness.readiness === "BLOCKED" || d.readiness.readiness === "INCOMPLETE" ? (
          <Callout tone="danger" title={d.readiness.readiness === "BLOCKED" ? "Release blocked" : "Release cannot be verified"}>
            {d.readiness.reasons.join(" ")}
          </Callout>
        ) : d.readiness.readiness === "READY" ? (
          <Callout tone="ok" title="Ready to release">All required captures succeeded and every finding has a review decision. Promote approved changes to update the baseline.</Callout>
        ) : null}

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="Captures" value={`${d.readiness.counts.succeeded}/${d.readiness.counts.captures}`} hint={d.readiness.counts.failed ? `${d.readiness.counts.failed} failed` : "none failed"} tone={d.readiness.counts.failed ? "danger" : undefined} />
          {isBaseline ? (
            <>
              <Stat label="Unstable" value={d.cells.filter((c) => c.job.stable === false).length} />
              <Stat label="Pages × devices" value={`${d.snapshot.pages.length} × ${d.snapshot.devices.length}`} />
              <Stat label="Baseline" value={alreadyApproved ? `v${d.derivedVersions[0]!.version}` : "Not approved"} tone={alreadyApproved ? "ok" : "warn"} />
            </>
          ) : (
            <>
              <Stat label="Unchanged" value={d.readiness.counts.unchanged} />
              <Stat label="Changes" value={d.readiness.counts.changed} tone={d.readiness.counts.changed ? "warn" : undefined} />
              <Stat label="Release status" value={<ReadinessChip readiness={d.readiness.readiness} large />} hint={`${d.readiness.counts.blockingOpen} blocking · ${d.readiness.counts.awaitingReview} awaiting review`} />
            </>
          )}
        </div>

        <Card>
          <CardHeader
            title={isBaseline ? "Candidate captures" : "Comparison results"}
            subtitle={isBaseline ? "Review each capture. Only successful, stable captures can be approved as a baseline." : "Each page/device result. Open a result to inspect baseline, current and diff."}
            actions={
              <div className="flex flex-wrap gap-2">
                <div className="flex rounded-lg border border-line bg-white p-0.5 text-sm" role="group" aria-label="Device filter">
                  {[{ key: "all", name: "All devices" }, ...d.snapshot.devices].map((x) => (
                    <Link key={x.key} href={qs({ device: x.key })} aria-current={deviceKey === x.key ? "true" : undefined} className={cx("rounded-md px-2.5 py-1 font-medium", deviceKey === x.key ? "bg-navy text-white" : "text-ink-2 hover:bg-gray-100")}>
                      {x.name}
                    </Link>
                  ))}
                </div>
                {!isBaseline ? (
                  <div className="flex rounded-lg border border-line bg-white p-0.5 text-sm" role="group" aria-label="Status filter">
                    {FILTERS.map((f) => (
                      <Link key={f.key} href={qs({ filter: f.key })} aria-current={filter === f.key ? "true" : undefined} className={cx("rounded-md px-2.5 py-1 font-medium", filter === f.key ? "bg-navy text-white" : "text-ink-2 hover:bg-gray-100")}>
                        {f.label}
                      </Link>
                    ))}
                  </div>
                ) : null}
              </div>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-sm" data-testid="result-matrix">
              <thead>
                <tr>
                  <th className="border-b border-line px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-muted">Page</th>
                  {devices.map((dv) => (
                    <th key={dv.id} className="border-b border-line px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-muted">
                      {dv.name} <span className="font-normal normal-case">{dv.width}×{dv.height}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {d.snapshot.pages.map((p) => (
                  <tr key={p.id}>
                    <td className="border-b border-line px-4 py-3 align-top">
                      <div className="font-semibold">{p.name}</div>
                      <div className="font-mono text-xs text-muted">{p.routeKey}</div>
                    </td>
                    {devices.map((dv) => {
                      const c = d.cells.find((x) => x.job.pageId === p.id && x.job.deviceProfileId === dv.id);
                      if (!c) return <td key={dv.id} className="border-b border-line px-4 py-3 text-muted">—</td>;
                      const show = passesFilter(c);
                      const thumb = signedArtifactUrl(ctx, c.job.thumbnailArtifactId);
                      const top = [...c.findings].filter((f) => !f.preExisting).sort((a, b) => ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"].indexOf(a.severity) - ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"].indexOf(b.severity))[0];
                      const href = c.comparison ? `/comparisons/${c.comparison.id}` : null;
                      const inner = (
                        <div className={cx("flex gap-3", !show && "opacity-30")}>
                          <div className="checker h-16 w-14 shrink-0 overflow-hidden rounded border border-line">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {thumb ? <img src={thumb} alt={`Capture of ${p.routeKey} on ${dv.name}`} className="h-full w-full object-cover object-top" loading="lazy" /> : null}
                          </div>
                          <div className="min-w-0 space-y-1">
                            {c.comparison ? <DiffChip state={c.comparison.diffState} /> : <CaptureChip status={c.job.status} />}
                            {c.comparison?.changedPercent !== undefined && c.comparison?.changedPercent !== null ? <div className="text-xs tabular-nums text-muted">{fmtPct(c.comparison.changedPercent, 3)}</div> : null}
                            {c.job.status === "FAILED" ? <div className="text-xs text-red-700">{c.job.errorCode}{c.job.httpStatus ? ` · HTTP ${c.job.httpStatus}` : ""}</div> : null}
                            {c.job.stable === false ? <div className="flex items-center gap-1 text-xs text-amber-700"><AlertTriangle className="h-3 w-3" /> Unstable</div> : null}
                            {top ? <SeverityChip severity={top.severity} /> : null}
                          </div>
                        </div>
                      );
                      return (
                        <td key={dv.id} className="border-b border-line px-4 py-3 align-top" data-testid={`cell-${p.routeKey}-${dv.key}`}>
                          {href ? (
                            <Link href={href} className="-m-2 block rounded-lg p-2 hover:bg-gray-50" aria-label={`Open comparison for ${p.routeKey} on ${dv.name}`}>
                              {inner}
                            </Link>
                          ) : (
                            <div title={c.job.errorMessage ?? undefined}>{inner}</div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {!active && isBaseline ? (
          alreadyApproved ? (
            <Callout tone="ok" title={`Approved as baseline v${d.derivedVersions.map((v) => v.version).join(", v")}`}>
              These captures are now the reference for comparisons. <Link className="font-semibold underline" href={`/projects/${d.project.id}/baselines`}>View baseline history</Link>
            </Callout>
          ) : (
            <SelectionPanel
              testId="approve-baseline"
              title="Approve baseline"
              subtitle="Approved captures become an immutable baseline version. Items not recaptured carry over from the current active version."
              endpoint={`/api/projects/${d.project.id}/baselines/approve`}
              runId={id}
              idField="captureJobIds"
              items={baselineItems}
              expectedActiveVersionId={d.project.activeBaselineVersionId}
              cta="Approve baseline"
              defaultReason="Approved appearance before update"
              canAct={projectCan(d.role, "baseline.approve")}
              emptyText="No captures."
            />
          )
        ) : null}

        {!active && !isBaseline ? (
          <SelectionPanel
            testId="promote-baseline"
            title="Promote approved changes to baseline"
            subtitle="An approved intentional change is not promoted automatically. Select approved results to create a new baseline version."
            endpoint={`/api/projects/${d.project.id}/baselines/promote`}
            runId={id}
            idField="comparisonIds"
            items={promoteItems}
            expectedActiveVersionId={d.project.activeBaselineVersionId}
            cta="Promote to new baseline"
            defaultReason="Approved intentional changes"
            canAct={projectCan(d.role, "baseline.promote")}
            emptyText={alreadyApproved ? `Promoted to v${d.derivedVersions[0]!.version}.` : "No changed results in this run — nothing to promote."}
          />
        ) : null}

        <details className="rounded-xl border border-line bg-white px-5 py-3 text-sm">
          <summary className="cursor-pointer font-semibold">Run configuration snapshot</summary>
          <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
            <div><dt className="text-muted">Capture mode</dt><dd>{d.snapshot.settings.captureMode}</dd></div>
            <div><dt className="text-muted">Profile revision</dt><dd>r{d.snapshot.profileRevision} ({d.snapshot.configHash.slice(0, 10)})</dd></div>
            <div><dt className="text-muted">Pixel threshold (colour distance)</dt><dd>{d.snapshot.settings.pixelThreshold}</dd></div>
            <div><dt className="text-muted">Ignore / review thresholds</dt><dd>{d.snapshot.settings.ignoreBelowPercent}% / {d.snapshot.settings.reviewAbovePercent}% changed area</dd></div>
            <div><dt className="text-muted">Readiness selector</dt><dd className="font-mono text-xs">{d.snapshot.settings.readinessSelector ?? "—"}</dd></div>
            <div><dt className="text-muted">Authorized origins</dt><dd className="break-all font-mono text-xs">{d.snapshot.authorizedOrigins.join(", ")}</dd></div>
            <div className="sm:col-span-2 lg:col-span-3"><dt className="text-muted">Masks</dt><dd className="font-mono text-xs">{[...new Set(d.snapshot.pages.flatMap((p) => p.maskSelectors))].join(", ") || "None"}</dd></div>
            <div className="sm:col-span-2 lg:col-span-3"><dt className="text-muted">Required elements</dt><dd className="font-mono text-xs">{[...new Set(d.snapshot.pages.flatMap((p) => p.requiredSelectors))].join(", ") || "None"}</dd></div>
          </dl>
        </details>
      </div>
    </>
  );
}
