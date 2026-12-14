# Security model

## Threats considered

| Threat | Mitigations in code | Status |
|---|---|---|
| SSRF via user-supplied URLs (private IPs, metadata, internal services) | `packages/config/url-policy.ts`: http(s) only; HTTPS required except dev fixture hosts; credentials in URL rejected; IP literals (incl. decimal/hex/IPv6/IPv4-mapped encodings normalised by the WHATWG URL parser) rejected; `localhost`, `*.local`, `*.internal`, metadata hostnames rejected; single-label hosts rejected; exact authorized-origin allowlist; DNS resolution with **every** address required to be public unicast | ✅ unit-tested (32 cases) |
| Redirect / subresource SSRF | Worker routes **every** request through the policy; requests are fetched with `maxRedirects: 0` and each `Location` is checked before the browser follows it; blocked requests recorded (redacted) | ✅ real-browser test (redirect to 127.0.0.1:6379, metadata IP, unauthorized host, WebSocket) |
| DNS rebinding | App-level DNS check is time-of-check only | ⚠️ **Requires an egress proxy/firewall** (below) |
| WebSockets, service workers, downloads, popups, dialogs | `routeWebSocket` closes all; `serviceWorkers:'block'`; `acceptDownloads:false`; popups closed; dialogs dismissed | ✅ (WebSocket tested) |
| Fixture exception abused in production | `ALLOW_LOCAL_FIXTURE` throws at startup when `APP_ENV` is production/staging; fixture server refuses to start there; `fixtureAllowed()` double-checks at use sites | ✅ unit-tested |
| Cross-tenant data access | Every service resolves objects through `requireProject/requireRun/requireFinding` scoped by org + membership; non-members get 404 | ✅ integration + E2E |
| Privilege escalation | Server-side permission matrix (`contracts/permissions.ts`); developers cannot approve or promote; separation of duties blocks self-approval of findings you marked ready or are assigned to | ✅ |
| Super Admin over-reach | No implicit project/screenshot access; explicit, reasoned, audited support access | ✅ (denial tested) |
| CSRF | All mutations require same-origin `Origin`/`Referer`; cookies `SameSite=Lax` | ✅ E2E |
| Session theft / brute force | Hashed tokens, httpOnly, `__Host-` + Secure behind HTTPS, idle + absolute expiry, Argon2id, lockout, IP rate limit on login (10/min) | ✅ partially tested |
| Concurrent baseline corruption | Row lock + compare-and-swap on active version; immutable versions/items/artifacts; storage refuses overwrite | ✅ |
| Artifact leakage | Private storage, tenant-scoped keys, short-lived HMAC URLs issued after authorization, `nosniff`, no public bucket policy | ✅ (signature tamper/expiry tested) |
| Secret / PII leakage | Queue payloads contain IDs only; console errors and URLs redacted (tokens, keys, passwords, emails, query strings); DOM collector never reads input values and caps text at 80 chars; no credentials in logs | ✅ unit-tested |
| CSV formula injection | Cells starting with `= + - @` are prefixed | ✅ |
| Clickjacking / XSS hardening | CSP (`frame-ancestors 'none'`, `object-src 'none'`), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, HSTS in production | 🟡 headers set; CSP allows `'unsafe-inline'` scripts (Next.js hydration) — nonce-based CSP is a follow-up |

## Required production network controls (not yet verified)

Application checks are defence in depth. Before accepting arbitrary customer URLs:

1. Run the worker on a **separate capture network** whose only route out is an **egress proxy** (`CAPTURE_EGRESS_PROXY`, e.g. Squid/Envoy) that resolves DNS itself and denies RFC 1918, loopback, link-local (169.254.0.0/16, fe80::/10), CGNAT (100.64.0.0/10), ULA (fc00::/7), multicast, reserved ranges and cloud metadata endpoints. This defeats DNS rebinding because the connect-time address is checked.
2. Firewall the worker host so the browser process cannot reach the database or other internal services directly.
3. Run Chromium **with its sandbox** as a non-root user (Playwright image `pwuser`), `no-new-privileges`, memory/PID limits, no host mounts, no secrets in the browser context. Never set `CHROMIUM_NO_SANDBOX` in production.
4. Never disable TLS verification (the code never does).
5. Keep private/VPN-only sites on a **dedicated allowlisted runner** network — never mixed with public jobs (Phase 2).

## Data handling

- Non-baseline screenshots expire after `RETENTION_DAYS` (default 90; per-org value stored); baseline evidence is retained until archived; `legal_hold` blocks deletion.
- Integration secrets are stored only as references (`integration_secret_refs`); no plaintext credentials are persisted. Authenticated capture is Phase 2.
- Share links expose a read-only report without internal notes or review reasons; creation is audited; tokens are hashed.
- Do not capture admin areas or pages with live personal data without explicit authorization and masking.

## Audited events

Login, invites, project/page/environment/device/settings/mask/required/member changes, support access, run create/cancel, every review action, assignment, severity override, baseline approve/promote/activate, report sharing.

## Reporting a vulnerability

Contact the platform owner privately; do not open public issues for security problems.

## Netlify deployment

* Screenshots live in a private Netlify Blobs store and are only streamed through the app after authorization (15-minute HMAC URLs). There are no public blob URLs.
* `capture-step` accepts only a POST with an HMAC token bound to one run (scope `drive`, 6-hour expiry). It can only process captures that an authorized user already queued; forged, expired, cross-run and malformed tokens get 403 (tested).
* `/setup` creates the first Super Admin only while no user exists, requires `SETUP_TOKEN` in production (timing-safe compare), is rate-limited, and is serialized with a database advisory lock so two simultaneous attempts cannot both succeed (tested).
* **Residual risk:** an egress proxy / separate capture network cannot be configured for Netlify Functions. The application URL policy (scheme/port/origin allow-list, private/loopback/link-local/metadata IP blocking, per-request and per-redirect re-checks, WebSocket blocking) is the only layer. DNS rebinding between the check and the connection is not prevented at network level. Mitigation: only add sites you are authorized to test, keep the project allow-lists tight, and review the audit log.
