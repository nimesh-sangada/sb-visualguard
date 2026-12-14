import { api } from "@/server/http";
import { setMember } from "@/server/services/projects";

export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => {
  await setMember(ctx, actor, params.id, body);
  return { ok: true };
});
