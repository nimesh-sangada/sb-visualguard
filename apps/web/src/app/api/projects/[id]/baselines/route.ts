import { api } from "@/server/http";
import { listBaselineVersions } from "@/server/services/baselines";

export const GET = api<{ id: string }>(async ({ ctx, actor, params }) => {
  const r = await listBaselineVersions(ctx, actor, params.id);
  return { activeVersionId: r.project.activeBaselineVersionId, versions: r.versions };
});
