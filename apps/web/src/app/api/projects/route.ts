import { api } from "@/server/http";
import { createProject, listProjects } from "@/server/services/projects";

export const GET = api(async ({ ctx, actor }) => ({ projects: await listProjects(ctx, actor) }));
export const POST = api(async ({ ctx, actor, body }) => ({ project: await createProject(ctx, actor, body) }), { status: 201 });
