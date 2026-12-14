import { api } from "@/server/http";
import { reviewComparison } from "@/server/services/review";

export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => ({ findings: await reviewComparison(ctx, actor, params.id, body) }));
