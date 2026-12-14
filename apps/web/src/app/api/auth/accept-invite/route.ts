import { publicApi } from "@/server/http";
import { acceptInvite } from "@/server/services/auth";

export const POST = publicApi(async ({ ctx, body }) => {
  await acceptInvite(ctx, body);
  return { ok: true };
}, 10);
