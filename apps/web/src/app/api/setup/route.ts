import { publicApi } from "@/server/http";
import { completeSetup } from "@/server/services/setup";

export const POST = publicApi(async ({ ctx, body }) => {
  const r = await completeSetup(ctx, body);
  return { ok: true, email: r.email };
}, 5);
