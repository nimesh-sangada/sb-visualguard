import { sql } from "drizzle-orm";
import { getCtx } from "@/server/ctx";

export const dynamic = "force-dynamic";
export async function GET() {
  const ok = await getCtx().db.execute(sql`select 1`).then(() => true, () => false);
  return Response.json({ status: ok ? "ready" : "not_ready", checks: { db: ok } }, { status: ok ? 200 : 503 });
}
