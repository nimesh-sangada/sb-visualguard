import { api } from "@/server/http";
import { addMask, getProjectDetail } from "@/server/services/projects";

export const GET = api<{ id: string }>(async ({ ctx, actor, params }) => ({ masks: (await getProjectDetail(ctx, actor, params.id)).masks }));
export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => ({ mask: await addMask(ctx, actor, params.id, body) }), { status: 201 });
