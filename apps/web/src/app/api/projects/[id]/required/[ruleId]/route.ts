import { api } from "@/server/http";
import { removeRequired } from "@/server/services/projects";

export const DELETE = api<{ id: string; ruleId: string }>(async ({ ctx, actor, params }) => {
  await removeRequired(ctx, actor, params.id, params.ruleId);
  return { ok: true };
});
