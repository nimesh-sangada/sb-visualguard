import { createHash } from "node:crypto";
import type { Browser, BrowserContext, Page, Route } from "playwright-core";
import { checkUrl, checkUrlStatic, type Resolver, type UrlPolicy, defaultResolver } from "@sbvg/config/url-policy";
import type { CaptureSettings } from "@sbvg/contracts";
import { buildCollectorExpression, compareImages, decodePng, DEFAULT_CRITICAL_SELECTORS, sha256, type DomSnapshot, COLLECTOR_VERSION } from "@sbvg/visual-engine";

export const CAPTURE_ENGINE_VERSION = "sbvg-capture/1.0.0";
export const MAX_TOTAL_PIXELS = 40_000_000;

export interface CaptureRequest {
  url: string;
  device: { key: string; width: number; height: number; deviceScaleFactor: number };
  settings: CaptureSettings;
  maskSelectors: string[];
  requiredSelectors: string[];
  policy: UrlPolicy;
  timeoutMs: number;
  resolver?: Resolver;
  /** Cooperative cancellation: checked between steps. */
  isCanceled?: () => Promise<boolean>;
}

export type CaptureErrorCode =
  | "BLOCKED_BY_POLICY"
  | "NAVIGATION_FAILED"
  | "HTTP_ERROR"
  | "READINESS_TIMEOUT"
  | "OVERSIZE"
  | "TIMEOUT"
  | "CANCELED"
  | "INTERNAL";

export interface CaptureEvidence {
  httpStatus: number | null;
  finalUrl: string | null;
  timings: Record<string, number>;
  consoleErrors: string[];
  failedRequests: { url: string; error: string }[];
  blockedRequests: { url: string; reason: string }[];
  fingerprint: string;
  fingerprintData: Record<string, unknown>;
}

export type CaptureResult =
  | ({ ok: true; png: Buffer; width: number; height: number; sha256: string; stable: boolean; stabilityDetail: string; dom: DomSnapshot } & CaptureEvidence)
  | ({ ok: false; code: CaptureErrorCode; message: string } & CaptureEvidence);

class CaptureError extends Error {
  constructor(public code: CaptureErrorCode, message: string) {
    super(message);
  }
}

/** Remove query strings/fragments and anything credential-like before persisting URLs. */
export function redactUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.username = "";
    u.password = "";
    const q = u.search ? "?[redacted]" : "";
    return `${u.origin}${u.pathname}${q}`;
  } catch {
    return raw.slice(0, 64).replace(/[?#].*$/, "") + "…";
  }
}

const SECRETISH = /(bearer\s+[a-z0-9._-]+|api[_-]?key=[^&\s]+|token=[^&\s]+|password=[^&\s]+|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/gi;
export function redactText(s: string): string {
  return s.replace(SECRETISH, "[redacted]").slice(0, 500);
}

const FREEZE_CSS = `*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition-duration:0s!important;transition-delay:0s!important;caret-color:transparent!important;scroll-behavior:auto!important}`;

export function captureFingerprintData(browserVersion: string, req: CaptureRequest): Record<string, unknown> {
  const s = req.settings;
  return {
    engine: CAPTURE_ENGINE_VERSION,
    collector: COLLECTOR_VERSION,
    browser: `chromium/${browserVersion}`,
    platform: `${process.platform}-${process.arch}`,
    viewport: { width: req.device.width, height: req.device.height },
    deviceScaleFactor: req.device.deviceScaleFactor,
    mode: s.captureMode,
    locale: "en-US",
    timezone: "UTC",
    colorScheme: "light",
    reducedMotion: "reduce",
    format: "png",
    capture: { lazyScroll: s.lazyScroll, readinessSelector: s.readinessSelector ?? null, consentSelector: s.consentSelector ?? null, maxPageHeight: s.maxPageHeight },
  };
}

export function fingerprintOf(data: Record<string, unknown>): string {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0, 40);
}

export async function captureOnce(browser: Browser, req: CaptureRequest): Promise<CaptureResult> {
  const t0 = Date.now();
  const deadline = t0 + req.timeoutMs;
  const remaining = () => Math.max(1000, deadline - Date.now());
  const timings: Record<string, number> = {};
  const consoleErrors: string[] = [];
  const failedRequests: { url: string; error: string }[] = [];
  const blockedRequests: { url: string; reason: string }[] = [];
  const fingerprintData = captureFingerprintData(browser.version(), req);
  const fingerprint = fingerprintOf(fingerprintData);
  const resolver = req.resolver ?? defaultResolver;
  const dnsCache = new Map<string, Promise<boolean | string>>();
  let mainBlocked: string | null = null;
  let httpStatus: number | null = null;
  let finalUrl: string | null = null;

  const evidence = (): CaptureEvidence => ({
    httpStatus,
    finalUrl: finalUrl ? redactUrl(finalUrl) : null,
    timings: { ...timings, totalMs: Date.now() - t0 },
    consoleErrors: consoleErrors.slice(0, 30),
    failedRequests: failedRequests.slice(0, 30),
    blockedRequests: blockedRequests.slice(0, 50),
    fingerprint,
    fingerprintData,
  });

  // Validate the target before opening anything.
  const pre = await checkUrl(req.url, req.policy, resolver);
  if (!pre.ok) return { ok: false, code: "BLOCKED_BY_POLICY", message: pre.reason, ...evidence() };

  async function allowed(url: string): Promise<true | string> {
    const s = checkUrlStatic(url, req.policy);
    if (!s.ok) return s.reason;
    if (s.fixture) return true;
    const host = s.url.hostname;
    if (!dnsCache.has(host)) dnsCache.set(host, checkUrl(url, req.policy, resolver).then((r) => (r.ok ? true : r.reason)));
    return (await dnsCache.get(host)!) as true | string;
  }

  let context: BrowserContext | null = null;
  try {
    context = await browser.newContext({
      viewport: { width: req.device.width, height: req.device.height },
      deviceScaleFactor: req.device.deviceScaleFactor,
      locale: "en-US",
      timezoneId: "UTC",
      colorScheme: "light",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      acceptDownloads: false,
      ignoreHTTPSErrors: false,
      javaScriptEnabled: true,
    });
    context.setDefaultTimeout(Math.min(req.timeoutMs, 30_000));

    // Every request (including each redirect hop, which we fulfil manually) is checked against policy.
    await context.route("**/*", async (route: Route) => {
      const request = route.request();
      const url = request.url();
      if (url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
      const isMainNav = request.isNavigationRequest() && request.frame() === request.frame().page().mainFrame();
      const verdict = await allowed(url);
      if (verdict !== true) {
        blockedRequests.push({ url: redactUrl(url), reason: verdict });
        if (isMainNav) mainBlocked = verdict;
        return route.abort("blockedbyclient").catch(() => undefined);
      }
      try {
        const resp = await route.fetch({ maxRedirects: 0, timeout: Math.min(remaining(), 20_000) });
        const status = resp.status();
        if (status >= 300 && status < 400) {
          const loc = resp.headers()["location"];
          if (loc) {
            const next = new URL(loc, url).toString();
            const v2 = await allowed(next);
            if (v2 !== true) {
              blockedRequests.push({ url: redactUrl(next), reason: `redirect blocked: ${v2}` });
              if (isMainNav) mainBlocked = `Redirect to disallowed target: ${v2}`;
              return route.abort("blockedbyclient").catch(() => undefined);
            }
          }
        }
        return route.fulfill({ response: resp }).catch(() => undefined);
      } catch (e) {
        failedRequests.push({ url: redactUrl(url), error: redactText(String((e as Error).message ?? e)) });
        return route.abort("failed").catch(() => undefined);
      }
    });
    await context.routeWebSocket(/.*/, (ws) => {
      blockedRequests.push({ url: redactUrl(ws.url()), reason: "WebSockets are blocked during capture" });
      void ws.close({ code: 1008, reason: "blocked" });
    });
    const page: Page = await context.newPage();
    // Popups are never followed; close them immediately.
    page.on("popup", (p) => void p.close().catch(() => undefined));
    page.on("dialog", (d) => void d.dismiss().catch(() => undefined));
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(redactText(m.text()));
    });
    page.on("pageerror", (e) => consoleErrors.push(redactText(`pageerror: ${e.message}`)));
    page.on("requestfailed", (r) => {
      const err = r.failure()?.errorText ?? "failed";
      if (err.includes("BLOCKED_BY_CLIENT")) return;
      failedRequests.push({ url: redactUrl(r.url()), error: err });
    });

    const checkCancel = async () => {
      if (req.isCanceled && (await req.isCanceled())) throw new CaptureError("CANCELED", "Capture canceled");
    };

    // 1. Navigate (DOMContentLoaded + explicit readiness checks; not networkidle).
    let resp;
    try {
      resp = await page.goto(req.url, { waitUntil: "domcontentloaded", timeout: remaining() });
    } catch (e) {
      if (mainBlocked) throw new CaptureError("BLOCKED_BY_POLICY", mainBlocked);
      const msg = String((e as Error).message ?? e);
      throw new CaptureError(msg.includes("Timeout") ? "TIMEOUT" : "NAVIGATION_FAILED", redactText(msg.split("\n")[0] ?? msg));
    }
    timings.navigationMs = Date.now() - t0;
    if (mainBlocked) throw new CaptureError("BLOCKED_BY_POLICY", mainBlocked);
    httpStatus = resp?.status() ?? null;
    finalUrl = page.url();
    if (!resp) throw new CaptureError("NAVIGATION_FAILED", "No response for main document");
    if (httpStatus !== null && httpStatus >= 400) throw new CaptureError("HTTP_ERROR", `Main document returned HTTP ${httpStatus}`);
    const finalCheck = checkUrlStatic(finalUrl, req.policy);
    if (!finalCheck.ok) throw new CaptureError("BLOCKED_BY_POLICY", `Final URL not allowed: ${finalCheck.reason}`);
    await checkCancel();

    await page.waitForLoadState("load", { timeout: Math.min(remaining(), 15_000) }).catch(() => undefined);
    await page.addStyleTag({ content: FREEZE_CSS });

    if (req.settings.readinessSelector) {
      try {
        await page.waitForSelector(req.settings.readinessSelector, { state: "visible", timeout: Math.min(remaining(), 15_000) });
      } catch {
        throw new CaptureError("READINESS_TIMEOUT", `Readiness selector not visible: ${req.settings.readinessSelector}`);
      }
    }
    if (req.settings.consentSelector) {
      // Deterministic consent handling: click only the explicitly configured element, if present.
      const btn = page.locator(req.settings.consentSelector).first();
      if (await btn.isVisible().catch(() => false)) await btn.click({ timeout: 3000 }).catch(() => undefined);
    }
    await page.evaluate("document.fonts ? document.fonts.ready.then(() => true) : true").catch(() => undefined);
    timings.readyMs = Date.now() - t0;

    // 2. Optional bounded lazy-load scroll, then restore to top.
    if (req.settings.lazyScroll && req.settings.captureMode === "fullPage") {
      const steps = (await page.evaluate(
        `(async (o) => { let y = 0, n = 0; const h = () => Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
          while (y < Math.min(h(), o.max) && n < 40) { y += innerHeight; window.scrollTo(0, y); n++; await new Promise(r => setTimeout(r, 60)); }
          window.scrollTo(0, 0); return n; })(${JSON.stringify({ max: req.settings.maxPageHeight })})`,
      )) as number;
      timings.lazyScrollSteps = steps;
    }
    await page
      .waitForFunction("Array.from(document.images).every(i => i.complete)", undefined, { timeout: Math.min(remaining(), 5000) })
      .catch(() => undefined);
    await checkCancel();

    // 3. Size limits — oversize pages are explicit failures, never silently truncated.
    const dims = (await page.evaluate(
      "({ w: Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0), h: Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0) })",
    )) as { w: number; h: number };
    if (req.settings.captureMode === "fullPage") {
      if (dims.h > req.settings.maxPageHeight) {
        throw new CaptureError("OVERSIZE", `Page height ${dims.h}px exceeds the configured maximum of ${req.settings.maxPageHeight}px`);
      }
      if (req.device.width * dims.h * req.device.deviceScaleFactor ** 2 > MAX_TOTAL_PIXELS) {
        throw new CaptureError("OVERSIZE", `Capture would exceed ${MAX_TOTAL_PIXELS} pixels`);
      }
    }

    // 4. DOM evidence (bounded; never input values).
    const dom = (await page.evaluate(
      buildCollectorExpression({
        requiredSelectors: req.requiredSelectors,
        maskSelectors: req.maskSelectors,
        ignoreOverlapSelectors: req.settings.ignoreOverlapSelectors,
        criticalSelectors: [...DEFAULT_CRITICAL_SELECTORS, ...req.settings.criticalSelectors],
        maxElements: 300,
        maxHitTests: 60,
      }),
    )) as DomSnapshot;
    timings.domMs = Date.now() - t0;
    await checkCancel();

    // 5. Screenshots with stability check (masked regions excluded from the stability diff).
    const maskRects = dom.masks.flatMap((m) => m.rects);
    const shoot = () =>
      page.screenshot({ fullPage: req.settings.captureMode === "fullPage", animations: "disabled", caret: "hide", scale: "css", type: "png", timeout: Math.min(remaining(), 30_000) });
    let png = await shoot();
    let stable = true;
    let stabilityDetail = "single capture";
    const checks = Math.max(1, req.settings.stabilityChecks);
    if (checks > 1) {
      stabilityDetail = "identical";
      for (let i = 1; i < checks; i++) {
        await page.waitForTimeout(400);
        const next = await shoot();
        if (sha256(next) !== sha256(png)) {
          const cmp = compareImages(png, next, { masks: maskRects, threshold: req.settings.pixelThreshold });
          if (cmp.kind === "INCOMPATIBLE" || cmp.result.changedPixels > 0) {
            stable = false;
            stabilityDetail =
              cmp.kind === "INCOMPATIBLE" ? `dimensions changed between captures (${cmp.reason})` : `${cmp.result.changedPixels} px changed between consecutive captures`;
            png = next;
            break;
          }
          stabilityDetail = "differences only inside masked regions";
        }
        png = next;
      }
    }
    timings.screenshotMs = Date.now() - t0;

    const meta = decodePng(png);
    return { ok: true, png, width: meta.width, height: meta.height, sha256: sha256(png), stable, stabilityDetail, dom, ...evidence() };
  } catch (e) {
    if (e instanceof CaptureError) return { ok: false, code: e.code, message: e.message, ...evidence() };
    return { ok: false, code: "INTERNAL", message: redactText(String((e as Error)?.message ?? e)), ...evidence() };
  } finally {
    await context?.close().catch(() => undefined);
  }
}
