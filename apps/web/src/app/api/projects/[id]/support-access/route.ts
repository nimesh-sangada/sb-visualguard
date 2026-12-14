import { z } from "zod";
import { api } from "@/server/http";
import { superAdminJoin } from "@/server/services/projects";

export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => {
  const { reason } = z.object({ reason: z.string().trim().min(5).max(500) }).parse(body);
  await superAdminJoin(ctx, actor, params.id, reason);
  return { ok: true };
});
