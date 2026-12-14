import { api } from "@/server/http";
import { getRunDetail, runProgress } from "@/server/services/runs";

export const GET = api<{ id: string }>(async ({ req, ctx, actor, params }) => {
  if (req.nextUrl.searchParams.get("view") === "progress") return runProgress(ctx, actor, params.id);
  const d = await getRunDetail(ctx, actor, params.id);
  return { run: d.run, readiness: d.readiness, environment: d.environment, baselineVersion: d.baselineVersion, parent: d.parent, children: d.children };
});
