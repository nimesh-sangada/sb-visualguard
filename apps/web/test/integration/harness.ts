import { mkdtemp } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import type { Browser } from "playwright-core";
import { loadEnv } from "@sbvg/config";
import { createDb, runMigrations, seedDemo, type SeedResult } from "@sbvg/db";
import { LocalStorage } from "@sbvg/storage";
import { createFixtureServer } from "../../../fixtures/src/server.js";
import { browserOptionsFromEnv, launchBrowser } from "../../../worker/src/browser.js";
import { silentLogger } from "../../../worker/src/log.js";
import { drainQueue } from "../../../worker/src/drain.js";
import type { WorkerDeps } from "../../../worker/src/processor.js";
import type { Actor, Ctx } from "../../src/server/ctx.js";
import { login } from "../../src/server/services/auth.js";

export const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgresql://visualguard:visualguard@127.0.0.1:5432/visualguard_test";
export const PASSWORD = "Test-Password-2026";

export interface Harness {
  ctx: Ctx;
  seed: SeedResult;
  fixtureBase: string;
  browser: Browser;
  deps: WorkerDeps;
  as(email: string): Promise<Actor>;
  setVariant(v: string): Promise<void>;
  /** Process every queued capture with 3 concurrent database-queue drainers. Returns one outcome per processed job. */
  drain(): Promise<string[]>;
  close(): Promise<void>;
}

export async function createHarness(): Promise<Harness> {
  const fixture: Server = createFixtureServer();
  await new Promise<void>((r) => fixture.listen(0, "127.0.0.1", () => r()));
  const port = (fixture.address() as AddressInfo).port;
  const fixtureBase = `http://127.0.0.1:${port}`;

  const { db, pool } = createDb(TEST_DB, 8);
  await db.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`);
  await db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
  await db.execute(sql`CREATE SCHEMA public`);
  await runMigrations(db);
  const seed = await seedDemo(db, { password: PASSWORD, fixtureBaseUrl: fixtureBase });

  const env = loadEnv({
    ...process.env,
    NODE_ENV: "test",
    ALLOW_LOCAL_FIXTURE: "true",
    FIXTURE_HOSTS: `127.0.0.1:${port}`,
    APP_SECRET: "integration-test-secret-0123456789",
    STORAGE_DRIVER: "local",
  });
  const storage = new LocalStorage(await mkdtemp(join(tmpdir(), "sbvg-it-")));
  const ctx: Ctx = { db, env, storage };
  const browser = await launchBrowser(browserOptionsFromEnv());
  const deps: WorkerDeps = { db, storage, getBrowser: async () => browser, env, workerId: "test-worker", log: silentLogger };

  return {
    ctx,
    seed,
    fixtureBase,
    browser,
    deps,
    async as(email) {
      return (await login(ctx, { email, password: PASSWORD })).actor;
    },
    async setVariant(v) {
      const r = await fetch(`${fixtureBase}/__fixture/variant`, { method: "POST", body: JSON.stringify({ variant: v }) });
      if (r.status !== 200) throw new Error("variant failed");
    },
    async drain() {
      const deadline = Date.now() + 10 * 60_000;
      const results = await Promise.all([0, 1, 2].map(() => drainQueue(deps, { deadline, minRemainingMs: 0 })));
      return results.flatMap((r) => r.outcomes);
    },
    async close() {
      await browser.close();
      await pool.end();
      fixture.close();
    },
  };
}
