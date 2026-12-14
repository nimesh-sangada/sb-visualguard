import { api } from "@/server/http";
import { addPages, getProjectDetail } from "@/server/services/projects";

export const GET = api<{ id: string }>(async ({ ctx, actor, params }) => ({ pages: (await getProjectDetail(ctx, actor, params.id)).pages }));
export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => ({ pages: await addPages(ctx, actor, params.id, body) }), { status: 201 });
