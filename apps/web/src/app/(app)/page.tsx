import Link from "next/link";
import { ArrowRight, FolderKanban, Lightbulb, Sparkles } from "lucide-react";
import { ButtonLink, Callout, Card, CardHeader, cx, DemoBadge, EmptyState, fmtDate, PageHeader, Stat, Table, td, th } from "@/components/ui";
import { ReadinessChip, RunStatusChip, SeverityChip } from "@/components/status";
import { getCtx } from "@/server/ctx";
import { requireActor } from "@/server/page-auth";
import { getOverview, type RangeKey } from "@/server/services/dashboard";

export const metadata = { title: "Overview" };
const RANGES: { key: RangeKey; label: string }[] = [
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "90d", label: "90 days" },
  { key: "all", label: "All time" },
];

export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const range = (RANGES.find((r) => r.key === sp.range)?.key ?? "30d") as RangeKey;
  const o = await getOverview(getCtx(), actor, range);

  return (
    <>
      <PageHeader
        title={`Welcome back, ${actor.name.split(" ")[0]}`}
        subtitle="Release readiness across the projects you belong to."
        actions={
          <div className="flex rounded-lg border border-line bg-white p-0.5" role="group" aria-label="Date range">
            {RANGES.map((r) => (
              <Link key={r.key} href={`/?range=${r.key}`} aria-current={r.key === range ? "true" : undefined} className={cx("rounded-md px-3 py-1.5 text-sm font-medium", r.key === range ? "bg-navy text-white" : "text-ink-2 hover:bg-gray-100")}>
                {r.label}
              </Link>
            ))}
          </div>
        }
      />

      {o.hasDemo ? (
        <Callout tone="demo" className="mb-5" title="Demo data present">
          Projects marked <DemoBadge /> use the fictional Demo Realty fixture site. Their screenshots and results are real captures of that local site — not client data.
        </Callout>
      ) : null}

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Test runs" value={o.counts.runs} hint={`${RANGES.find((r) => r.key === range)!.label} · ${o.counts.projects} project(s)`} />
        <Stat label="Captures" value={o.counts.captured} hint={o.counts.failed ? `${o.counts.failed} failed` : "0 failed"} tone={o.counts.failed ? "warn" : undefined} />
        <Stat label="Open blockers" value={o.counts.openBlockers} hint="Critical/high in latest runs" tone={o.counts.openBlockers ? "danger" : "ok"} />
        <Stat label="Pending approvals" value={o.counts.pendingApprovals + o.counts.baselinesAwaitingApproval} hint={`${o.counts.pendingApprovals} finding(s) · ${o.counts.baselinesAwaitingApproval} baseline(s)`} tone={o.counts.pendingApprovals + o.counts.baselinesAwaitingApproval ? "warn" : undefined} />
      </div>

      <Card className="mb-6 overflow-hidden">
        <div className="flex flex-col gap-3 bg-gradient-to-r from-brand-50 to-white px-5 py-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2 text-sm font-semibold text-brand-700">
            <Lightbulb className="h-4 w-4" aria-hidden /> Next best action
          </div>
          {o.recommendation ? (
            <div className="flex flex-1 flex-wrap items-center gap-3">
              <SeverityChip severity={o.recommendation.severity} />
              <p className="flex-1 text-sm font-medium text-ink" data-testid="recommendation">{o.recommendation.text}</p>
              {o.recommendation.comparisonId ? (
                <ButtonLink href={`/comparisons/${o.recommendation.comparisonId}`} variant="primary" size="sm">
                  Open evidence <ArrowRight className="h-4 w-4" />
                </ButtonLink>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-muted" data-testid="recommendation">No unresolved findings in the latest comparison runs, so there is nothing to recommend yet.</p>
          )}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Card>
          <CardHeader title="Projects" subtitle="Readiness of each project's latest comparison run" actions={<ButtonLink href="/projects" size="sm">All projects</ButtonLink>} />
          {o.projects.length === 0 ? (
            <EmptyState icon={<FolderKanban className="h-5 w-5" />} title="No projects yet" action={actor.orgRole === "SUPER_ADMIN" || actor.canCreateProjects ? <ButtonLink href="/projects/new" variant="primary">Create project</ButtonLink> : undefined}>
              You are not a member of any project. Ask a Project Admin to add you, or create one.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {o.projects.map((p) => {
                const r = o.readinessByProject.find((x) => x.projectId === p.id);
                return (
                  <li key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <Link href={`/projects/${p.id}`} className="flex items-center gap-2 font-semibold hover:underline">
                        {p.name} {p.isDemo ? <DemoBadge /> : null}
                      </Link>
                      <div className="truncate text-xs text-muted">{p.clientName}</div>
                    </div>
                    {r ? (
                      <Link href={`/runs/${r.runId}`} className="flex items-center gap-2 text-xs text-muted hover:text-ink">
                        Run #{r.runNumber} <ReadinessChip readiness={r.readiness} />
                      </Link>
                    ) : (
                      <span className="text-xs text-muted">{p.activeBaselineVersionId ? "No comparison yet" : "No approved baseline"}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Recent runs" subtitle="Most recent first" />
          {o.recentRuns.length === 0 ? (
            <EmptyState icon={<Sparkles className="h-5 w-5" />} title="No runs in this period">
              Capture a baseline on a project to get started.
            </EmptyState>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th className={th}>Run</th>
                  <th className={th}>Project</th>
                  <th className={th}>Type</th>
                  <th className={th}>Status</th>
                  <th className={th}>Created</th>
                </tr>
              </thead>
              <tbody>
                {o.recentRuns.map(({ run, projectName }) => (
                  <tr key={run.id} className="hover:bg-gray-50">
                    <td className={td}>
                      <Link href={`/runs/${run.id}`} className="font-semibold hover:underline">
                        #{run.number}
                      </Link>
                      {run.releaseLabel ? <span className="ml-2 text-muted">{run.releaseLabel}</span> : null}
                    </td>
                    <td className={td}>{projectName}</td>
                    <td className={td}>{run.kind === "BASELINE" ? "Baseline capture" : "Comparison"}</td>
                    <td className={td}>
                      <RunStatusChip status={run.status} />
                    </td>
                    <td className={`${td} text-muted`}>{fmtDate(run.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
