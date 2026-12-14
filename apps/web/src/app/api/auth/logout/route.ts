import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/ctx";
import { checkSameOrigin, sessionCookieName } from "@/server/http";
import { logout } from "@/server/services/auth";
import { toErrorBody } from "@/server/errors";

export async function POST(req: NextRequest) {
  try {
    const ctx = getCtx();
    checkSameOrigin(req, ctx);
    await logout(ctx, req.cookies.get(sessionCookieName(ctx))?.value);
    const res = NextResponse.json({ ok: true });
    res.cookies.set(sessionCookieName(ctx), "", { httpOnly: true, sameSite: "lax", secure: ctx.env.SECURE_COOKIES, path: "/", maxAge: 0 });
    return res;
  } catch (e) {
    const { status, body } = toErrorBody(e);
    return NextResponse.json(body, { status });
  }
}
