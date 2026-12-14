import { describe, expect, it } from "vitest";
import { databaseUrl, fixtureAllowed, loadEnv } from "../src/index.js";

const strong = "x".repeat(40);

describe("environment loading", () => {
  it("defaults to local folder storage and installed Chrome", () => {
    const e = loadEnv({ NODE_ENV: "development" });
    expect(e.DEPLOY_TARGET).toBe("local");
    expect(e.STORAGE_DRIVER).toBe("local");
    expect(e.CAPTURE_BROWSER).toBe("installed");
    expect(e.CAPTURE_MODE).toBe("worker");
  });

  it("on Netlify uses Netlify Database, Netlify Blobs, serverless Chromium and the site URL", () => {
    const e = loadEnv({ NODE_ENV: "production", APP_ENV: "production", DEPLOY_TARGET: "netlify", APP_SECRET: strong, NETLIFY_DB_URL: "postgresql://u:p@db.netlify.example/x", URL: "https://visualguard.netlify.app" });
    expect(e.DATABASE_URL).toBe("postgresql://u:p@db.netlify.example/x");
    expect(e.APP_URL).toBe("https://visualguard.netlify.app");
    expect(e.STORAGE_DRIVER).toBe("netlify-blobs");
    expect(e.CAPTURE_BROWSER).toBe("serverless");
    expect(e.CAPTURE_MODE).toBe("page");
    expect(e.CAPTURE_STEP_URL).toBe("/.netlify/functions/capture-step");
    expect(e.CAPTURE_TIMEOUT_MS).toBe(25_000);
  });

  it("an explicit DATABASE_URL / APP_URL wins over Netlify-provided values", () => {
    const e = loadEnv({ DEPLOY_TARGET: "netlify", DATABASE_URL: "postgresql://own/db", NETLIFY_DB_URL: "postgresql://netlify/db", APP_URL: "https://custom.example", URL: "https://x.netlify.app" });
    expect(e.DATABASE_URL).toBe("postgresql://own/db");
    expect(e.APP_URL).toBe("https://custom.example");
    expect(databaseUrl({ NETLIFY_DB_URL: "postgresql://netlify/db" })).toBe("postgresql://netlify/db");
  });

  it("refuses unsafe production configurations", () => {
    expect(() => loadEnv({ APP_ENV: "production", APP_SECRET: "dev-only-insecure-secret-change-me" })).toThrow(/APP_SECRET/);
    expect(() => loadEnv({ APP_ENV: "production", APP_SECRET: strong, ALLOW_LOCAL_FIXTURE: "true" })).toThrow(/ALLOW_LOCAL_FIXTURE/);
    expect(() => loadEnv({ APP_ENV: "production", APP_SECRET: strong, DEPLOY_TARGET: "netlify", STORAGE_DRIVER: "local" })).toThrow(/Netlify Blobs/);
  });

  it("never allows the fixture exception in production even if the flag is forced", () => {
    const e = { ...loadEnv({ APP_ENV: "development", ALLOW_LOCAL_FIXTURE: "true" }), APP_ENV: "production" as const };
    expect(fixtureAllowed(e)).toBe(false);
  });
});

describe("Netlify auto-detection", () => {
  it("treats a Netlify build/runtime (NETLIFY=true) as the netlify target when DEPLOY_TARGET is unset", () => {
    expect(loadEnv({ NETLIFY: "true" }).DEPLOY_TARGET).toBe("netlify");
    expect(loadEnv({ NETLIFY: "true", DEPLOY_TARGET: "local" }).DEPLOY_TARGET).toBe("local");
  });
});
