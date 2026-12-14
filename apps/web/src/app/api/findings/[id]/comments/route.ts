import { api } from "@/server/http";
import { commentOnFinding } from "@/server/services/review";

export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => ({ comment: await commentOnFinding(ctx, actor, params.id, body) }), { status: 201 });
