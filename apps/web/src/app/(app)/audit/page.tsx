import Link from "next/link";
import { ScrollText } from "lucide-react";
import { Card, EmptyState, fmtDate, PageHeader, Table, td, th } from "@/components/ui";
import { getCtx } from "@/server/ctx";
import { pageGuard, requireActor } from "@/server/page-auth";
import { listAudit } from "@/server/services/admin";

export const metadata = { title: "Audit history" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const projectId = sp.project && /^[0-9a-f-]{36}$/i.test(sp.project) ? sp.project : undefined;
  const rows = await pageGuard(listAudit(getCtx(), actor, { projectId, limit: 300 }));
  return (
    <>
      <PageHeader title="Audit history" subtitle={projectId ? <>Filtered to one project · <Link className="underline" href="/audit">show all</Link></> : "Every decision, configuration change, baseline change and support access, newest first."} />
      <Card>
        {rows.length === 0 ? (
          <EmptyState icon={<ScrollText className="h-5 w-5" />} title="No audit events" />
        ) : (
          <Table>
            <thead><tr><th className={th}>When</th><th className={th}>Actor</th><th className={th}>Action</th><th className={th}>Project</th><th className={th}>Details</th></tr></thead>
            <tbody>
              {rows.map(({ e, actorName, projectName }) => (
                <tr key={e.id}>
                  <td className={`${td} whitespace-nowrap text-muted`}>{fmtDate(e.createdAt)}</td>
                  <td className={td}>{actorName ?? "system"}</td>
                  <td className={`${td} font-mono text-xs`}>{e.action}</td>
                  <td className={td}>{e.projectId ? <Link className="hover:underline" href={`/projects/${e.projectId}`}>{projectName}</Link> : "—"}</td>
                  <td className={`${td} max-w-md truncate text-xs text-muted`} title={JSON.stringify(e.metadata)}>{Object.entries(e.metadata as Record<string, unknown>).slice(0, 4).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
