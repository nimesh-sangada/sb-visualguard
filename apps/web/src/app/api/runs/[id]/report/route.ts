import { api } from "@/server/http";
import { getRunReport, reportToCsv } from "@/server/services/reports";

export const GET = api<{ id: string }>(async ({ req, ctx, actor, params }) => {
  const r = await getRunReport(ctx, actor, params.id);
  if (req.nextUrl.searchParams.get("format") === "csv") {
    return new Response(reportToCsv(r), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="visualguard-run-${r.run.number}-findings.csv"`, "cache-control": "no-store" },
    });
  }
  return r;
});
