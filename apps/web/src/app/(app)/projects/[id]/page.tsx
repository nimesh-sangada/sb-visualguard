import Link from "next/link";
import { Camera, CheckCircle2, CircleDashed, GitCompareArrows, Globe, Rocket, ShieldCheck } from "lucide-react";
import { projectCan } from "@sbvg/contracts";
import { ButtonLink, Callout, Card, CardHeader, cx, DemoBadge, EmptyState, fmtDate, PageHeader, Table, td, th } from "@/components/ui";
import { ReadinessChip, RunStatusChip } from "@/components/status";
import { ProjectTabs } from "@/components/ProjectTabs";
import { getCtx } from "@/server/ctx";
import { pageGuard, requireActor } from "@/server/page-auth";
import { getProjectDetail } from "@/server/services/projects";
import { getRunDetail, listRuns } from "@/server/services/runs";
import { listBaselineVersions } from "@/server/services/baselines";

export const metadata = { title: "Project" };

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireActor();
  const ctx = getCtx();
  const d = await pageGuard(getProjectDetail(ctx, actor, id));
  const [runs, baselines] = await Promise.all([listRuns(ctx, actor, id, 30), listBaselineVersions(ctx, actor, id)]);
  const latestCmp = runs.find((r) => r.kind === "COMPARISON");
  const latestBaselineRun = runs.find((r) => r.kind === "BASELINE");
  const latestDetail = latestCmp ? await getRunDetail(ctx, actor, latestCmp.id) : null;
  const active = baselines.versions.find((v) => v.v.id === d.project.activeBaselineVersionId);
  const pendingBaseline = latestBaselineRun && latestBaselineRun.status === "COMPLETED" && !baselines.versions.some((v) => v.v.sourceRunId === latestBaselineRun.id) ? latestBaselineRun : null;
  const canRun = projectCan(d.role, "run.create");
  const enabledPages = d.pages.filter((p) => p.enabled).length;
  const enabledDevices = d.devices.filter((x) => x.enabled).length;

  const steps = [
    { n: "01", label: "Baseline", icon: Camera, done: !!active, text: active ? `v${active.v.version} approved ${fmtDate(active.v.createdAt)}` : pendingBaseline ? `Run #${pendingBaseline.number} awaiting approval` : "Capture the approved site" },
    { n: "02", label: "Compare", icon: GitCompareArrows, done: !!latestCmp, text: latestCmp ? `Run #${latestCmp.number}${latestCmp.releaseLabel ? ` · ${latestCmp.releaseLabel}` : ""}` : "Run after the update" },
    { n: "03", label: "Review", icon: ShieldCheck, done: latestDetail ? ["READY"].includes(latestDetail.readiness.readiness) : false, text: latestDetail ? latestDetail.readiness.reasons[0] ?? "" : "Approve or request fixes" },
    { n: "04", label: "Approve", icon: Rocket, done: latestDetail ? latestDetail.derivedVersions.length > 0 : false, text: latestDetail?.derivedVersions.length ? `Promoted to v${latestDetail.derivedVersions[0]!.version}` : "Promote intentional changes" },
  ];

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Projects", href: "/projects" }, { label: d.project.name }]}
        title={<span className="flex items-center gap-2">{d.project.name} {d.project.isDemo ? <DemoBadge /> : null}</span>}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{d.project.clientName}</span>
            {d.environments.map((e) => (
              <span key={e.id} className="inline-flex items-center gap-1"><Globe className="h-3.5 w-3.5" aria-hidden />{e.name}: {e.baseUrl}</span>
            ))}
            <span>{enabledPages} pages · {enabledDevices} device profiles</span>
          </span>
        }
        actions={
          canRun ? (
            <>
              <ButtonLink href={`/projects/${id}/runs/new?kind=BASELINE`} data-testid="capture-baseline">
                <Camera className="h-4 w-4" /> Capture baseline
              </ButtonLink>
              <ButtonLink href={`/projects/${id}/runs/new?kind=COMPARISON`} variant="primary" aria-disabled={!active} data-testid="run-comparison">
                <GitCompareArrows className="h-4 w-4" /> Run comparison
              </ButtonLink>
            </>
          ) : null
        }
      />
      <ProjectTabs projectId={id} active="overview" />

      {pendingBaseline ? (
        <Callout tone="warn" className="mb-5" title="Baseline captures awaiting approval">
          Run #{pendingBaseline.number} finished. Review the captures and approve them as a baseline before comparing. <Link className="font-semibold underline" href={`/runs/${pendingBaseline.id}`}>Review captures</Link>
        </Callout>
      ) : null}
      {!active && !pendingBaseline ? (
        <Callout tone="info" className="mb-5" title="No approved baseline yet">
          Capture the current, approved version of the website first. Comparisons are only possible against an explicitly approved baseline.
        </Callout>
      ) : null}

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {steps.map((s) => (
          <Card key={s.n} className={cx("flex items-start gap-3 p-4", s.done && "border-emerald-200")}>
            <div className={cx("grid h-9 w-9 shrink-0 place-items-center rounded-lg", s.done ? "bg-emerald-50 text-emerald-700" : "bg-gray-100 text-muted")}>
              <s.icon className="h-4 w-4" aria-hidden />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-semibold">
                <span className="text-muted">{s.n}</span> {s.label} {s.done ? <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-label="done" /> : <CircleDashed className="h-4 w-4 text-gray-300" aria-hidden />}
              </div>
              <div className="mt-0.5 line-clamp-2 text-xs text-muted">{s.text}</div>
            </div>
          </Card>
        ))}
      </div>

      {latestDetail ? (
        <Card className="mb-6">
          <CardHeader
            title={<span className="flex flex-wrap items-center gap-2">Latest release check · Run #{latestDetail.run.number} <ReadinessChip readiness={latestDetail.readiness.readiness} /></span>}
            subtitle={latestDetail.readiness.reasons.join(" ")}
            actions={<ButtonLink href={`/runs/${latestDetail.run.id}`} size="sm" variant="dark">Open results</ButtonLink>}
          />
          <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-5">
            {[
              ["Captures", `${latestDetail.readiness.counts.succeeded}/${latestDetail.readiness.counts.captures}`],
              ["Unchanged", latestDetail.readiness.counts.unchanged],
              ["Changed", latestDetail.readiness.counts.changed],
              ["Blocking open", latestDetail.readiness.counts.blockingOpen],
              ["Awaiting review", latestDetail.readiness.counts.awaitingReview],
            ].map(([l, v]) => (
              <div key={l as string} className="bg-white px-5 py-3">
                <div className="text-xs text-muted">{l}</div>
                <div className="text-xl font-bold tabular-nums">{v}</div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Run history" subtitle="Every run is immutable; reruns link to their parent." />
        {runs.length === 0 ? (
          <EmptyState icon={<Camera className="h-5 w-5" />} title="No runs yet" action={canRun ? <ButtonLink href={`/projects/${id}/runs/new?kind=BASELINE`} variant="primary">Capture baseline</ButtonLink> : undefined}>
            Start by capturing a baseline of the approved website.
          </EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <th className={th}>Run</th>
                <th className={th}>Type</th>
                <th className={th}>Release</th>
                <th className={th}>Captures</th>
                <th className={th}>Status</th>
                <th className={th}>Created</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="hover:bg-gray-50">
                  <td className={td}><Link href={`/runs/${r.id}`} className="font-semibold hover:underline">#{r.number}</Link>{r.parentRunId ? <span className="ml-2 text-xs text-muted">rerun</span> : null}</td>
                  <td className={td}>{r.kind === "BASELINE" ? "Baseline capture" : "Comparison"}</td>
                  <td className={td}>{r.releaseLabel ?? <span className="text-muted">—</span>}</td>
                  <td className={`${td} tabular-nums`}>{r.totalJobs}</td>
                  <td className={td}><RunStatusChip status={r.status} /></td>
                  <td className={`${td} text-muted`}>{fmtDate(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
