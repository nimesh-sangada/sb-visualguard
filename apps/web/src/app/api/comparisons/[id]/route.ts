import { api } from "@/server/http";
import { getComparisonDetail } from "@/server/services/artifacts";

export const GET = api<{ id: string }>(async ({ ctx, actor, params }) => getComparisonDetail(ctx, actor, params.id));
