import { api } from "@/server/http";
import { getRunDetail } from "@/server/services/runs";

export const GET = api<{ id: string }>(async ({ req, ctx, actor, params }) => {
  const d = await getRunDetail(ctx, actor, params.id);
  const sp = req.nextUrl.searchParams;
  let cells = d.cells;
  if (sp.get("device")) cells = cells.filter((c) => d.snapshot.devices.find((x) => x.id === c.job.deviceProfileId)?.key === sp.get("device"));
  if (sp.get("status") === "failed") cells = cells.filter((c) => c.job.status === "FAILED");
  if (sp.get("status") === "changed") cells = cells.filter((c) => c.comparison && !["NO_CHANGE"].includes(c.comparison.diffState));
  return { readiness: d.readiness, pages: d.snapshot.pages, devices: d.snapshot.devices, results: cells };
});
