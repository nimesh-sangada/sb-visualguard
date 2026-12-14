import { notFound } from "next/navigation";
import { ReportView } from "@/components/ReportView";
import { PrintButton } from "@/components/client/PrintButton";
import { getCtx } from "@/server/ctx";
import { getSharedReport } from "@/server/services/reports";
import { fmtDate } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shared report", robots: { index: false } };

export default async function SharedReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const res = await getSharedReport(getCtx(), token);
  if (!res) notFound();
  return (
    <div className="min-h-screen bg-canvas px-4 py-6">
      <div className="no-print mx-auto mb-4 flex max-w-5xl items-center justify-between gap-2 text-xs text-muted">
        <span>Read-only shared report · link expires {fmtDate(res.expiresAt)}</span>
        <PrintButton />
      </div>
      <div className="mx-auto max-w-5xl overflow-hidden rounded-xl border border-line shadow-sm">
        <ReportView r={res.report} shared />
      </div>
    </div>
  );
}
