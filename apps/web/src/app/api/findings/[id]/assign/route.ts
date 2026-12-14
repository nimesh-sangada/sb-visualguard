import { api } from "@/server/http";
import { assignFinding } from "@/server/services/review";

export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => ({ finding: await assignFinding(ctx, actor, params.id, body) }));
