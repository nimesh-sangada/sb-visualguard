import { api } from "@/server/http";
import { reviewFinding } from "@/server/services/review";

export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => ({ finding: await reviewFinding(ctx, actor, params.id, body) }));
