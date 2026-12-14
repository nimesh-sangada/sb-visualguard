import { defineConfig, devices } from "@playwright/test";

/**
 * E2E against a RUNNING stack (web :3000, worker, fixture :4400, seeded DB).
 * Start it with `docker compose up` or the local commands in README, then `pnpm test:e2e`.
 */
const executablePath = process.env.CHROMIUM_EXECUTABLE_PATH || undefined;
const launchOptions = { executablePath, args: process.env.CHROMIUM_NO_SANDBOX === "true" ? ["--no-sandbox"] : [] };

export default defineConfig({
  testDir: "./specs",
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["json", { outputFile: "test-results/results.json" }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", testMatch: /(1-workflow|2-security)\.spec\.ts/, use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, launchOptions } },
    { name: "mobile", testMatch: /3-mobile\.spec\.ts/, dependencies: ["desktop"], use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, launchOptions } },
  ],
});
