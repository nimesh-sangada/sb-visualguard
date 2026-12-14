import { z } from "zod";
import { api } from "@/server/http";
import { retryRun } from "@/server/services/runs";

export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => {
  const { scope } = z.object({ scope: z.enum(["failed", "all"]).default("failed") }).parse(body ?? {});
  return { run: await retryRun(ctx, actor, params.id, scope) };
}, { status: 201 });
