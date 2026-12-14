import { timingSafeEqual } from "node:crypto";
import { BootstrapError, bootstrapAdmin, hasAnyUser } from "@sbvg/db";
import type { Ctx } from "../ctx";
import { AppError } from "../errors";

export type SetupState = "open" | "needs_token_config" | "done";

/**
 * First-run setup (creates the organization + first Super Admin from the browser).
 * Needed on Netlify, where there is no terminal to run `pnpm admin:create`.
 * Production/staging require SETUP_TOKEN (set in Netlify environment variables); setup closes for good
 * once any user exists.
 */
export async function setupState(ctx: Ctx): Promise<SetupState> {
  if (await hasAnyUser(ctx.db)) return "done";
  const prodLike = ctx.env.APP_ENV === "production" || ctx.env.APP_ENV === "staging";
  if (prodLike && !(ctx.env.SETUP_TOKEN && ctx.env.SETUP_TOKEN.length >= 16)) return "needs_token_config";
  return "open";
}

function tokenMatches(expected: string | undefined, given: unknown): boolean {
  if (!expected) return true; // dev/test without a token configured
  if (typeof given !== "string") return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function completeSetup(ctx: Ctx, body: unknown) {
  const state = await setupState(ctx);
  if (state === "done") throw new AppError(409, "ALREADY_SET_UP", "Setup has already been completed. Sign in instead.");
  if (state === "needs_token_config") throw new AppError(403, "SETUP_TOKEN_REQUIRED", "Set the SETUP_TOKEN environment variable (16+ characters) and redeploy before running setup.");
  const b = (body ?? {}) as Record<string, unknown>;
  if (!tokenMatches(ctx.env.SETUP_TOKEN, b.setupToken)) throw new AppError(403, "BAD_SETUP_TOKEN", "The setup token is not correct.");
  try {
    return await bootstrapAdmin(
      ctx.db,
      { email: String(b.email ?? ""), name: String(b.name ?? ""), password: String(b.password ?? ""), orgName: String(b.orgName ?? "") },
      { onlyIfEmpty: true, source: "web-setup" },
    );
  } catch (e) {
    if (e instanceof BootstrapError) throw new AppError(e.code === "INVALID" ? 400 : 409, e.code, e.message);
    throw e;
  }
}
