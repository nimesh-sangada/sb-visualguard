import { api } from "@/server/http";
import { updateCaptureSettings } from "@/server/services/projects";

export const PUT = api<{ id: string }>(async ({ ctx, actor, params, body }) => ({ profile: await updateCaptureSettings(ctx, actor, params.id, body) }));
