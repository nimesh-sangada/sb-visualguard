import { describe, expect, it } from "vitest";
import { DEFAULT_CAPTURE_SETTINGS } from "@sbvg/contracts";
import { captureFingerprintData, fingerprintOf, redactText, redactUrl } from "../../src/capture";
import { browserOptionsFromEnv } from "../../src/browser";

describe("redaction (no secret leakage into stored evidence/logs)", () => {
  it("strips credentials, query strings and fragments from URLs", () => {
    expect(redactUrl("https://user:pass@demo.example/path?token=abc&x=1#frag")).toBe("https://demo.example/path?[redacted]");
    expect(redactUrl("https://demo.example/a")).toBe("https://demo.example/a");
  });
  it("redacts bearer tokens, api keys, passwords and emails in console text", () => {
    const out = redactText("Error Bearer abc.def.ghi api_key=SECRET1 token=SECRET2 password=hunter2 contact jane.doe@example.com");
    expect(out).not.toMatch(/SECRET1|SECRET2|hunter2|jane\.doe@example\.com|abc\.def\.ghi/);
    expect(out.match(/\[redacted\]/g)?.length).toBe(5);
  });
  it("caps stored text length", () => {
    expect(redactText("x".repeat(5000)).length).toBe(500);
  });
});

describe("capture fingerprint", () => {
  const req = { url: "https://a.example/", device: { key: "m", width: 390, height: 844, deviceScaleFactor: 1 }, settings: DEFAULT_CAPTURE_SETTINGS, maskSelectors: [], requiredSelectors: [], policy: { allowedOrigins: [], allowLocalFixture: false, fixtureHosts: [] }, timeoutMs: 1000 };
  it("is stable for identical settings and changes when capture-affecting settings change", () => {
    const a = fingerprintOf(captureFingerprintData("158.0", req));
    expect(fingerprintOf(captureFingerprintData("158.0", req))).toBe(a);
    expect(fingerprintOf(captureFingerprintData("159.0", req))).not.toBe(a);
    expect(fingerprintOf(captureFingerprintData("158.0", { ...req, settings: { ...req.settings, lazyScroll: false } }))).not.toBe(a);
    expect(fingerprintOf(captureFingerprintData("158.0", { ...req, device: { ...req.device, width: 391 } }))).not.toBe(a);
    // Comparison-only policy (thresholds) does not invalidate captures
    expect(fingerprintOf(captureFingerprintData("158.0", { ...req, settings: { ...req.settings, reviewAbovePercent: 5 } }))).toBe(a);
  });
});

describe("browser selection", () => {
  it("uses serverless Chromium on Netlify and installed Chrome locally", () => {
    expect(browserOptionsFromEnv({ DEPLOY_TARGET: "netlify" }).mode).toBe("serverless");
    expect(browserOptionsFromEnv({}).mode).toBe("installed");
    expect(browserOptionsFromEnv({ DEPLOY_TARGET: "netlify", CAPTURE_BROWSER: "installed" }).mode).toBe("installed");
  });
});
