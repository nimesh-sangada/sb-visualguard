/**
 * Netlify-only deployment path, exercised locally:
 *  - Netlify Database: schema created ONLY from the files Netlify applies (netlify/database/migrations)
 *  - Netlify Blobs: storage driver with the `onlyIfNew` contract (in-memory stand-in; the real service is not reachable here)
 *  - Netlify Function: the capture-step handler, signed tokens, time budget, page-driven draining
 *  - Serverless Chromium: @sparticuz/chromium + playwright-core (the browser the function uses)
 *  - First-run /setup bootstrap
 */
import { readFileSync, readdirSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import type { Browser } from "playwright-core";
import { loadEnv, type AppEnv } from "@sbvg/config";
import { createDb, s, seedDemo, type Db, type SeedResult } from "@sbvg/db";
import { netlifyMigrationFiles } from "../../../../packages/db/src/netlify-migrations.js";
import { NetlifyBlobsStorage, type BlobStoreLike } from "@sbvg/storage";
import { createFixtureServer } from "../../../fixtures/src/server.js";
import { launchBrowser } from "../../../worker/src/browser.js";
import { fullChromiumBinDir } from "../../../worker/src/local-chromium.js";
import { createDriveHandler, driveToken, FUNCTION_WORKER_ID } from "../../../worker/src/drive.js";
import { silentLogger } from "../../../worker/src/log.js";
import type { Ctx } from "../../src/server/ctx.js";
import { createRun, getRunDetail } from "../../src/server/services/runs.js";
import { login } from "../../src/server/services/auth.js";
import { completeSetup, setupState } from "../../src/server/services/setup.js";

const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgresql://visualguard:visualguard@127.0.0.1:5432/visualguard_test";
const PASSWORD = "Test-Password-2026";
const SECRET = "netlify-test-secret-0123456789-abcdef";

function memoryBlobs(): BlobStoreLike & { size(): number } {
  const m = new Map<string, ArrayBuffer>();
  return {
    size: () => m.size,
    async set(key, data, o) {
      if (o?.onlyIfNew && m.has(key)) return { modified: false };
      m.set(key, data as ArrayBuffer);
      return { modified: true };
    },
    async get(key) {
      return m.get(key) ?? null;
    },
    async getMetadata(key) {
      return m.has(key) ? {} : null;
    },
    async delete(key) {
      m.delete(key);
    },
  };
}

let db: Db;
let pool: ReturnType<typeof createDb>["pool"];
let fixture: Server;
let fixtureBase: string;
let seed: SeedResult;
let env: AppEnv;
let blobs: ReturnType<typeof memoryBlobs>;
let ctx: Ctx;
let browser: Browser;

async function resetSchema() {
  await db.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`);
  await db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
  await db.execute(sql`CREATE SCHEMA public`);
}

/** Apply migrations exactly as Netlify would: each file from netlify/database/migrations, in lexicographic order. */
async function applyNetlifyMigrations() {
  const dir = join(import.meta.dirname, "../../netlify/database/migrations");
  for (const f of readdirSync(dir).sort()) await pool.query(readFileSync(join(dir, f), "utf8"));
}

beforeAll(async () => {
  fixture = createFixtureServer();
  await new Promise<void>((r) => fixture.listen(0, "127.0.0.1", () => r()));
  const port = (fixture.address() as AddressInfo).port;
  fixtureBase = `http://127.0.0.1:${port}`;
  ({ db, pool } = createDb(TEST_DB, 6));
  await resetSchema();
  await applyNetlifyMigrations();
  seed = await seedDemo(db, { password: PASSWORD, fixtureBaseUrl: fixtureBase });
  env = loadEnv({
    NODE_ENV: "test",
    APP_ENV: "test",
    DEPLOY_TARGET: "netlify",
    APP_SECRET: SECRET,
    ALLOW_LOCAL_FIXTURE: "true",
    FIXTURE_HOSTS: `127.0.0.1:${port}`,
  });
  blobs = memoryBlobs();
  ctx = { db, env, storage: new NetlifyBlobsStorage("test", () => blobs) };
  browser = await launchBrowser({ mode: "serverless", serverlessBinDir: fullChromiumBinDir() });
}, 180_000);

afterAll(async () => {
  await browser?.close();
  await pool?.end();
  fixture?.close();
});

describe("Netlify Database migrations", () => {
  it("the committed netlify/database/migrations files are in sync with the Drizzle migrations", () => {
    const dir = join(import.meta.dirname, "../../netlify/database/migrations");
    const onDisk = readdirSync(dir).sort();
    const expected = netlifyMigrationFiles();
    expect(onDisk).toEqual(expected.map((f) => f.name));
    for (const f of expected) expect(readFileSync(join(dir, f.name), "utf8")).toBe(f.sql);
    for (const name of onDisk) expect(name).toMatch(/^\d+_[a-z0-9_-]+\.sql$/);
  });

  it("produce the full schema (no outbox, all application tables)", async () => {
    const r = await pool.query<{ table_name: string }>(`select table_name from information_schema.tables where table_schema='public' order by 1`);
    const tables = r.rows.map((x) => x.table_name);
    expect(tables).not.toContain("outbox_events");
    for (const t of ["users", "organizations", "projects", "test_runs", "capture_jobs", "screenshot_artifacts", "baseline_versions", "worker_heartbeats", "audit_events"]) expect(tables).toContain(t);
  });
});

describe("environment defaults on Netlify", () => {
  it("selects Netlify Blobs, serverless Chromium and page-driven captures", () => {
    expect(env.STORAGE_DRIVER).toBe("netlify-blobs");
    expect(env.CAPTURE_BROWSER).toBe("serverless");
    expect(env.CAPTURE_MODE).toBe("page");
    expect(env.CAPTURE_TIMEOUT_MS).toBe(25_000);
  });
});

describe("capture-step function (page-driven capture on Netlify)", () => {
  const call = (handler: ReturnType<typeof createDriveHandler>, body: unknown, method = "POST") =>
    handler(new Request("http://localhost/.netlify/functions/capture-step", { method, headers: { "content-type": "application/json" }, body: method === "POST" ? JSON.stringify(body) : undefined }));

  let runId = "";
  const mk = (budgetMs: number) => createDriveHandler({ budgetMs, env, db, storage: ctx.storage, getBrowser: async () => browser, log: silentLogger });

  it("rejects bad methods, malformed bodies, forged, cross-run and expired tokens", async () => {
    const pm = (await login(ctx, { email: "pm@visualguard.local", password: PASSWORD })).actor;
    const run = await createRun(ctx, pm, seed.projectId, { kind: "BASELINE", environmentId: seed.environmentId, releaseLabel: "netlify baseline" });
    runId = run.id;
    const h = mk(20_000);
    expect((await call(h, null, "GET")).status).toBe(405);
    expect((await h(new Request("http://x/", { method: "POST", body: "{not json" }))).status).toBe(400);
    const good = driveToken(SECRET, runId);
    expect((await call(h, { ...good, sig: good.sig.replace(/.$/, good.sig.endsWith("A") ? "B" : "A") })).status).toBe(403);
    expect((await call(h, { ...driveToken(SECRET, seed.projectId), runId })).status).toBe(403);
    expect((await call(h, driveToken("another-secret-another-secret-123", runId))).status).toBe(403);
    expect((await call(h, driveToken(SECRET, runId, -10))).status).toBe(403);
    expect((await call(h, { ...good, runId: "../etc" })).status).toBe(403);
    // Nothing was processed by rejected calls.
    const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(s.captureJobs).where(eq(s.captureJobs.status, "QUEUED"))) as [{ n: number }];
    expect(n).toBe(run.totalJobs);
  });

  it("respects the time budget per call and completes the run over repeated calls, storing evidence in Blobs", async () => {
    const h = mk(12_000); // small budget → at most ~1 capture per call
    const token = driveToken(SECRET, runId);
    const perCall: number[] = [];
    for (let i = 0; i < 30; i++) {
      const t0 = Date.now();
      const res = await call(h, token);
      expect(res.status).toBe(200);
      const out = (await res.json()) as { processed: number; remaining: number };
      perCall.push(out.processed);
      expect(Date.now() - t0).toBeLessThan(12_000 + 30_000); // never starts a capture it cannot finish
      if (out.remaining === 0) break;
    }
    expect(perCall.length).toBeGreaterThan(1); // the budget forced multiple calls
    const pm = (await login(ctx, { email: "pm@visualguard.local", password: PASSWORD })).actor;
    const d = await getRunDetail(ctx, pm, runId);
    expect(d.run.status).toBe("COMPLETED");
    expect(d.cells.every((c) => c.job.status === "SUCCEEDED")).toBe(true);
    const artifacts = await db.select().from(s.screenshotArtifacts).where(eq(s.screenshotArtifacts.runId, runId));
    expect(artifacts.length).toBeGreaterThanOrEqual(d.cells.length);
    expect(blobs.size()).toBe(artifacts.length);
    const png = await ctx.storage.get(artifacts[0]!.storageKey);
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    // A finished run returns immediately.
    const again = (await (await call(h, token)).json()) as { remaining: number; status?: string };
    expect(again).toMatchObject({ remaining: 0, status: "COMPLETED" });
    // Function activity is recorded for the System page.
    const hb = await db.query.workerHeartbeats.findFirst({ where: eq(s.workerHeartbeats.workerId, FUNCTION_WORKER_ID) });
    expect(hb).toBeTruthy();
  }, 600_000);

  it("two concurrent lanes never process the same capture twice", async () => {
    const pm = (await login(ctx, { email: "pm@visualguard.local", password: PASSWORD })).actor;
    const run = await createRun(ctx, pm, seed.projectId, { kind: "BASELINE", environmentId: seed.environmentId });
    const h = mk(45_000);
    const token = driveToken(SECRET, run.id);
    let processed = 0;
    for (let round = 0; round < 10; round++) {
      const outs = (await Promise.all([call(h, token), call(h, token)].map(async (p) => (await p).json()))) as { processed: number; remaining: number }[];
      processed += outs.reduce((n, o) => n + o.processed, 0);
      if (outs.every((o) => o.remaining === 0)) break;
    }
    expect(processed).toBe(run.totalJobs);
    const jobs = await db.select().from(s.captureJobs).where(eq(s.captureJobs.runId, run.id));
    expect(jobs.every((j) => j.status === "SUCCEEDED" && j.attempts === 1)).toBe(true);
  }, 600_000);

  it("recovers a capture whose function invocation died mid-capture (timeout / crash)", async () => {
    const pm = (await login(ctx, { email: "pm@visualguard.local", password: PASSWORD })).actor;
    const first = await getRunDetail(ctx, pm, runId);
    const run = await createRun(ctx, pm, seed.projectId, { kind: "BASELINE", environmentId: seed.environmentId, pageIds: [first.snapshot.pages[0]!.id], deviceIds: [first.snapshot.devices[0]!.id] });
    const [job] = await db.select().from(s.captureJobs).where(eq(s.captureJobs.runId, run.id)).limit(1);
    // Simulate an invocation that claimed the job and was killed by the platform 10 minutes ago.
    await db.update(s.captureJobs).set({ status: "RUNNING", attempts: 1, startedAt: new Date(Date.now() - 600_000), workerId: FUNCTION_WORKER_ID }).where(eq(s.captureJobs.id, job!.id));
    const h = mk(45_000);
    const token = driveToken(SECRET, run.id);
    for (let i = 0; i < 15; i++) {
      const out = (await (await call(h, token)).json()) as { remaining: number };
      if (out.remaining === 0) break;
    }
    const after = await db.query.captureJobs.findFirst({ where: eq(s.captureJobs.id, job!.id) });
    expect(after?.status).toBe("SUCCEEDED");
    expect(after?.attempts).toBe(2);
  }, 600_000);
});

describe("infrastructure errors back off instead of burning retries", () => {
  it("stops the call, asks the caller to retry later, and fails the capture after 3 attempts", async () => {
    const pm = (await login(ctx, { email: "pm@visualguard.local", password: PASSWORD })).actor;
    const proj = await getRunDetail(ctx, pm, (await db.select().from(s.testRuns).limit(1))[0]!.id);
    const run = await createRun(ctx, pm, seed.projectId, { kind: "BASELINE", environmentId: seed.environmentId, pageIds: [proj.snapshot.pages[0]!.id], deviceIds: [proj.snapshot.devices[0]!.id] });
    const broken = createDriveHandler({ budgetMs: 45_000, env, db, storage: ctx.storage, getBrowser: async () => { throw new Error("browser failed to start"); }, log: silentLogger });
    const token = driveToken(SECRET, run.id);
    const post = async () => (await broken(new Request("http://x/", { method: "POST", body: JSON.stringify(token) }))).json() as Promise<{ processed: number; remaining: number; retryAfterMs?: number }>;
    const first = await post();
    expect(first).toMatchObject({ processed: 0, remaining: 1, retryAfterMs: 5000 });
    let job = (await db.select().from(s.captureJobs).where(eq(s.captureJobs.runId, run.id)))[0]!;
    expect(job).toMatchObject({ status: "QUEUED", attempts: 1 });
    await post();
    const third = await post();
    expect(third.remaining).toBe(0);
    job = (await db.select().from(s.captureJobs).where(eq(s.captureJobs.runId, run.id)))[0]!;
    expect(job).toMatchObject({ status: "FAILED", attempts: 3 });
    const r = await db.query.testRuns.findFirst({ where: eq(s.testRuns.id, run.id) });
    expect(r?.status).toBe("COMPLETED"); // finished, with a failed capture (never a silent pass)
  }, 60_000);
});

describe("first-run setup (/setup) for hosts without a terminal", () => {
  it("is locked in production without SETUP_TOKEN, requires the token, creates exactly one Super Admin, then closes", async () => {
    await resetSchema();
    await applyNetlifyMigrations();
    const prodNoToken: Ctx = { ...ctx, env: { ...env, APP_ENV: "production", SETUP_TOKEN: undefined } };
    expect(await setupState(prodNoToken)).toBe("needs_token_config");
    await expect(completeSetup(prodNoToken, {})).rejects.toMatchObject({ status: 403 });

    const prod: Ctx = { ...ctx, env: { ...env, APP_ENV: "production", SETUP_TOKEN: "setup-token-0123456789" } };
    expect(await setupState(prod)).toBe("open");
    const body = { setupToken: "setup-token-0123456789", orgName: "Social Beat", name: "Nimesh", email: "Admin@Example.com", password: "Strong-Password-2026" };
    await expect(completeSetup(prod, { ...body, setupToken: "wrong-token-0123456789" })).rejects.toMatchObject({ status: 403 });
    await expect(completeSetup(prod, { ...body, password: "short" })).rejects.toMatchObject({ status: 400 });

    // Two simultaneous attempts: exactly one wins.
    const results = await Promise.allSettled([completeSetup(prod, body), completeSetup(prod, { ...body, email: "second@example.com" })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const users = await db.select().from(s.users);
    expect(users).toHaveLength(1);
    const m = await db.select().from(s.memberships).where(eq(s.memberships.userId, users[0]!.id));
    expect(m[0]?.role).toBe("SUPER_ADMIN");
    expect(await setupState(prod)).toBe("done");
    await expect(completeSetup(prod, { ...body, email: "third@example.com" })).rejects.toMatchObject({ status: 409 });
    const actor = (await login(prod, { email: users[0]!.email, password: body.password })).actor;
    expect(actor.orgRole).toBe("SUPER_ADMIN");
  }, 60_000);
});
