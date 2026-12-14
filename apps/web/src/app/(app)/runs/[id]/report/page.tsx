import { ReportView } from "@/components/ReportView";
import { ButtonLink } from "@/components/ui";
import { PrintButton } from "@/components/client/PrintButton";
import { getCtx } from "@/server/ctx";
import { pageGuard, requireActor } from "@/server/page-auth";
import { getRunReport } from "@/server/services/reports";

export const metadata = { title: "Report" };

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireActor();
  const r = await pageGuard(getRunReport(getCtx(), actor, id));
  return (
    <>
      <div className="no-print mb-4 flex flex-wrap justify-end gap-2">
        <ButtonLink href={`/runs/${id}`}>Back to run</ButtonLink>
        <a className="inline-flex h-10 items-center rounded-lg border border-line bg-white px-4 text-sm font-semibold hover:bg-gray-50" href={`/api/runs/${id}/report?format=csv`}>Download CSV</a>
        <PrintButton />
      </div>
      <div className="overflow-hidden rounded-xl border border-line shadow-sm print:border-0 print:shadow-none">
        <ReportView r={r} />
      </div>
    </>
  );
}
