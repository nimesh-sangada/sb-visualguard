import { api } from "@/server/http";
import { overrideSeverity } from "@/server/services/review";

export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => ({ finding: await overrideSeverity(ctx, actor, params.id, body) }));
