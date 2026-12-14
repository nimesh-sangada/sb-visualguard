import { api } from "@/server/http";
import { createRun, listRuns } from "@/server/services/runs";

export const GET = api<{ id: string }>(async ({ ctx, actor, params }) => ({ runs: await listRuns(ctx, actor, params.id, 50) }));
export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => ({ run: await createRun(ctx, actor, params.id, { ...(body as object), kind: "COMPARISON" }) }), { status: 201 });
