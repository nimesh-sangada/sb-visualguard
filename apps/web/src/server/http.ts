import { cookies, headers } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import type { Actor, Ctx } from "./ctx";
import { getCtx } from "./ctx";
import { AppError, toErrorBody, unauthorized } from "./errors";
import { resolveSession } from "./services/auth";

export const SESSION_COOKIE_DEV = "sbvg_session";
export const SESSION_COOKIE_SECURE = "__Host-sbvg_session";

export function sessionCookieName(ctx: Ctx): string {
  return ctx.env.SECURE_COOKIES ? SESSION_COOKIE_SECURE : SESSION_COOKIE_DEV;
}

export async function currentActor(): Promise<Actor | null> {
  const ctx = getCtx();
  const jar = await cookies();
  return resolveSession(ctx, jar.get(sessionCookieName(ctx))?.value);
}

/* ---- simple per-instance fixed-window rate limiter (documented limitation: not shared across instances) ---- */
const buckets = new Map<string, { n: number; reset: number }>();
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) {
    buckets.set(key, { n: 1, reset: now + windowMs });
    if (buckets.size > 10_000) for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
    return true;
  }
  b.n++;
  return b.n <= limit;
}

async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
}

/** CSRF defence for cookie-authenticated mutations: require same-origin Origin (or Referer). */
export function checkSameOrigin(req: NextRequest, ctx: Ctx): void {
  const origin = req.headers.get("origin") ?? (req.headers.get("referer") ? new URL(req.headers.get("referer")!).origin : null);
  const allowed = new Set([new URL(ctx.env.APP_URL).origin, req.nextUrl.origin]);
  if (!origin || !allowed.has(origin)) throw new AppError(403, "CSRF", "Cross-origin request rejected");
}

type Params = Record<string, string>;
type Handler<P extends Params> = (args: { req: NextRequest; ctx: Ctx; actor: Actor; params: P; body: unknown }) => Promise<unknown>;

/** Authenticated JSON route with CSRF check on mutations, rate limit and typed error mapping. */
export function api<P extends Params = Params>(handler: Handler<P>, opts: { status?: number } = {}) {
  return async (req: NextRequest, context: { params: Promise<P> }) => {
    try {
      const ctx = getCtx();
      const mutating = req.method !== "GET" && req.method !== "HEAD";
      if (mutating) checkSameOrigin(req, ctx);
      const actor = await currentActor();
      if (!actor) throw unauthorized();
      if (mutating && !rateLimit(`u:${actor.userId}`, 120, 60_000)) throw new AppError(429, "RATE_LIMITED", "Too many requests");
      let body: unknown = undefined;
      if (mutating && req.headers.get("content-type")?.includes("application/json")) {
        const text = await req.text();
        if (text.length > 256_000) throw new AppError(413, "PAYLOAD_TOO_LARGE", "Request body too large");
        body = text ? JSON.parse(text) : {};
      }
      const params = (await context.params) ?? ({} as P);
      const result = await handler({ req, ctx, actor, params, body });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true }, { status: opts.status ?? 200 });
    } catch (e) {
      if (e instanceof SyntaxError) return NextResponse.json({ error: { code: "BAD_JSON", message: "Malformed JSON" } }, { status: 400 });
      const { status, body } = toErrorBody(e);
      return NextResponse.json(body, { status });
    }
  };
}

/** Unauthenticated JSON route (login, invite acceptance) with IP rate limiting and CSRF check. */
export function publicApi(handler: (args: { req: NextRequest; ctx: Ctx; body: unknown }) => Promise<unknown>, limit = 10) {
  return async (req: NextRequest) => {
    try {
      const ctx = getCtx();
      checkSameOrigin(req, ctx);
      if (!rateLimit(`ip:${await clientIp()}:${req.nextUrl.pathname}`, limit, 60_000)) throw new AppError(429, "RATE_LIMITED", "Too many attempts. Wait a minute and try again.");
      const text = await req.text();
      const body = text ? JSON.parse(text) : {};
      const result = await handler({ req, ctx, body });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (e) {
      if (e instanceof SyntaxError) return NextResponse.json({ error: { code: "BAD_JSON", message: "Malformed JSON" } }, { status: 400 });
      const { status, body } = toErrorBody(e);
      return NextResponse.json(body, { status });
    }
  };
}
