# Test results (executed)

Run on 2026-12-11 in the build sandbox after the Netlify-only re-architecture: Ubuntu 24.04, Node 22.23.5, pnpm 10.28.0, PostgreSQL 16, Chrome for Testing 158.0.8127.107 for local-mode captures (`CHROMIUM_NO_SANDBOX=true` because the sandbox ran as root), @sparticuz/chromium(-min) 158.0.1 (Chromium 158.0.8127.0) for the serverless path, Netlify CLI 27.27.0. No Redis, S3 or Docker was used.

## Summary

| Layer | Command | Result |
|---|---|---|
| Typecheck (8 packages, strict) | `pnpm -r typecheck` | **8/8 passed** |
| Unit | `pnpm test:unit` | **75 passed**, 0 failed (7 files) |
| Integration (real Chromium + Postgres) | `pnpm test:integration` | **36 passed**, 0 failed (4 files, 61 s) |
| Production build (local, standalone) | `pnpm --filter @sbvg/web build` | **Passed** |
| E2E UI — local mode (standalone server + database-queue worker) | `pnpm test:e2e` | **16 passed**, 0 failed |
| E2E UI — Netlify-style mode (no worker; run page drives `capture-step`; screenshots in Netlify Blobs via the real `@netlify/blobs` client and its local server) | `pnpm test:e2e` with `CAPTURE_MODE=page STORAGE_DRIVER=netlify-blobs` | **16 passed**, 0 failed |
| Netlify build | `netlify build --offline` in `apps/web` (Next.js adapter 5.16.10) | **Passed**; `capture-step.zip` 21.3 MB, Next server handler 28.0 MB |
| Packaged function run | the `capture-step` code from the zip, against a local Blobs server (Chromium served from the deploy store) + Postgres built from the Netlify migration files | forged token → 403; **9/9 captures in one 10–11 s call**; run COMPLETED; 18 objects in the `visualguard-artifacts` Blobs store |

## Not executed (unverified)
- A live deploy on netlify.com: Netlify Database provisioning and migration step (the offline build stops at "Netlify Database setup" because it needs the Netlify API — it did list both migration files), hosted Blobs, the Lambda runtime, cold-start time and real credit usage. For the remaining offline build checks the `@netlify/database` dependency was removed from a throw-away copy.
- Production-like network SSRF tests (DNS rebinding at connect time). No egress proxy is possible on Netlify Functions.
- ESLint (not configured yet).

## Unit (75)
- `visual-engine/compare` (10): identical → exactly 0%; known 10×10 change → 100 px with exact region bounds; two distant clusters → 2 regions; 100×100 vs 100×120 → 2000-px band, denominator 12 000, no rescale; masks exclude exactly the masked pixels from numerator and denominator; overlapping masks use union and clamp; all-masked → `ALL_MASKED` with `changedPercent=null`; width mismatch → `INCOMPATIBLE`; sub-threshold colour noise ignored; tiny change on a critical CTA → `NEEDS_REVIEW`/MEDIUM.
- `visual-engine/dom-analysis` (8): CTA overlap detected with hit-test evidence (CRITICAL); intended overlay excluded; pre-existing labelled (LOW); newly missing required element CRITICAL; horizontal overflow with offenders; broken image + clipped text; aggregated layout shift; mask match warnings.
- `config/url-policy` (32): authorized origin allowed; 14 rejected URL forms (non-http schemes, http, credentials, IPv4/decimal/hex/IPv6/IPv4-mapped literals, metadata IP, localhost, `.internal`, unauthorized origin); 12 private/reserved resolution targets rejected (10/8, 192.168/16, 172.16/12, 127/8, 169.254/16, ::1, fc00::/7, fe80::/10, ::ffff:10.x, 100.64/10, 0.0.0.0, multicast); any-private-address rejection; public address classification; fixture exception only when enabled and only for fixture hosts; `fixtureAllowed` false outside development; app refuses `ALLOW_LOCAL_FIXTURE` and weak secrets in production/staging.
- `contracts/readiness` (8): failed capture never READY; NO_BASELINE/INCOMPATIBLE incomplete; BLOCKED → PENDING_REVIEW → READY progression; pre-existing does not block; in-progress state; failed capture not promotable; unapproved findings block promotion; role matrix.
- `storage` (6): local immutable put (overwrite refused); traversal keys rejected; tenant-scoped keys; Netlify Blobs driver writes with `onlyIfNew`, round-trips bytes, refuses overwrite, deletes, handles pooled Buffers; HMAC URLs reject tampering, other resources, other scopes, other secrets and expiry.
- `config/env` (6): local defaults; Netlify defaults (NETLIFY_DB_URL, site URL, Blobs, serverless Chromium, page mode, 25 s capture timeout); explicit values win; unsafe production configs refused (weak secret, fixture, local storage on Netlify); fixture never allowed in production; NETLIFY=true auto-detection.
- `worker/redaction` (5): URL credential/query stripping; bearer/api key/token/password/email redaction; length cap; fingerprint stability and invalidation rules; browser selection per target.

## Integration (36)
`apps/worker/test/integration/capture.test.ts` — real Chromium against the fixture (10):
deterministic stable full-page capture with identical repeat (0 changed px, same fingerprint); mobile CTA overlap detected via hit-test (CRITICAL, evidence names `call-cta`); no overlap on desktop; ignore-overlap selector excludes it; HTTP 500 → `HTTP_ERROR` failure; rotating ticker → unstable, masked → stable; taller page → band without rescale; removed required CTA → CRITICAL; unauthorized origin, redirect to `127.0.0.1:6379`, metadata/private/unauthorized subresources and WebSocket blocked; zero browser contexts left open.

`apps/web/test/integration/workflow.test.ts` — services + worker processor + Postgres + Chromium (15):
9-capture baseline; comparison refused before approval; developer cannot approve, two concurrent approvals → exactly one succeeds and one gets 409; failed captures (HTTP 500 ×3) cannot become baseline items; broken candidate → contact/mobile NEEDS_REVIEW with CRITICAL hit-test finding, `/projects` CRITICAL missing CTA on all devices, desktop home changed, mobile home unchanged, readiness BLOCKED; dashboard recommendation from the top real finding; roles + tenant isolation (dev approve 403, viewer run 403, outsider 404 on run/comparison/project/finding/artifact, Super Admin 404 on other org); signed URLs valid for members and tamper/expiry-proof; assign → request changes (reason required) → comment → mark ready, separation of duties (QA who marked ready cannot approve); rerun against same baseline with parent link, old run preserved, intentional change approved → READY; promotion v2 (dev 403, blocked result 409, stale expected version 409, v1 untouched, activate/revert audited); post-promotion comparison all NO_CHANGE/READY; report + CSV row counts and values match DB, share link hides internal notes, bad token rejected; new device → NO_BASELINE, changed capture settings → INCOMPATIBLE (INCOMPLETE readiness); cancellation leaves all jobs CANCELED and run CANCELED; concurrent duplicate processing → one `succeeded`, one `skipped`, single artifact. All captures here are drained by three concurrent database-queue drainers.

`apps/web/test/integration/netlify.test.ts` — the Netlify path (9): Netlify migration files are in sync with Drizzle and match `<number>_<slug>`; a schema built **only** from them has every table (no outbox); Netlify env defaults; `capture-step` rejects GET, malformed JSON, forged/cross-run/other-secret/expired/non-UUID tokens without processing anything; with a 12 s budget the run completes over several calls, never starting a capture it cannot finish, all evidence in (stand-in) Blobs with valid PNG bytes, finished run returns immediately, function activity recorded; two concurrent lanes process every capture exactly once (attempts = 1); a capture left RUNNING by a killed invocation is recovered and succeeds on attempt 2; browser start failure → call stops with `retryAfterMs`, job requeued, FAILED after 3 attempts, run completes (non-pass); `/setup` locked in production without `SETUP_TOKEN`, wrong token 403, weak password 400, two simultaneous setups → exactly one Super Admin, then closed (409) and the admin can sign in.

`apps/worker/test/integration/chromium-pack.test.ts` — Netlify cold start (2): browser files streamed from a deploy-store stand-in to /tmp exactly once (warm instance fetches nothing), `@sparticuz/chromium-min` launches Chromium 158 and renders a page (cold start 2.5 s here); a missing file fails with a clear message and leaves no partial directory.

## E2E (16) — `tests/e2e`
Desktop (14): wrong password error + keyboard login; PM captures 3×3 baseline via UI and it completes (worker in local mode, the open run page driving `/api/capture-step` in page mode); QA approves v1; developer runs comparison on the broken variant → "Release blocked", correct matrix chips, overview recommendation text *"Fix the element covering [data-testid="contact-submit"] on Demo Realty website /contact-us (Mobile) before release."*; compare workspace shows diff %, hit-test evidence, keyboard mode switching, keyboard slider, region navigation; QA assigns + requests fix, developer sees no approve button and finds the item in the inbox; developer reruns after fix, contact mobile clean, home changed, old run still blocked; QA approves 3 intentional changes → Ready → promotes v2; report + CSV; overview shows Ready with no fabricated recommendation, baselines page lists v2 (Active) and v1. Security: unauthenticated API 401; cross-origin login 403; outsider 404 on project/run/artifact, forged signed URL 404; viewer run creation 403; developer blocked from project creation (403 page).
Mobile (2): drawer navigation and stacked compare workspace with no horizontal overflow at 390 px; **no horizontal overflow at 360 px on 19 pages** (overview, projects, reviews, audit, settings, system, project overview, baselines, run setup, 6 configuration tabs, run, report, compare).

## Issues found and fixed during testing
- Concurrent baseline approval produced a raw unique-violation (500) instead of a 409 → added a project row lock before compare-and-swap.
- Turbopack could not resolve `.js` specifiers to `.ts` in workspace packages → switched packages to extensionless relative imports.
- A function prop (`redirectTo`) was passed from a Server Component to a Client Component → replaced with a serialisable `{prefix, path}` option.
- `next start` forces `NODE_ENV=production`, which correctly refused the fixture → introduced `APP_ENV` for deployment safety rules.
- Mobile overflow on overview/settings (grid items grew to a 640-px table's min-content width) — the first E2E check was too lenient under mobile emulation; fixed the CSS (`min-w-0`, `minmax(0,1fr)`) and tightened the test to compare against the configured viewport.
- Compare header sticky on mobile and wrong fit scale for stacked panes → sticky only on large screens; full-width fit when stacked.
- Netlify re-architecture: the function bundle was 98 MB zipped (serverless Chromium inside; Netlify's limit is 50 MB) → browser moved to deploy Blobs + `chromium-min`; Netlify's packager left the TypeScript workspace packages unbundled → function pre-bundled with esbuild; it also traced the full Chromium package through a computed import → the full package is now referenced only from a module outside the function graph. Result 21.3 MB.
- A browser start failure made a drain call burn all 3 attempts within milliseconds → the call now stops after an infrastructure error and the caller backs off.
- The overview recommendation depended on which capture finished first when an obstruction and a missing element had equal priority (E2E failed once in worker mode) → distinct priorities and a stable route/device/id tie-break.
- The standalone build missed `playwright-core` data files for local page mode → explicit file-tracing include.

## Reproduce
```bash
pnpm install
# Postgres with databases visualguard + visualguard_test (docker compose up -d, or a local install)
export CHROMIUM_EXECUTABLE_PATH=/path/to/chrome   # or: pnpm --filter @sbvg/worker exec playwright-core install chromium
pnpm -r typecheck && pnpm test:unit && pnpm test:integration && pnpm --filter @sbvg/web build
pnpm db:reset            # fresh DEMO seed (dev only)
# start fixture, worker, web (see README), then:
pnpm test:e2e
```
