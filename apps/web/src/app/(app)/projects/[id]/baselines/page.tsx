import Link from "next/link";
import { History } from "lucide-react";
import { projectCan } from "@sbvg/contracts";
import { Card, CardHeader, EmptyState, fmtDate, PageHeader } from "@/components/ui";
import { Chip } from "@/components/status";
import { ProjectTabs } from "@/components/ProjectTabs";
import { ActionButton } from "@/components/client/ActionButton";
import { getCtx } from "@/server/ctx";
import { pageGuard, requireActor } from "@/server/page-auth";
import { signedArtifactUrl } from "@/server/services/artifacts";
import { listBaselineVersions } from "@/server/services/baselines";
import { projectRole } from "@/server/services/access";

export const metadata = { title: "Baselines" };

export default async function BaselinesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireActor();
  const ctx = getCtx();
  const r = await pageGuard(listBaselineVersions(ctx, actor, id));
  const role = await projectRole(ctx.db, actor, id);
  const canPromote = projectCan(role, "baseline.promote");
  const activeId = r.project.activeBaselineVersionId;
  return (
    <>
      <PageHeader crumbs={[{ label: "Projects", href: "/projects" }, { label: r.project.name, href: `/projects/${id}` }, { label: "Baselines" }]} title="Baseline history" subtitle="Versions are immutable. Activating an older version only moves the comparison reference — it never changes or rolls back the website." />
      <ProjectTabs projectId={id} active="baselines" />
      {r.versions.length === 0 ? (
        <Card><EmptyState icon={<History className="h-5 w-5" />} title="No baseline versions yet">Capture a baseline run and approve it to create version 1.</EmptyState></Card>
      ) : (
        <div className="space-y-4">
          {r.versions.map(({ v, createdByName, runNumber, runKind, items }) => {
            const isActive = v.id === activeId;
            return (
              <Card key={v.id} className={isActive ? "border-emerald-300" : undefined}>
                <CardHeader
                  title={<span className="flex items-center gap-2">Version {v.version} {isActive ? <Chip tone="green">Active</Chip> : null}</span>}
                  subtitle={<>Created {fmtDate(v.createdAt)} by {createdByName ?? "—"} from {runKind === "BASELINE" ? "baseline run" : "promotion of run"} {v.sourceRunId ? <Link className="underline" href={`/runs/${v.sourceRunId}`}>#{runNumber}</Link> : null} · “{v.reason}”</>}
                  actions={
                    !isActive && canPromote ? (
                      <ActionButton endpoint={`/api/projects/${id}/baselines/activate`} body={{ versionId: v.id, expectedActiveVersionId: activeId }} reason={{ title: `Activate version ${v.version}?`, label: "Reason (audited)", cta: "Activate" }} success={`Version ${v.version} is now active`}>
                        Make active
                      </ActionButton>
                    ) : null
                  }
                />
                <ul className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
                  {items
                    .sort((a, b) => a.routeKey.localeCompare(b.routeKey) || a.device.localeCompare(b.device))
                    .map((it) => (
                      <li key={it.i.id} className="overflow-hidden rounded-lg border border-line">
                        <div className="checker h-28">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={signedArtifactUrl(ctx, it.i.artifactId)!} alt={`${it.routeKey} ${it.device}`} className="h-full w-full object-cover object-top" loading="lazy" />
                        </div>
                        <div className="px-2 py-1.5 text-xs">
                          <div className="truncate font-mono">{it.routeKey}</div>
                          <div className="flex justify-between text-muted"><span>{it.device}</span>{it.sourceRunId !== v.sourceRunId ? <span title="Carried over from an earlier version">carried</span> : null}</div>
                        </div>
                      </li>
                    ))}
                </ul>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
