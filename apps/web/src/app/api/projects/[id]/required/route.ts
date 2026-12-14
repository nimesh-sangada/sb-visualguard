import { api } from "@/server/http";
import { addRequired } from "@/server/services/projects";

export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => ({ rule: await addRequired(ctx, actor, params.id, body) }), { status: 201 });
