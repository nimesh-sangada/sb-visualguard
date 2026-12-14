import { expect, test, type Page } from "@playwright/test";
import { asUser, login, openProject, setVariant, SHOTS, waitForRun } from "./helpers";

test.describe.configure({ mode: "serial" });

let baselineRunUrl = "";
let compareRunUrl = "";
let rerunUrl = "";

test("login rejects a wrong password and accepts the right one (keyboard only)", async ({ page }) => {
  await page.goto("/login");
  await page.screenshot({ path: `${SHOTS}/01-login.png` });
  await page.getByLabel("Work email").fill("pm@visualguard.local");
  await page.getByLabel("Password").fill("wrong-password-123");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Email or password is incorrect")).toBeVisible();
  await login(page, "pm@visualguard.local");
  await expect(page.getByTestId("recommendation")).toContainText("No unresolved findings");
});

test("PM captures a 3×3 baseline through the UI; real worker completes it", async ({ page }) => {
  await setVariant("good");
  await login(page, "pm@visualguard.local");
  await openProject(page);
  await page.getByTestId("capture-baseline").click();
  await expect(page.getByTestId("capture-count")).toHaveText("9");
  await page.getByTestId("start-run").click();
  await expect(page).toHaveURL(/\/runs\/[0-9a-f-]{36}$/);
  baselineRunUrl = page.url();
  await waitForRun(page);
  await expect(page.getByTestId("result-matrix").getByText("Captured")).toHaveCount(9);
  await expect(page.getByTestId("approve-baseline")).toBeVisible();
  // Developer-facing PM role can approve, but we let QA do it for separation of duties.
});

test("QA approves the baseline (v1)", async ({ browser }) => {
  const page = await asUser(browser, "qa@visualguard.local");
  await page.goto(baselineRunUrl);
  await page.getByTestId("approve-baseline-submit").click();
  await expect(page.getByText(/Baseline v1 created/)).toBeVisible();
  await expect(page.getByText("Approved as baseline v1")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/02-baseline-approved.png`, fullPage: true });
});

test("Developer runs a comparison against the broken candidate → release blocked", async ({ browser }) => {
  await setVariant("broken");
  const page = await asUser(browser, "dev@visualguard.local");
  await openProject(page);
  await page.getByTestId("run-comparison").click();
  await page.getByLabel("Release label").fill("Release 1.2");
  await page.getByLabel("Change notes").fill("Theme CSS update");
  await page.getByTestId("start-run").click();
  await expect(page).toHaveURL(/\/runs\/[0-9a-f-]{36}$/);
  compareRunUrl = page.url();
  await waitForRun(page);
  await expect(page.getByText("Release blocked")).toBeVisible();
  await expect(page.getByTestId("cell-/contact-us-mobile")).toContainText("Needs review");
  await expect(page.getByTestId("cell-/contact-us-mobile")).toContainText("Critical");
  await expect(page.getByTestId("cell-/contact-us-desktop")).toContainText("No change");
  await page.screenshot({ path: `${SHOTS}/03-run-results-blocked.png`, fullPage: true });
  // Overview recommendation is derived from the highest-priority real finding
  await page.goto("/?range=all");
  await expect(page.getByTestId("recommendation")).toContainText('Fix the element covering [data-testid="contact-submit"] on Demo Realty website /contact-us (Mobile) before release.');
  await page.screenshot({ path: `${SHOTS}/09-overview-blocked.png`, fullPage: true });
});

async function openContactMobile(page: Page) {
  await page.goto(compareRunUrl);
  await page.getByRole("link", { name: "Open comparison for /contact-us on Mobile" }).click();
  await expect(page.getByRole("heading", { name: /Contact us/ })).toBeVisible();
}

test("Compare workspace shows real diff, hit-test evidence, modes and region navigation", async ({ browser }) => {
  const page = await asUser(browser, "qa@visualguard.local");
  await openContactMobile(page);
  await expect(page.getByTestId("diff-percent")).toContainText("% changed");
  await expect(page.getByTestId("finding-detail")).toContainText("covers");
  await expect(page.getByTestId("finding-detail")).toContainText("call-cta");
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/04-compare-side-by-side.png` });
  // keyboard: 3 = diff, 2 = slider, ] = next region
  await page.keyboard.press("3");
  await expect(page.getByRole("tab", { name: "Diff only" })).toHaveAttribute("aria-selected", "true");
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/05-compare-diff.png` });
  await page.keyboard.press("2");
  const slider = page.getByLabel("Reveal");
  await slider.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(slider).toHaveValue("48");
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("]");
  await expect(page.getByText(/Region 1\//)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/06-compare-slider.png` });
});

test("QA assigns the regression to the developer and requests a fix; developer cannot approve", async ({ browser }) => {
  const qa = await asUser(browser, "qa@visualguard.local");
  await openContactMobile(qa);
  await qa.getByTestId("assignee").selectOption({ label: "Dev Patel (developer)" });
  await expect(qa.getByText("Finding assigned")).toBeVisible();
  await qa.getByTestId("request-fix").click();
  await qa.getByTestId("request-fix-reason").fill("Sticky call CTA covers the submit button on mobile");
  await qa.getByTestId("request-fix-confirm").click();
  await expect(qa.getByText("Fix requested")).toBeVisible();
  await expect(qa.getByTestId("finding-detail")).toContainText("Changes requested");

  const dev = await asUser(browser, "dev@visualguard.local");
  await openContactMobile(dev);
  await expect(dev.getByTestId("approve-change")).toHaveCount(0);
  await expect(dev.getByTestId("mark-ready")).toBeVisible();
  await dev.goto("/reviews?view=mine");
  await expect(dev.getByText(/covers \[data-testid="contact-submit"\]/)).toBeVisible();
});

test("Developer fixes (variant → intentional) and reruns against the same baseline", async ({ browser }) => {
  await setVariant("intentional");
  const dev = await asUser(browser, "dev@visualguard.local");
  await dev.goto(compareRunUrl);
  await dev.getByTestId("rerun-all").click();
  await dev.getByTestId("rerun-all-confirm").click();
  await expect(dev).not.toHaveURL(compareRunUrl);
  await expect(dev).toHaveURL(/\/runs\/[0-9a-f-]{36}$/);
  rerunUrl = dev.url();
  await waitForRun(dev);
  await expect(dev.getByText(/rerun of #/)).toBeVisible();
  await expect(dev.getByTestId("cell-/contact-us-mobile")).toContainText("No change");
  await expect(dev.getByTestId("cell-/-desktop")).toContainText(/Changed|Needs review/);
  // old run preserved
  await dev.goto(compareRunUrl);
  await expect(dev.getByText("Release blocked")).toBeVisible();
});

test("QA approves the intentional banner change on each device and promotes baseline v2", async ({ browser }) => {
  const qa = await asUser(browser, "qa@visualguard.local");
  for (const device of ["Desktop", "Tablet", "Mobile"]) {
    await qa.goto(rerunUrl);
    await qa.getByRole("link", { name: `Open comparison for / on ${device}` }).click();
    await qa.getByTestId("approve-change").click();
    await qa.getByTestId("approve-change-reason").fill("New summer banner copy approved by client");
    await qa.getByTestId("approve-change-confirm").click();
    await expect(qa.getByText("Change approved")).toBeVisible();
  }
  await qa.goto(rerunUrl);
  await expect(qa.getByText("Ready to release").first()).toBeVisible();
  await qa.getByTestId("promote-baseline-submit").click();
  await expect(qa.getByText(/Baseline v2 created/)).toBeVisible();
  await qa.screenshot({ path: `${SHOTS}/07-ready-and-promoted.png`, fullPage: true });
  await qa.goto(rerunUrl.replace(/\/runs\/.*/, "") + "/projects");
});

test("Report reflects persisted results and CSV downloads", async ({ browser }) => {
  const pm = await asUser(browser, "pm@visualguard.local");
  await pm.goto(compareRunUrl + "/report");
  await expect(pm.getByText("Release readiness: Blocked")).toBeVisible();
  await expect(pm.getByText("Limitations")).toBeVisible();
  await pm.screenshot({ path: `${SHOTS}/08-report.png`, fullPage: true });
  const res = await pm.request.get(compareRunUrl.replace("/runs/", "/api/runs/") + "/report?format=csv");
  expect(res.status()).toBe(200);
  expect((await res.text()).split("\n")[0]).toContain("diff_state");
});

test("Overview reflects the approved state and baselines history shows v1 and v2", async ({ browser }) => {
  const pm = await asUser(browser, "pm@visualguard.local");
  await pm.goto("/?range=all");
  // Latest run is approved, so there is honestly nothing to recommend and the project is ready.
  await expect(pm.getByTestId("recommendation")).toContainText("nothing to recommend");
  await expect(pm.getByText("Ready to release").first()).toBeVisible();
  await openProject(pm);
  await pm.getByRole("link", { name: "Baselines" }).click();
  await expect(pm.getByRole("heading", { name: /^Version 2/ })).toContainText("Active");
  await expect(pm.getByRole("heading", { name: /^Version 1/ })).toBeVisible();
  await pm.screenshot({ path: `${SHOTS}/10-baselines.png`, fullPage: true });
});
