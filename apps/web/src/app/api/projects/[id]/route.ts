import { api } from "@/server/http";
import { getProjectDetail, updateProject } from "@/server/services/projects";

export const GET = api<{ id: string }>(async ({ ctx, actor, params }) => getProjectDetail(ctx, actor, params.id));
export const PATCH = api<{ id: string }>(async ({ ctx, actor, params, body }) => ({ project: await updateProject(ctx, actor, params.id, body) }));
