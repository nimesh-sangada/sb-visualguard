import { api } from "@/server/http";
import { removeMember } from "@/server/services/projects";

export const DELETE = api<{ id: string; userId: string }>(async ({ ctx, actor, params }) => {
  await removeMember(ctx, actor, params.id, params.userId);
  return { ok: true };
});
