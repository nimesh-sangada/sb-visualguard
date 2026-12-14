import { api } from "@/server/http";
import { approveBaseline } from "@/server/services/baselines";

export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => approveBaseline(ctx, actor, params.id, body), { status: 201 });
