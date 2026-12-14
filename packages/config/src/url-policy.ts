import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

/**
 * Application-level SSRF policy. This is defence in depth only: production deployments MUST
 * also run the capture worker behind an egress proxy/firewall that blocks private ranges and
 * metadata endpoints, because a DNS pre-check alone cannot stop DNS rebinding.
 */
export interface UrlPolicy {
  /** Exact origins (scheme://host[:port]) the project is authorized to capture. */
  allowedOrigins: string[];
  /** Additional origins allowed for subresources (CDNs, fonts) — configured explicitly. */
  assetOrigins?: string[];
  /** Development-only exception for the bundled fixture site. Never true in production. */
  allowLocalFixture: boolean;
  /** host:port entries that the fixture exception applies to. */
  fixtureHosts: string[];
}

export type UrlCheck = { ok: true; url: URL; addresses: string[]; fixture: boolean } | { ok: false; reason: string };

export type Resolver = (hostname: string) => Promise<string[]>;

export const defaultResolver: Resolver = async (hostname) => {
  const res = await lookup(hostname, { all: true, verbatim: true });
  return res.map((r) => r.address);
};

const BLOCKED_HOSTNAMES = [/^localhost$/i, /\.localhost$/i, /\.local$/i, /\.internal$/i, /^metadata$/i, /^metadata\.google\.internal$/i];

export function isPublicAddress(addr: string): boolean {
  if (!ipaddr.isValid(addr)) return false;
  let parsed = ipaddr.parse(addr);
  if (parsed.kind() === "ipv6") {
    const v6 = parsed as ipaddr.IPv6;
    if (v6.isIPv4MappedAddress()) parsed = v6.toIPv4Address();
  }
  const range = parsed.range();
  return range === "unicast";
}

export function normalizeOrigin(input: string): string | null {
  try {
    const u = new URL(input);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.origin.toLowerCase();
  } catch {
    return null;
  }
}

function isFixtureHost(u: URL, policy: UrlPolicy): boolean {
  if (!policy.allowLocalFixture) return false;
  const hostPort = `${u.hostname.toLowerCase()}:${u.port || (u.protocol === "https:" ? "443" : "80")}`;
  return policy.fixtureHosts.map((h) => h.toLowerCase()).includes(hostPort);
}

/** Static checks that need no network (scheme, credentials, IP literals, host patterns, origin allowlist). */
export function checkUrlStatic(raw: string, policy: UrlPolicy, opts: { requireAllowedOrigin?: boolean } = {}): UrlCheck {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, reason: "Invalid URL" };
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, reason: `Scheme ${u.protocol} is not allowed` };
  if (u.username || u.password) return { ok: false, reason: "Credentials in URLs are not allowed" };
  const fixture = isFixtureHost(u, policy);
  if (u.protocol === "http:" && !fixture) return { ok: false, reason: "Only HTTPS origins are allowed" };
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!fixture) {
    if (isIP(host)) return { ok: false, reason: "IP address literals are not allowed" };
    if (BLOCKED_HOSTNAMES.some((r) => r.test(host))) return { ok: false, reason: `Hostname ${host} is not allowed` };
    if (!host.includes(".")) return { ok: false, reason: "Single-label hostnames are not allowed" };
  }
  if (opts.requireAllowedOrigin !== false) {
    const allowed = new Set([...policy.allowedOrigins, ...(policy.assetOrigins ?? [])].map((o) => normalizeOrigin(o)).filter(Boolean));
    if (!allowed.has(u.origin.toLowerCase())) return { ok: false, reason: `Origin ${u.origin} is not authorized for this project` };
  }
  return { ok: true, url: u, addresses: [], fixture };
}

/** Full check including DNS resolution: every resolved address must be public unicast. */
export async function checkUrl(raw: string, policy: UrlPolicy, resolver: Resolver = defaultResolver): Promise<UrlCheck> {
  const s = checkUrlStatic(raw, policy);
  if (!s.ok) return s;
  if (s.fixture) return s;
  let addresses: string[];
  try {
    addresses = await resolver(s.url.hostname);
  } catch {
    return { ok: false, reason: `DNS resolution failed for ${s.url.hostname}` };
  }
  if (!addresses.length) return { ok: false, reason: "Hostname did not resolve" };
  const bad = addresses.find((a) => !isPublicAddress(a));
  if (bad) return { ok: false, reason: `Hostname resolves to a non-public address (${bad})` };
  return { ...s, addresses };
}
