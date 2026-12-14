import type { NextRequest } from "next/server";
import { getCtx } from "@/server/ctx";
import { readSignedArtifact } from "@/server/services/artifacts";

// Short-lived HMAC-signed URLs are issued only after project authorisation (see /access).
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const exp = Number(req.nextUrl.searchParams.get("exp"));
  const sig = req.nextUrl.searchParams.get("sig") ?? "";
  const a = await readSignedArtifact(getCtx(), id, exp, sig);
  if (!a) return new Response("Not found or link expired", { status: 404 });
  return new Response(new Uint8Array(a.bytes), {
    headers: { "content-type": a.contentType, "cache-control": "private, max-age=600", etag: `"${a.sha256}"`, "x-content-type-options": "nosniff" },
  });
}
