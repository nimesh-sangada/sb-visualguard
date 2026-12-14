import { api } from "@/server/http";
import { createInvite } from "@/server/services/auth";

export const POST = api(async ({ ctx, actor, body }) => {
  const inv = await createInvite(ctx, actor, body);
  // No email service is used: the one-time link is shown once to the inviting admin, who shares it securely.
  return { inviteId: inv.inviteId, expiresAt: inv.expiresAt, acceptUrl: `${ctx.env.APP_URL}/invite/${inv.token}`, delivery: "manual" };
}, { status: 201 });
