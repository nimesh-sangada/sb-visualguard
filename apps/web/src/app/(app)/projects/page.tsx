import Link from "next/link";
import { FolderKanban, Globe, Plus } from "lucide-react";
import { ButtonLink, Card, DemoBadge, EmptyState, fmtDate, inputClass, PageHeader } from "@/components/ui";
import { RunStatusChip } from "@/components/status";
import { ActionButton } from "@/components/client/ActionButton";
import { getCtx } from "@/server/ctx";
import { requireActor } from "@/server/page-auth";
import { listProjects } from "@/server/services/projects";

export const metadata = { title: "Projects" };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const all = await listProjects(getCtx(), actor);
  const q = (sp.q ?? "").trim().toLowerCase();
  const status = sp.status === "ARCHIVED" ? "ARCHIVED" : "ACTIVE";
  const projects = all.filter((p) => p.status === status && (!q || `${p.name} ${p.clientName} ${p.environments.map((e) => e.baseUrl).join(" ")}`.toLowerCase().includes(q)));
  const canCreate = actor.orgRole === "SUPER_ADMIN" || actor.canCreateProjects;

  return (
    <>
      <PageHeader
        title="Projects"
        subtitle="Each project holds authorized domains, pages, device profiles, rules and baselines."
        actions={canCreate ? <ButtonLink href="/projects/new" variant="primary"><Plus className="h-4 w-4" /> New project</ButtonLink> : null}
      />
      <form className="mb-5 flex flex-wrap gap-2" role="search">
        <input name="q" defaultValue={sp.q} placeholder="Search by name, client or domain" className={`${inputClass} max-w-sm`} aria-label="Search projects" />
        <select name="status" defaultValue={status} className={`${inputClass} w-auto`} aria-label="Status">
          <option value="ACTIVE">Active</option>
          <option value="ARCHIVED">Archived</option>
        </select>
        <button className="rounded-lg border border-line bg-white px-4 text-sm font-semibold hover:bg-gray-50">Filter</button>
      </form>

      {projects.length === 0 ? (
        <Card>
          <EmptyState icon={<FolderKanban className="h-5 w-5" />} title={q ? "No projects match your search" : "No projects yet"} action={canCreate && !q ? <ButtonLink href="/projects/new" variant="primary">Create your first project</ButtonLink> : undefined}>
            {q ? "Try a different search term." : "Create a project with an authorized website URL and the pages you want to protect."}
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => {
            const prod = p.environments[0];
            return (
              <Card key={p.id} className="flex flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium uppercase tracking-wide text-muted">{p.clientName}</div>
                    {p.role ? (
                      <Link href={`/projects/${p.id}`} className="mt-0.5 block truncate text-lg font-semibold hover:underline">
                        {p.name}
                      </Link>
                    ) : (
                      <div className="mt-0.5 truncate text-lg font-semibold">{p.name}</div>
                    )}
                  </div>
                  {p.isDemo ? <DemoBadge /> : null}
                </div>
                {prod ? (
                  <div className="mt-2 flex items-center gap-1.5 truncate text-sm text-muted">
                    <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="truncate">{prod.baseUrl}</span>
                  </div>
                ) : null}
                <dl className="mt-4 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <dt className="text-muted">Pages</dt>
                    <dd className="font-semibold">{p.pageCount}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Baseline</dt>
                    <dd className="font-semibold">{p.activeBaselineVersionId ? "Approved" : "None"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Owner</dt>
                    <dd className="truncate font-semibold">{p.ownerName ?? "—"}</dd>
                  </div>
                </dl>
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3 text-xs text-muted">
                  {p.lastRun ? (
                    <span className="flex items-center gap-2">
                      Last run #{p.lastRun.number} <RunStatusChip status={p.lastRun.status} />
                    </span>
                  ) : (
                    <span>No runs yet</span>
                  )}
                  <span>{p.lastRun ? fmtDate(p.lastRun.createdAt).replace(" UTC", "") : ""}</span>
                </div>
                {!p.role && actor.orgRole === "SUPER_ADMIN" ? (
                  <div className="mt-3">
                    <ActionButton
                      endpoint={`/api/projects/${p.id}/support-access`}
                      size="sm"
                      reason={{ title: "Request support access", label: "Reason (recorded in the audit log)", placeholder: "e.g. Client escalation #123", cta: "Join as Project Admin" }}
                      success="Support access granted and audited"
                    >
                      Support access
                    </ActionButton>
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
