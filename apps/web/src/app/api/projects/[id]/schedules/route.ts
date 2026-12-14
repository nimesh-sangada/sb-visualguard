import { NextResponse } from "next/server";
import { api } from "@/server/http";
import { requireProject } from "@/server/services/access";

// Phase 2: scheduling is not implemented yet. Responds explicitly rather than pretending.
const notImplemented = api<{ id: string }>(async ({ ctx, actor, params }) => {
  await requireProject(ctx.db, actor, params.id, "project.view");
  return NextResponse.json({ error: { code: "NOT_IMPLEMENTED", message: "Scheduled runs are planned for Phase 2. Use manual runs." } }, { status: 501 });
});
export const GET = notImplemented;
export const POST = notImplemented;
