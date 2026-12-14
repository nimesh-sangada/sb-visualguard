import { api } from "@/server/http";
import { addEnvironment, getProjectDetail } from "@/server/services/projects";

export const GET = api<{ id: string }>(async ({ ctx, actor, params }) => ({ environments: (await getProjectDetail(ctx, actor, params.id)).environments }));
export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => ({ environment: await addEnvironment(ctx, actor, params.id, body) }), { status: 201 });
