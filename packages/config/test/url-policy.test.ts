import { describe, expect, it } from "vitest";
import { checkUrl, checkUrlStatic, isPublicAddress, type UrlPolicy } from "../src/url-policy.js";
import { fixtureAllowed, loadEnv } from "../src/index.js";

const policy: UrlPolicy = {
  allowedOrigins: ["https://demo-realty.example"],
  allowLocalFixture: false,
  fixtureHosts: ["localhost:4400", "127.0.0.1:4400"],
};
const publicResolver = async () => ["93.184.216.34"];

describe("SSRF url policy", () => {
  it("allows an authorized https origin that resolves publicly", async () => {
    const r = await checkUrl("https://demo-realty.example/contact-us", policy, publicResolver);
    expect(r.ok).toBe(true);
  });

  it.each([
    ["ftp://demo-realty.example/", "Scheme"],
    ["file:///etc/passwd", "Scheme"],
    ["javascript:alert(1)", "Scheme"],
    ["http://demo-realty.example/", "HTTPS"],
    ["https://user:pw@demo-realty.example/", "Credentials"],
    ["https://127.0.0.1/", "IP address"],
    ["https://2130706433/", "IP address"],
    ["https://0x7f.0.0.1/", "IP address"],
    ["https://[::1]/", "IP address"],
    ["https://[::ffff:169.254.169.254]/", "IP address"],
    ["https://169.254.169.254/latest/meta-data", "IP address"],
    ["https://localhost/", "not allowed"],
    ["https://metadata.google.internal/", "not allowed"],
    ["https://evil.example/", "not authorized"],
  ])("rejects %s", async (url, reason) => {
    const r = await checkUrl(url, policy, publicResolver);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain(reason);
  });

  it.each([["10.0.0.5"], ["192.168.1.1"], ["172.16.0.1"], ["127.0.0.1"], ["169.254.169.254"], ["::1"], ["fc00::1"], ["fe80::1"], ["::ffff:10.0.0.1"], ["100.64.0.1"], ["0.0.0.0"], ["224.0.0.1"]])(
    "rejects hostnames resolving to private/reserved address %s (DNS rebinding precheck)",
    async (addr) => {
      const r = await checkUrl("https://demo-realty.example/", policy, async () => [addr]);
      expect(r.ok).toBe(false);
    },
  );

  it("rejects if ANY resolved address is private", async () => {
    const r = await checkUrl("https://demo-realty.example/", policy, async () => ["93.184.216.34", "10.1.1.1"]);
    expect(r.ok).toBe(false);
  });

  it("classifies public addresses", () => {
    expect(isPublicAddress("8.8.8.8")).toBe(true);
    expect(isPublicAddress("2606:4700:4700::1111")).toBe(true);
    expect(isPublicAddress("::ffff:127.0.0.1")).toBe(false);
  });

  it("fixture exception only applies when explicitly enabled and only to fixture hosts", () => {
    expect(checkUrlStatic("http://localhost:4400/", { ...policy, allowedOrigins: ["http://localhost:4400"] }).ok).toBe(false);
    const dev = { ...policy, allowLocalFixture: true, allowedOrigins: ["http://localhost:4400"] };
    expect(checkUrlStatic("http://localhost:4400/", dev).ok).toBe(true);
    expect(checkUrlStatic("http://localhost:5432/", { ...dev, allowedOrigins: ["http://localhost:5432"] }).ok).toBe(false);
  });

  it("fixtureAllowed is false outside development even if the flag were set", () => {
    const dev = loadEnv({ APP_ENV: "development", ALLOW_LOCAL_FIXTURE: "true" });
    expect(fixtureAllowed(dev)).toBe(true);
    expect(fixtureAllowed({ ...dev, APP_ENV: "production" })).toBe(false);
  });

  it("fixture exception cannot be enabled in production", () => {
    expect(() => loadEnv({ NODE_ENV: "production", ALLOW_LOCAL_FIXTURE: "true", APP_SECRET: "x".repeat(40) })).toThrow(/ALLOW_LOCAL_FIXTURE/);
    expect(() => loadEnv({ NODE_ENV: "production", APP_SECRET: "short-secret-123" })).toThrow(/APP_SECRET/);
    expect(loadEnv({ NODE_ENV: "production", APP_SECRET: "y".repeat(40) }).ALLOW_LOCAL_FIXTURE).toBe(false);
    expect(() => loadEnv({ APP_ENV: "production", NODE_ENV: "development", ALLOW_LOCAL_FIXTURE: "true", APP_SECRET: "x".repeat(40) })).toThrow(/ALLOW_LOCAL_FIXTURE/);
    expect(() => loadEnv({ APP_ENV: "staging", ALLOW_LOCAL_FIXTURE: "1", APP_SECRET: "x".repeat(40) })).toThrow(/ALLOW_LOCAL_FIXTURE/);
  });
});
