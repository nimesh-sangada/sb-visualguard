import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Browser } from "playwright-core";
import { getEnv, type AppEnv } from "@sbvg/config";
import { getDb, s, type Db } from "@sbvg/db";
import { createStorage, signAccess, verifyAccess, type ObjectStorage } from "@sbvg/storage";
import { browserOptionsFromEnv, launchBrowser, type BrowserOptions } from "./browser";
import { drainQueue, sweepRetention } from "./drain";
import { createLogger, type Logger } from "./log";
import type { WorkerDeps } from "./processor";

/**
 * "Capture step" — processes queued captures for one run inside a single synchronous request.
 *
 * Used on Netlify, where there is no always-on worker and Background Functions need a paid plan:
 * the open run page calls this repeatedly (signed, short-lived token per run) until no work is left.
 * Each call stops starting new captures early enough to finish inside the platform time limit.
 */

export const DRIVE_SCOPE = "drive";
export const FUNCTION_WORKER_ID = "netlify-functions";

export function driveToken(secret: string, runId: string, ttlSec = 6 * 3600, nowSec = Math.floor(Date.now() / 1000)) {
  const exp = nowSec + ttlSec;
  return { runId, exp, sig: signAccess(secret, runId, exp, DRIVE_SCOPE) };
}

export interface DriveHandlerOptions {
  /** Total wall-clock budget for one call (platform limit minus safety margin). */
  budgetMs?: number;
  env?: AppEnv;
  db?: Db;
  storage?: ObjectStorage;
  getBrowser?: () => Promise<Browser>;
  log?: Logger;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Browser kept warm across invocations of the same function instance. */
let warmBrowser: Browser | null = null;
let warmLaunching: Promise<Browser> | null = null;
let browserOverrides: Partial<BrowserOptions> = {};
/** Used by the Netlify function entry to load the browser files from the deploy Blobs store. */
export function configureDriveBrowser(o: Partial<BrowserOptions>) {
  browserOverrides = o;
}
async function sharedBrowser(): Promise<Browser> {
  if (warmBrowser?.isConnected()) return warmBrowser;
  if (!warmLaunching) {
    warmLaunching = launchBrowser({ ...browserOptionsFromEnv(), ...browserOverrides }).then(
      (b) => {
        warmBrowser = b;
        warmLaunching = null;
        return b;
      },
      (e) => {
        warmLaunching = null;
        throw e;
      },
    );
  }
  return warmLaunching;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export function createDriveHandler(opts: DriveHandlerOptions = {}) {
  return async function handle(req: Request): Promise<Response> {
    const started = Date.now();
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
    let body: { runId?: unknown; exp?: unknown; sig?: unknown };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return json(400, { error: "invalid_json" });
    }
    const runId = typeof body.runId === "string" ? body.runId : "";
    const exp = typeof body.exp === "number" ? body.exp : Number.NaN;
    const sig = typeof body.sig === "string" ? body.sig : "";
    const env = opts.env ?? getEnv();
    if (!UUID.test(runId) || !verifyAccess(env.APP_SECRET, runId, exp, sig, DRIVE_SCOPE)) return json(403, { error: "invalid_or_expired_token" });

    const db = opts.db ?? getDb();
    const run = await db.query.testRuns.findFirst({ where: eq(s.testRuns.id, runId), columns: { id: true, status: true } });
    if (!run) return json(404, { error: "run_not_found" });
    if (run.status === "COMPLETED" || run.status === "CANCELED") return json(200, { processed: 0, remaining: 0, status: run.status });

    const log = (opts.log ?? createLogger({ service: "capture-step" })).child({ runId, invocation: randomUUID().slice(0, 8) });
    const deps: WorkerDeps = {
      db,
      storage: opts.storage ?? createStorage(env),
      getBrowser: opts.getBrowser ?? sharedBrowser,
      env,
      workerId: FUNCTION_WORKER_ID,
      log,
    };
    const budget = opts.budgetMs ?? 50_000;
    // Start another capture only if a full capture + comparison still fits in the budget.
    const perCapture = Math.min(env.CAPTURE_TIMEOUT_MS, budget) + 8_000;
    const result = await drainQueue(deps, { deadline: started + budget, minRemainingMs: Math.min(perCapture, budget - 1_000), runId });

    // Activity record for the System page (one row for all function instances).
    const b = warmBrowser ?? null;
    await db
      .insert(s.workerHeartbeats)
      .values({ workerId: FUNCTION_WORKER_ID, hostname: "netlify", version: "functions", concurrency: 1, activeJobs: 0, browserVersion: b?.version() ?? null, startedAt: new Date(), lastSeenAt: new Date(), meta: { mode: "netlify-function", storage: deps.storage.driver } })
      .onConflictDoUpdate({ target: s.workerHeartbeats.workerId, set: { lastSeenAt: new Date(), browserVersion: b?.version() ?? null } })
      .catch(() => undefined);
    // Opportunistic retention cleanup (no cron on purpose: a schedule would keep the database awake and burn credits).
    if (result.remaining === 0 && Math.random() < 0.1) await sweepRetention(deps, 25).catch((e) => log.warn("retention.error", { err: String(e) }));

    log.info("capture-step.done", { processed: result.processed, remaining: result.remaining, ms: Date.now() - started });
    return json(200, { processed: result.processed, outcomes: result.outcomes, remaining: result.remaining, ...(result.errored ? { retryAfterMs: 5000 } : {}) });
  };
}
