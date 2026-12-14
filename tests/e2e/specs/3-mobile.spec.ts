import { expect, test, type Page } from "@playwright/test";
import { asUser, SHOTS } from "./helpers";

/** Compare against the configured viewport width (innerWidth grows with content under mobile emulation). */
async function noHorizontalOverflow(page: Page) {
  const vw = page.viewportSize()!.width;
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(sw, `${page.url()}: page is ${sw}px wide on a ${vw}px viewport`).toBeLessThanOrEqual(vw);
}

test("mobile layout: drawer navigation, no horizontal overflow, stacked compare workspace", async ({ browser }) => {
  const page = await asUser(browser, "qa@visualguard.local", { width: 390, height: 844 });
  await page.goto("/");
  await noHorizontalOverflow(page);
  await page.screenshot({ path: `${SHOTS}/11-mobile-overview.png` });
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByRole("complementary", { name: "Navigation drawer" })).toBeVisible();
  await page.getByRole("complementary", { name: "Navigation drawer" }).getByRole("link", { name: "Projects", exact: true }).click();
  await noHorizontalOverflow(page);
  await page.getByRole("link", { name: "Demo Realty website" }).click();
  await noHorizontalOverflow(page);
  await page.getByRole("link", { name: /^#\d+/ }).nth(1).click();
  await noHorizontalOverflow(page);
  const cell = page.getByRole("link", { name: /Open comparison for \/contact-us on Mobile/ });
  await cell.scrollIntoViewIfNeeded();
  await cell.click();
  await expect(page.getByTestId("compare-stage")).toBeVisible();
  await noHorizontalOverflow(page);
  await page.screenshot({ path: `${SHOTS}/12-mobile-compare.png`, fullPage: false });
  await page.getByRole("button", { name: "Full screen" }).click();
  await expect(page.getByRole("button", { name: "Exit full screen" })).toBeVisible();
});

test("360px wide screen has no horizontal overflow on key pages", async ({ browser }) => {
  const page = await asUser(browser, "pm@visualguard.local", { width: 360, height: 780 });
  const projects = await (await page.request.get("/api/projects")).json();
  const demo = projects.projects.find((p: { name: string }) => p.name === "Demo Realty website");
  const runs = (await (await page.request.get(`/api/projects/${demo.id}/runs`)).json()).runs as { id: string; kind: string }[];
  const cmpRun = runs.find((r) => r.kind === "COMPARISON")!;
  const results = (await (await page.request.get(`/api/runs/${cmpRun.id}/results`)).json()).results as { comparison: { id: string } | null }[];
  const cmpId = results.find((r) => r.comparison)!.comparison!.id;
  const paths = [
    "/", "/projects", "/reviews", "/audit", "/settings", "/system",
    `/projects/${demo.id}`, `/projects/${demo.id}/baselines`, `/projects/${demo.id}/runs/new?kind=COMPARISON`,
    ...["pages", "environments", "devices", "capture", "rules", "members"].map((t) => `/projects/${demo.id}/settings?tab=${t}`),
    `/runs/${cmpRun.id}`, `/runs/${cmpRun.id}/report`, `/comparisons/${cmpId}`,
  ];
  for (const path of paths) {
    await page.goto(path);
    await noHorizontalOverflow(page);
  }
});
