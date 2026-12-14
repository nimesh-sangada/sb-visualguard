import { api } from "@/server/http";
import { removeMask } from "@/server/services/projects";

export const DELETE = api<{ id: string; ruleId: string }>(async ({ ctx, actor, params }) => {
  await removeMask(ctx, actor, params.id, params.ruleId);
  return { ok: true };
});
