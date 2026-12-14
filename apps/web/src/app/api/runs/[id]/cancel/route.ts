import { api } from "@/server/http";
import { cancelRun } from "@/server/services/runs";

export const POST = api<{ id: string }>(async ({ ctx, actor, params }) => {
  await cancelRun(ctx, actor, params.id);
  return { ok: true };
});
