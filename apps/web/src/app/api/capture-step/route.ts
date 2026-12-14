import { getEnv } from "@sbvg/config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Local / self-run equivalent of the Netlify `capture-step` function (CAPTURE_MODE=page without Netlify).
 * On Netlify the dedicated function (netlify/functions/capture-step.mts) is used instead, because it
 * bundles serverless Chromium separately from the Next.js server.
 */
export async function POST(req: Request): Promise<Response> {
  const env = getEnv();
  if (env.DEPLOY_TARGET === "netlify" || env.CAPTURE_MODE !== "page") {
    return Response.json({ error: "not_found" }, { status: 404 });
  }
  const { createDriveHandler } = await import("@sbvg/worker/drive");
  return createDriveHandler({ budgetMs: 50_000 })(req);
}
