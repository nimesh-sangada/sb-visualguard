import Link from "next/link";
import { Inbox } from "lucide-react";
import { Card, cx, EmptyState, fmtDate, PageHeader, Table, td, th } from "@/components/ui";
import { FINDING_LABEL, ReviewChip, SeverityChip, Chip } from "@/components/status";
import { getCtx } from "@/server/ctx";
import { requireActor } from "@/server/page-auth";
import { reviewInbox } from "@/server/services/review";

export const metadata = { title: "Review inbox" };
const VIEWS = [
  ["mine", "Assigned to me"],
  ["review", "Ready for review"],
  ["all", "All open"],
] as const;
const SEV = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"];

export default async function ReviewsPage({ searchParams }: { searchParams: Promise<{ view?: string; superseded?: string }> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const view = VIEWS.find((v) => v[0] === sp.view)?.[0] ?? "all";
  const showSuperseded = sp.superseded === "1";
  const all = await reviewInbox(getCtx(), actor);
  const rows = all
    .filter((r) => showSuperseded || !r.superseded)
    .filter((r) => (view === "mine" ? r.assignedToMe : view === "review" ? r.f.reviewState === "IN_REVIEW" : true))
    .sort((a, b) => SEV.indexOf(a.f.severity) - SEV.indexOf(b.f.severity) || (a.f.dueDate ?? "9").localeCompare(b.f.dueDate ?? "9"));
  return (
    <>
      <PageHeader title="Review inbox" subtitle="Unresolved findings from the latest comparison run of each project you belong to." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border border-line bg-white p-0.5 text-sm">
          {VIEWS.map(([k, l]) => (
            <Link key={k} href={`?view=${k}${showSuperseded ? "&superseded=1" : ""}`} aria-current={view === k ? "true" : undefined} className={cx("rounded-md px-3 py-1.5 font-medium", view === k ? "bg-navy text-white" : "text-ink-2 hover:bg-gray-100")}>
              {l} <span className="ml-1 text-xs opacity-70">{all.filter((r) => (showSuperseded || !r.superseded) && (k === "mine" ? r.assignedToMe : k === "review" ? r.f.reviewState === "IN_REVIEW" : true)).length}</span>
            </Link>
          ))}
        </div>
        <Link href={`?view=${view}${showSuperseded ? "" : "&superseded=1"}`} className="text-sm text-muted underline">{showSuperseded ? "Hide" : "Show"} findings from superseded runs</Link>
      </div>
      <Card>
        {rows.length === 0 ? (
          <EmptyState icon={<Inbox className="h-5 w-5" />} title="Nothing waiting">No unresolved findings match this view.</EmptyState>
        ) : (
          <Table>
            <thead>
              <tr><th className={th}>Severity</th><th className={th}>Finding</th><th className={th}>Where</th><th className={th}>State</th><th className={th}>Due</th><th className={th}>Raised</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.f.id} className="hover:bg-gray-50">
                  <td className={td}><SeverityChip severity={r.f.severity} /></td>
                  <td className={td}>
                    <Link href={r.f.comparisonId ? `/comparisons/${r.f.comparisonId}` : `/runs/${r.run.id}`} className="font-medium hover:underline">{r.f.title}</Link>
                    <div className="text-xs text-muted">{FINDING_LABEL[r.f.type] ?? r.f.type}{r.superseded ? " · superseded run" : ""}</div>
                  </td>
                  <td className={td}>
                    <div>{r.project.name}</div>
                    <div className="text-xs text-muted"><span className="font-mono">{r.page.routeKey}</span> · {r.device.name} · run #{r.run.number}</div>
                  </td>
                  <td className={td}><ReviewChip state={r.f.reviewState} />{r.assignedToMe ? <Chip tone="blue" className="ml-1">You</Chip> : null}</td>
                  <td className={`${td} text-muted`}>{r.f.dueDate ?? "—"}</td>
                  <td className={`${td} text-muted`}>{fmtDate(r.f.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
