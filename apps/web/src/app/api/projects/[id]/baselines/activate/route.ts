import { api } from "@/server/http";
import { activateBaselineVersion } from "@/server/services/baselines";

export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => ({ version: await activateBaselineVersion(ctx, actor, params.id, body) }));
