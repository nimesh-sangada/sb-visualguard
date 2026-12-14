import { api } from "@/server/http";
import { createRun } from "@/server/services/runs";

export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => ({ run: await createRun(ctx, actor, params.id, { ...(body as object), kind: "BASELINE" }) }), { status: 201 });
