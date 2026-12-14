import { api } from "@/server/http";
import { promoteBaseline } from "@/server/services/baselines";

export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => promoteBaseline(ctx, actor, params.id, body), { status: 201 });
