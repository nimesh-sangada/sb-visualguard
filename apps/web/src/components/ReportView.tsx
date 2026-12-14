import type { RunReport } from "@/server/services/reports";
import { fmtDate, fmtPct } from "./ui";
import { DIFF_LABEL } from "./status";

/** Printable report built only from persisted run data. */
export function ReportView({ r, shared }: { r: RunReport; shared?: boolean }) {
  const readinessText: Record<string, string> = { READY: "Ready to release", BLOCKED: "Blocked", INCOMPLETE: "Incomplete", PENDING_REVIEW: "Pending review", IN_PROGRESS: "In progress", NOT_APPLICABLE: "Baseline capture (no comparison)" };
  return (
    <article className="mx-auto max-w-5xl bg-white p-8 text-[13px] leading-relaxed text-ink print:p-0">
      <header className="flex items-start justify-between gap-6 border-b-2 border-brand pb-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-widest text-brand">SB VisualGuard · Visual regression report</div>
          <h1 className="mt-1 text-2xl font-bold">{r.project.name} — Run #{r.run.number}</h1>
          <div className="text-muted">{r.project.clientName}{r.project.isDemo ? " · DEMO (fictional fixture site)" : ""}</div>
        </div>
        <div className="text-right text-xs text-muted">
          Generated {fmtDate(r.generatedAt)}
          {shared ? <div>Shared read-only view</div> : null}
        </div>
      </header>

      <section className="mt-5 grid grid-cols-2 gap-x-8 gap-y-1.5 sm:grid-cols-3">
        <div><span className="text-muted">Type:</span> {r.run.kind === "BASELINE" ? "Baseline capture" : "Comparison"}</div>
        <div><span className="text-muted">Release:</span> {r.run.releaseLabel ?? "—"}</div>
        <div><span className="text-muted">Commit/change:</span> {r.run.commitId ?? "—"}</div>
        <div><span className="text-muted">Environment:</span> {r.environment?.name} ({r.environment?.baseUrl})</div>
        <div><span className="text-muted">Baseline:</span> {r.baselineVersion ? `v${r.baselineVersion.version} (${fmtDate(r.baselineVersion.createdAt)})` : "—"}</div>
        <div><span className="text-muted">Profile:</span> r{r.profileRevision}, {r.settings.captureMode}</div>
        <div><span className="text-muted">Started:</span> {fmtDate(r.run.startedAt)}</div>
        <div><span className="text-muted">Finished:</span> {fmtDate(r.run.finishedAt)}</div>
        <div><span className="text-muted">Run status:</span> {r.run.status}</div>
      </section>

      <section className="print-break mt-5 rounded-lg border border-line p-4">
        <div className="text-base font-bold">Release readiness: {readinessText[r.readiness.readiness] ?? r.readiness.readiness}</div>
        <div className="text-muted">{r.readiness.reasons.join(" ")}</div>
        <div className="mt-2 flex flex-wrap gap-x-6 text-xs">
          <span>Captures {r.readiness.counts.succeeded}/{r.readiness.counts.captures}</span>
          <span>Failed {r.readiness.counts.failed}</span>
          <span>Unchanged {r.readiness.counts.unchanged}</span>
          <span>Changed {r.readiness.counts.changed}</span>
          <span>Blocking open {r.readiness.counts.blockingOpen}</span>
          <span>Awaiting review {r.readiness.counts.awaitingReview}</span>
        </div>
      </section>

      <section className="mt-5">
        <h2 className="mb-2 text-base font-bold">Thresholds & rules</h2>
        <ul className="list-disc space-y-0.5 pl-5 text-xs">
          <li>Pixel colour-distance threshold {r.settings.pixelThreshold} (pixelmatch; not a changed-area %). Anti-aliasing excluded.</li>
          <li>Changed area below {r.settings.ignoreBelowPercent}% ignored for non-critical areas; review required at {r.settings.reviewAbovePercent}%.</li>
          <li>Changed % = changed pixels ÷ comparable (unmasked) pixels. Height differences count as changed bands; images are never rescaled.</li>
          <li>Masks: {r.masks.length ? r.masks.map((m) => `${m.route}: ${m.selectors.join(", ")}`).join("; ") : "none"}</li>
          <li>Required elements: {[...new Set(r.required.flatMap((x) => x.selectors))].join(", ") || "none"}</li>
        </ul>
      </section>

      <section className="mt-5">
        <h2 className="mb-2 text-base font-bold">Results</h2>
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="py-1.5 pr-2">Page</th><th className="py-1.5 pr-2">Device</th><th className="py-1.5 pr-2">Capture</th><th className="py-1.5 pr-2">Result</th><th className="py-1.5 pr-2 text-right">Changed</th><th className="py-1.5 pr-2">Findings & decisions</th><th className="py-1.5">Captured</th>
            </tr>
          </thead>
          <tbody>
            {r.rows.map((row) => (
              <tr key={row.captureJobId} className="print-break border-b border-line align-top">
                <td className="py-1.5 pr-2 font-mono">{row.route}</td>
                <td className="py-1.5 pr-2">{row.device}</td>
                <td className="py-1.5 pr-2">{row.captureStatus}{row.errorCode ? ` (${row.errorCode}${row.httpStatus ? `, HTTP ${row.httpStatus}` : ""})` : ""}{row.stable === false ? " · unstable" : ""}</td>
                <td className="py-1.5 pr-2">{row.diffState ? DIFF_LABEL[row.diffState]?.[1] ?? row.diffState : r.run.kind === "BASELINE" ? "Candidate" : "—"}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{fmtPct(row.changedPercent, 3)}{row.changedPixels !== null ? <div className="text-muted">{row.changedPixels.toLocaleString()} / {row.comparablePixels?.toLocaleString()} px</div> : null}</td>
                <td className="py-1.5 pr-2">
                  {row.findings.length === 0 ? <span className="text-muted">—</span> : (
                    <ul className="space-y-1">
                      {row.findings.map((f) => (
                        <li key={f.id}>
                          <strong>{f.severity}</strong> {f.title}{f.preExisting ? " (pre-existing)" : ""} — <em>{f.reviewState.replace("_", " ").toLowerCase()}</em>
                          {f.decisions.length ? <div className="text-muted">{f.decisions.map((d) => `${d.action.toLowerCase()} by ${d.by} ${fmtDate(d.at)}${d.reason ? ` (“${d.reason}”)` : ""}`).join("; ")}</div> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                <td className="py-1.5 text-muted">{fmtDate(row.capturedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {r.rows.some((x) => x.images.diff) ? (
        <section className="mt-6">
          <h2 className="mb-2 text-base font-bold">Changed captures</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {r.rows.filter((x) => x.images.diff).map((x) => (
              <figure key={x.captureJobId} className="print-break overflow-hidden rounded border border-line">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={x.images.diff!} alt={`Diff for ${x.route} ${x.device}`} className="max-h-72 w-full object-cover object-top" />
                <figcaption className="px-2 py-1 text-[11px]">{x.route} · {x.device} · {fmtPct(x.changedPercent, 3)}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      ) : null}

      <section className="mt-6 border-t border-line pt-3 text-xs text-muted">
        <h2 className="mb-1 font-bold text-ink">Limitations</h2>
        <ul className="list-disc pl-5">{r.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
      </section>
    </article>
  );
}
