import { api } from "@/server/http";
import { createShareLink } from "@/server/services/reports";

export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => createShareLink(ctx, actor, params.id, body), { status: 201 });
