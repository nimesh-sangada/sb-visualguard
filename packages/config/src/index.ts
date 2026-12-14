import { z } from "zod";

const bool = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((v) => v === "true" || v === "1");

/**
 * Two deployment targets, both without paid third-party services:
 *  - "local":   your machine (development / internal use) — local Postgres, local folder storage,
 *               the local worker process (`pnpm dev:worker`) with installed Chromium.
 *  - "netlify": Netlify only — Netlify Database (NETLIFY_DB_URL), Netlify Blobs for screenshots,
 *               serverless Chromium inside a Netlify Function, captures driven by the open run page.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /** Deployment environment. Safety rules key off this, not NODE_ENV (which only describes the build). */
  APP_ENV: z.enum(["development", "test", "staging", "production"]).optional(),
  DEPLOY_TARGET: z.enum(["local", "netlify"]).default("local"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1).default("postgresql://visualguard:visualguard@localhost:5432/visualguard"),
  /** Used to sign short-lived artifact URLs, share links and capture-drive tokens. Must be >= 32 chars in production. */
  APP_SECRET: z.string().min(16).default("dev-only-insecure-secret-change-me"),
  STORAGE_DRIVER: z.enum(["local", "netlify-blobs"]).optional(),
  STORAGE_LOCAL_DIR: z.string().default(".data/artifacts"),
  BLOBS_STORE: z.string().default("visualguard-artifacts"),
  CAPTURE_BROWSER: z.enum(["installed", "serverless"]).optional(),
  /**
   * "worker": a long-running worker process drains the queue (`pnpm dev:worker`).
   * "page":   the open run page drives captures through short synchronous requests (Netlify).
   */
  CAPTURE_MODE: z.enum(["worker", "page"]).optional(),
  /** Where the run page sends capture-step requests in "page" mode. */
  CAPTURE_STEP_URL: z.string().optional(),
  ALLOW_LOCAL_FIXTURE: bool,
  FIXTURE_HOSTS: z.string().default("localhost:4400,127.0.0.1:4400"),
  CHROMIUM_EXECUTABLE_PATH: z.string().optional(),
  CAPTURE_EGRESS_PROXY: z.string().optional(),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  CAPTURE_TIMEOUT_MS: z.coerce.number().int().min(5000).max(300000).default(45000),
  /** A RUNNING capture older than this is assumed lost (worker or function died) and is retried. */
  STALE_JOB_MS: z.coerce.number().int().min(30000).max(3600000).default(180000),
  RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(90),
  SECURE_COOKIES: bool,
  /** One-time token required by /setup to create the first Super Admin (Netlify has no shell). */
  SETUP_TOKEN: z.string().optional(),
});

type Parsed = z.infer<typeof envSchema>;
export type AppEnv = Omit<Parsed, "APP_ENV" | "STORAGE_DRIVER" | "CAPTURE_BROWSER" | "CAPTURE_MODE" | "CAPTURE_STEP_URL"> & {
  CAPTURE_MODE: "worker" | "page";
  CAPTURE_STEP_URL: string;
  APP_ENV: "development" | "test" | "staging" | "production";
  STORAGE_DRIVER: "local" | "netlify-blobs";
  CAPTURE_BROWSER: "installed" | "serverless";
};

let cached: AppEnv | null = null;

/** Fill values Netlify provides automatically (database URL, site URL). */
/** Set by next.config.ts at build time (Netlify sets NETLIFY=true during builds). */
const BUILT_FOR = process.env.SBVG_BUILT_FOR;

function withPlatformDefaults(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const s = { ...source };
  if (!s.DEPLOY_TARGET && (s.NETLIFY === "true" || (source === process.env && BUILT_FOR === "netlify"))) s.DEPLOY_TARGET = "netlify";
  if (!s.DATABASE_URL && s.NETLIFY_DB_URL) s.DATABASE_URL = s.NETLIFY_DB_URL;
  if (!s.APP_URL && s.DEPLOY_TARGET === "netlify" && s.URL) s.APP_URL = s.URL;
  return s;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(withPlatformDefaults(source));
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${msg}`);
  }
  const d = parsed.data;
  const netlify = d.DEPLOY_TARGET === "netlify";
  const env: AppEnv = {
    ...d,
    APP_ENV: d.APP_ENV ?? (d.NODE_ENV === "production" ? "production" : d.NODE_ENV),
    STORAGE_DRIVER: d.STORAGE_DRIVER ?? (netlify ? "netlify-blobs" : "local"),
    CAPTURE_BROWSER: d.CAPTURE_BROWSER ?? (netlify ? "serverless" : "installed"),
    CAPTURE_MODE: d.CAPTURE_MODE ?? (netlify ? "page" : "worker"),
    CAPTURE_STEP_URL: d.CAPTURE_STEP_URL ?? (netlify ? "/.netlify/functions/capture-step" : "/api/capture-step"),
    // Netlify synchronous functions stop at 60 s; keep one capture well inside that.
    CAPTURE_TIMEOUT_MS: netlify && !source.CAPTURE_TIMEOUT_MS ? 25_000 : d.CAPTURE_TIMEOUT_MS,
  };
  assertProductionSafety(env);
  return env;
}

export function getEnv(): AppEnv {
  if (!cached) cached = loadEnv();
  return cached;
}

/** Refuse unsafe configurations in production. */
export function assertProductionSafety(env: AppEnv): void {
  if (env.APP_ENV !== "production" && env.APP_ENV !== "staging") return;
  if (env.ALLOW_LOCAL_FIXTURE) {
    throw new Error(`ALLOW_LOCAL_FIXTURE must never be enabled when APP_ENV=${env.APP_ENV}.`);
  }
  if (env.APP_SECRET.length < 32 || env.APP_SECRET.startsWith("dev-only")) {
    throw new Error("APP_SECRET must be a random value of at least 32 characters in production/staging.");
  }
  if (env.STORAGE_DRIVER === "local" && env.DEPLOY_TARGET === "netlify") {
    throw new Error("On Netlify, screenshots must be stored in Netlify Blobs (function file systems are temporary).");
  }
}

/** True only when the dev fixture exception is enabled AND the deployment is not production/staging. */
export function fixtureAllowed(env: AppEnv): boolean {
  return env.ALLOW_LOCAL_FIXTURE && env.APP_ENV !== "production" && env.APP_ENV !== "staging";
}

export function fixtureHosts(env: AppEnv): string[] {
  return env.FIXTURE_HOSTS.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

/** Resolve the database URL the same way everywhere (scripts, web, worker, functions). */
export function databaseUrl(source: NodeJS.ProcessEnv = process.env): string {
  return source.DATABASE_URL || source.NETLIFY_DB_URL || "postgresql://visualguard:visualguard@localhost:5432/visualguard";
}
