import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser } from "playwright-core";
import { DEFAULT_CAPTURE_SETTINGS } from "@sbvg/contracts";
import { analyzeDom, compareImages } from "@sbvg/visual-engine";
import { createFixtureServer } from "../../../fixtures/src/server.js";
import { browserOptionsFromEnv, launchBrowser } from "../../src/browser.js";
import { captureOnce, type CaptureRequest } from "../../src/capture.js";

let server: Server;
let base: string;
let browser: Browser;

async function setVariant(v: string) {
  const r = await fetch(`${base}/__fixture/variant`, { method: "POST", body: JSON.stringify({ variant: v }) });
  expect(r.status).toBe(200);
}

const mobile = { key: "mobile", width: 390, height: 844, deviceScaleFactor: 1 };
const desktop = { key: "desktop", width: 1440, height: 900, deviceScaleFactor: 1 };

function req(path: string, device = mobile, extra: Partial<CaptureRequest> = {}): CaptureRequest {
  const port = new URL(base).port;
  return {
    url: `${base}${path}`,
    device,
    settings: { ...DEFAULT_CAPTURE_SETTINGS, readinessSelector: '[data-testid="site-footer"]' },
    maskSelectors: [],
    requiredSelectors: ['[data-testid="primary-nav"]'],
    policy: { allowedOrigins: [base], allowLocalFixture: true, fixtureHosts: [`127.0.0.1:${port}`] },
    timeoutMs: 45_000,
    ...extra,
  };
}

beforeAll(async () => {
  server = createFixtureServer();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browser = await launchBrowser(browserOptionsFromEnv());
});
afterAll(async () => {
  await browser?.close();
  server?.close();
});

describe("Playwright capture engine (real browser against local fixture)", () => {
  it("captures a deterministic, stable full-page screenshot and identical repeat", async () => {
    await setVariant("good");
    const a = await captureOnce(browser, req("/contact-us"));
    const b = await captureOnce(browser, req("/contact-us"));
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.stable).toBe(true);
    expect(a.width).toBe(390);
    expect(a.height).toBeGreaterThan(844);
    expect(a.httpStatus).toBe(200);
    expect(a.fingerprint).toBe(b.fingerprint);
    const cmp = compareImages(a.png, b.png);
    expect(cmp.kind).toBe("COMPARED");
    if (cmp.kind === "COMPARED") expect(cmp.result.changedPixels).toBe(0);
    expect(a.dom.required[0]!.visibleMatched).toBe(1);
  });

  it("detects the mobile CTA overlapping the submit button with hit-test evidence", async () => {
    await setVariant("good");
    const base1 = await captureOnce(browser, req("/contact-us"));
    await setVariant("broken");
    const cur = await captureOnce(browser, req("/contact-us"));
    expect(base1.ok && cur.ok).toBe(true);
    if (!base1.ok || !cur.ok) return;
    const findings = analyzeDom(cur.dom, base1.dom);
    const overlap = findings.find((f) => f.type === "ELEMENT_OBSTRUCTED" && f.selector === '[data-testid="contact-submit"]');
    expect(overlap, JSON.stringify(findings, null, 1)).toBeDefined();
    expect(overlap!.severity).toBe("CRITICAL");
    expect(JSON.stringify(overlap!.evidence)).toContain("call-cta");
    const cmp = compareImages(base1.png, cur.png);
    expect(cmp.kind === "COMPARED" && cmp.result.changedPixels > 0).toBe(true);
  });

  it("does not flag overlap on desktop where the CTA is hidden", async () => {
    await setVariant("broken");
    const cur = await captureOnce(browser, req("/contact-us", desktop));
    expect(cur.ok).toBe(true);
    if (!cur.ok) return;
    expect(analyzeDom(cur.dom, null).find((f) => f.type === "ELEMENT_OBSTRUCTED")).toBeUndefined();
  });

  it("intended overlay configured as ignore-overlap is excluded", async () => {
    await setVariant("broken");
    const r = req("/contact-us");
    const cur = await captureOnce(browser, { ...r, settings: { ...r.settings, ignoreOverlapSelectors: ['[data-testid="call-cta"]'] } });
    expect(cur.ok).toBe(true);
    if (!cur.ok) return;
    expect(analyzeDom(cur.dom, null).find((f) => f.type === "ELEMENT_OBSTRUCTED")).toBeUndefined();
  });

  it("HTTP failure is an explicit capture failure, never a pass", async () => {
    await setVariant("failure");
    const r = await captureOnce(browser, req("/contact-us"));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("HTTP_ERROR");
      expect(r.httpStatus).toBe(500);
    }
  });

  it("rotating content is detected as unstable; masking it makes the capture stable", async () => {
    await setVariant("unstable");
    const r = await captureOnce(browser, req("/", desktop));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.stable).toBe(false);
    const m = await captureOnce(browser, req("/", desktop, { maskSelectors: ['[data-testid="live-ticker"]'] }));
    expect(m.ok).toBe(true);
    if (m.ok) {
      expect(m.stable).toBe(true);
      expect(m.dom.masks[0]!.rects.length).toBe(1);
    }
  });

  it("taller page produces a different height that is compared without rescaling", async () => {
    await setVariant("good");
    const a = await captureOnce(browser, req("/projects", desktop));
    await setVariant("tall");
    const b = await captureOnce(browser, req("/projects", desktop));
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(b.height).toBeGreaterThan(a.height);
    const cmp = compareImages(a.png, b.png);
    expect(cmp.kind).toBe("COMPARED");
    if (cmp.kind === "COMPARED") {
      expect(cmp.result.dimensionChanged).toBe(true);
      expect(cmp.result.bandChangedPixels).toBeGreaterThan(0);
    }
  });

  it("removed required CTA is reported as a critical finding", async () => {
    await setVariant("good");
    const r0 = req("/projects", desktop, { requiredSelectors: ['[data-testid="projects-cta"]'] });
    const a = await captureOnce(browser, r0);
    await setVariant("broken");
    const b = await captureOnce(browser, r0);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    const f = analyzeDom(b.dom, a.dom).find((x) => x.type === "REQUIRED_ELEMENT_MISSING");
    expect(f?.severity).toBe("CRITICAL");
  });

  it("blocks unauthorized origins, private-IP subresources, redirects and websockets", async () => {
    await setVariant("good");
    // target not authorized
    const r1 = await captureOnce(browser, { ...req("/"), url: "https://evil.example/" });
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.code).toBe("BLOCKED_BY_POLICY");
    // redirect from allowed fixture to a private service
    const r2 = await captureOnce(browser, req("/__fixture/redirect-private"));
    expect(r2.ok).toBe(false);
    if (!r2.ok) {
      expect(r2.code).toBe("BLOCKED_BY_POLICY");
      expect(r2.blockedRequests.some((b) => b.url.includes("127.0.0.1:6379"))).toBe(true);
    }
    // page with subresources pointing at metadata/private/unauthorized hosts
    const r3 = await captureOnce(browser, { ...req("/__fixture/probe"), settings: { ...DEFAULT_CAPTURE_SETTINGS, readinessSelector: '[data-testid="probe"]' } });
    expect(r3.ok).toBe(true);
    const blocked = r3.blockedRequests.map((b) => b.url).join(" ");
    expect(blocked).toContain("169.254.169.254");
    expect(blocked).toContain("127.0.0.1:6379");
    expect(blocked).toContain("evil.example");
  });

  it("closes browser contexts after every capture (no leaked sessions)", async () => {
    await setVariant("good");
    await captureOnce(browser, req("/"));
    await captureOnce(browser, req("/contact-us")).catch(() => undefined);
    expect(browser.contexts().length).toBe(0);
  });
});
