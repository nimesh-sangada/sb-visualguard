import { z } from "zod";
import { api } from "@/server/http";
import { setPageEnabled } from "@/server/services/projects";

export const PATCH = api<{ id: string; pageId: string }>(async ({ ctx, actor, params, body }) => {
  const { enabled } = z.object({ enabled: z.boolean() }).parse(body);
  return { page: await setPageEnabled(ctx, actor, params.id, params.pageId, enabled) };
});
