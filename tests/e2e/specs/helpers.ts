import { existsSync, mkdirSync } from "node:fs";
import { expect, type Browser, type Page } from "@playwright/test";

export const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? "DemoPass-2026-local";
export const FIXTURE = process.env.FIXTURE_BASE_URL ?? "http://127.0.0.1:4400";
export const SHOTS = process.env.E2E_SCREENSHOT_DIR ?? "../../docs/screenshots";

export async function setVariant(v: string) {
  const r = await fetch(`${FIXTURE}/__fixture/variant`, { method: "POST", body: JSON.stringify({ variant: v }) });
  expect(r.status).toBe(200);
}

export async function login(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
}

const AUTH_DIR = "test-results/.auth";

/** Reuse one session per user (login is rate-limited per IP, as it should be). */
export async function asUser(browser: Browser, email: string, viewport = { width: 1440, height: 900 }) {
  const file = `${AUTH_DIR}/${email}.json`;
  if (existsSync(file)) {
    const ctx = await browser.newContext({ viewport, storageState: file });
    const page = await ctx.newPage();
    const r = await page.request.get("/api/projects");
    if (r.status() === 200) return page;
    await ctx.close();
  }
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  await login(page, email);
  mkdirSync(AUTH_DIR, { recursive: true });
  await ctx.storageState({ path: file });
  return page;
}

/** Wait for a run page to finish by reloading until the run status chip shows completion. */
export async function waitForRun(page: Page, timeoutMs = 120_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const txt = await page.locator("main header").first().innerText();
    if (/Completed|Canceled/.test(txt)) return;
    await page.waitForTimeout(1500);
    await page.reload();
  }
  throw new Error("run did not finish in time");
}

export async function openProject(page: Page) {
  await page.goto("/projects");
  await page.getByRole("link", { name: "Demo Realty website" }).click();
  await expect(page.getByRole("heading", { name: /Demo Realty website/ })).toBeVisible();
}
