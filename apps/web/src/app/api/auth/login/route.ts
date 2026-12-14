import { NextResponse } from "next/server";
import { publicApi, sessionCookieName } from "@/server/http";
import { login } from "@/server/services/auth";

export const POST = publicApi(async ({ req, ctx, body }) => {
  const { token, expiresAt, actor } = await login(ctx, body, req.headers.get("user-agent") ?? undefined);
  const res = NextResponse.json({ user: { name: actor.name, email: actor.email } });
  res.cookies.set(sessionCookieName(ctx), token, { httpOnly: true, sameSite: "lax", secure: ctx.env.SECURE_COOKIES, path: "/", expires: expiresAt });
  return res;
}, 10);
