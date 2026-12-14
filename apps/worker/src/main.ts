import { createServer } from "node:http";
import { hostname } from "node:os";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Browser } from "playwright-core";
import { loadEnv } from "@sbvg/config";
import { closeDb, getDb, s } from "@sbvg/db";
import { createStorage } from "@sbvg/storage";
import { browserOptionsFromEnv, launchBrowser } from "./browser";
import { drainQueue, sweepRetention } from "./drain";
import { createLogger } from "./log";
import type { WorkerDeps } from "./processor";

export const WORKER_VERSION = "0.2.0";

/**
 * Local capture worker (development / running on your own machine).
 * It polls the database queue — QUEUED capture_jobs rows — so no Redis or other service is needed.
 * On Netlify this process is not used: the `capture-step` Netlify Function drains the same queue.
 */
async function main() {
  const env = loadEnv();
  const workerId = `${hostname()}-${process.pid}-${randomUUID().slice(0, 6)}`;
  const log = createLogger({ service: "worker", workerId });
  if (env.ALLOW_LOCAL_FIXTURE) log.warn("ALLOW_LOCAL_FIXTURE is enabled — development only. Local fixture hosts may be captured over HTTP.");
  if (process.env.CHROMIUM_NO_SANDBOX === "true") log.warn("Chromium sandbox disabled (CHROMIUM_NO_SANDBOX=true). Do not use in production.");

  const db = getDb();
  const storage = createStorage(env);

  let browser: Browser | null = null;
  let launching: Promise<Browser> | null = null;
  const getBrowser = async () => {
    if (browser?.isConnected()) return browser;
    if (!launching) {
      launching = launchBrowser(browserOptionsFromEnv()).then((b) => {
        browser = b;
        launching = null;
        log.info("browser.launched", { version: b.version() });
        b.on("disconnected", () => log.warn("browser.disconnected"));
        return b;
      });
    }
    return launching;
  };
  await getBrowser();

  const deps: WorkerDeps = { db, storage, getBrowser, env, workerId, log };
  let active = 0;
  let stopping = false;

  // N independent polling loops = concurrency. Claims are conditional UPDATEs, so loops never double-process.
  const loop = async (n: number) => {
    let first = true;
    while (!stopping) {
      try {
        active++;
        const r = await drainQueue(deps, { deadline: Date.now() + 60_000, minRemainingMs: 0, maxJobs: 1, recoverStale: first || n === 0 });
        first = false;
        active--;
        if (r.errored) await sleep(5000);
        else if (r.processed) log.info("job.done", { loop: n, outcome: r.outcomes[0], remaining: r.remaining });
        else await sleep(1000);
      } catch (e) {
        active--;
        log.error("loop.error", { loop: n, err: String((e as Error).stack ?? e) });
        await sleep(3000);
      }
    }
  };
  const loops = Array.from({ length: env.WORKER_CONCURRENCY }, (_, i) => loop(i));

  const heartbeat = async () => {
    const b = await getBrowser();
    await db
      .insert(s.workerHeartbeats)
      .values({ workerId, hostname: hostname(), version: WORKER_VERSION, concurrency: env.WORKER_CONCURRENCY, activeJobs: active, browserVersion: b.version(), startedAt: new Date(), lastSeenAt: new Date(), meta: { pid: process.pid, storage: storage.driver, mode: "local-worker" } })
      .onConflictDoUpdate({ target: s.workerHeartbeats.workerId, set: { lastSeenAt: new Date(), activeJobs: active, browserVersion: b.version() } });
  };
  await heartbeat();
  const timers = [
    setInterval(() => void heartbeat().catch((e) => log.error("heartbeat.error", { err: String(e) })), 10_000),
    setInterval(() => void sweepRetention(deps, 500).then((n) => n && log.info("retention.deleted", { count: n }), (e) => log.error("retention.error", { err: String(e) })), 3_600_000),
  ];

  const healthPort = Number(process.env.WORKER_HEALTH_PORT ?? 9464);
  const health = createServer(async (req, res) => {
    if (req.url === "/healthz") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: "alive", workerId }));
      return;
    }
    if (req.url === "/readyz") {
      const checks: Record<string, boolean> = {};
      checks.db = await db.execute(sql`select 1`).then(() => true, () => false);
      checks.browser = !!browser?.isConnected();
      const ok = Object.values(checks).every(Boolean) && !stopping;
      res.writeHead(ok ? 200 : 503, { "content-type": "application/json" }).end(JSON.stringify({ status: ok ? "ready" : "not_ready", checks }));
      return;
    }
    res.writeHead(404).end();
  });
  health.listen(healthPort, "127.0.0.1");
  log.info("worker.started", { concurrency: env.WORKER_CONCURRENCY, healthPort, storage: storage.driver, queue: "database" });

  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info("worker.stopping", { signal, active });
    timers.forEach(clearInterval);
    await Promise.allSettled(loops); // finish in-flight captures
    await browser?.close().catch(() => undefined);
    health.close();
    await db.delete(s.workerHeartbeats).where(eq(s.workerHeartbeats.workerId, workerId)).catch(() => undefined);
    await closeDb();
    log.info("worker.stopped");
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  main().catch((e) => {
    console.error(JSON.stringify({ level: "error", msg: "worker.fatal", err: String((e as Error).stack ?? e) }));
    process.exit(1);
  });
}
