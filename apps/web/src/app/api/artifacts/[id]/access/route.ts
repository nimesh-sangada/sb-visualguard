import { api } from "@/server/http";
import { artifactAccess } from "@/server/services/artifacts";

export const GET = api<{ id: string }>(async ({ ctx, actor, params }) => artifactAccess(ctx, actor, params.id));
