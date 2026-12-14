# SB VisualGuard — Implementation status

_Last updated: 2026-12-11 · Phase 1 MVP · Netlify-only deployment (no paid third-party services)_

Legend: **✅ Verified** = implemented and exercised by an executed automated test (see `docs/TEST_RESULTS.md`).
**🟡 Implemented, unverified** = code exists but was not executed in the build environment.
**⏳ Pending** = not built yet. **⚠️ Limitation** = known gap or deliberate constraint.

> Runs locally or entirely on Netlify (hosting, Functions, Database, Blobs). A live deploy on netlify.com has **not** been performed from the build environment. Network-level egress control is not available on Netlify Functions (residual SSRF risk documented in `docs/SECURITY.md`); use only with sites you are authorized to test.

## Build environment facts

| Item | Status |
|---|---|
| Node 22.23, pnpm 10.28, Postgres 16, Chrome for Testing 158 (system), @sparticuz/chromium 158 (serverless) | Used for all verification |
| Netlify CLI 27.27 (`netlify build --offline`) | Used to build the site and package functions exactly as Netlify does; deploy itself not possible offline |
| Netlify Blobs | Real `@netlify/blobs` client against its local `BlobsServer` (no access to Netlify's hosted service) |
| Netlify Database | Not reachable offline → schema verified by applying the Netlify migration files to Postgres 16 |
| `binaries.prisma.sh`, `cdn.playwright.dev` | **Blocked** by network policy → see ADR-001 (Drizzle) and system Chrome via `CHROMIUM_EXECUTABLE_PATH` |

## Phase 1 checklist

### Capture engine (apps/worker)
| Feature | Status |
|---|---|
| Real Playwright Chromium capture, isolated context per page/device, closed in `finally` | ✅ |
| Pinned locale/timezone/colour scheme/reduced motion/DSF 1, PNG, animation freeze, caret hidden | ✅ |
| DOMContentLoaded + readiness selector + fonts + image load (not networkidle) | ✅ |
| Bounded lazy-load scroll, restore to top | ✅ |
| HTTP status validation (5xx → explicit `HTTP_ERROR` failure) | ✅ |
| Oversize pages → explicit `OVERSIZE` failure (no truncation) | 🟡 (code path; no oversize fixture test) |
| Stability check (repeat screenshots, masks excluded) → `UNSTABLE` | ✅ |
| Capture fingerprint; mismatch → `INCOMPATIBLE` | ✅ |
| DOM evidence collector (bounded, no input values) incl. hit-testing | ✅ |
| Consent click only for configured selector | 🟡 |
| Popups closed, dialogs dismissed, downloads disabled, service workers blocked, WebSockets blocked | ✅ (WebSocket/redirect/subresource blocking tested) |
| Console errors & URLs redacted | ✅ (unit) |
| Cooperative cancellation between steps | ✅ (queued); 🟡 (mid-capture checkpoint) |

### Comparison & layout analysis (packages/visual-engine)
| Feature | Status |
|---|---|
| pixelmatch on real buffers, threshold 0.1 (colour distance), AA excluded | ✅ |
| `changed / comparable(unmasked) × 100`, raw counts persisted | ✅ |
| Unequal heights: common canvas, added/removed band counted, no rescale | ✅ |
| Width mismatch → `INCOMPATIBLE` (never stretched) | ✅ |
| Mask union on both images, excluded from denominator; all-masked → `ALL_MASKED` (non-pass) | ✅ |
| Missing/unexpected mask match warnings | ✅ |
| Region clustering (tile connected components + gap merge), exact bounds | ✅ |
| Diff PNG + thumbnails; algorithm version/config stored | ✅ |
| Rules: required element missing, element obstructed (hit-test), horizontal overflow, off-screen critical, broken image, text overflow, layout shift | ✅ (unit + real-browser for overlap/required/overflow paths) |
| Pre-existing issues labelled separately (vs baseline) | ✅ |
| Intended overlays excluded via ignore-overlap selectors | ✅ |
| Small change touching a critical element → review required | ✅ |
| Severity model, separate axes (capture / diff / severity / review / readiness) | ✅ |
| Reviewer severity override with reason | 🟡 (API + UI; no automated test) |

### Platform (apps/web, packages/db)
| Feature | Status |
|---|---|
| DB-backed sessions (Argon2id), lockout after 5 failures, idle/absolute expiry | ✅ (login/lockout path partly; lockout not separately tested) |
| Invite-based membership (token hashed, one-time, 7-day expiry) | 🟡 (API + UI; no automated test) |
| RBAC on every service call (404 for non-members, 403 for missing permission) | ✅ |
| Tenant isolation (projects, runs, comparisons, findings, artifacts) | ✅ |
| Super Admin needs explicit audited support access (no blanket screenshot access) | ✅ (denied path) / 🟡 (join UI) |
| CSRF origin check on all mutations; per-instance rate limiting | ✅ |
| Projects: create wizard, pages, environments, devices, capture profile revisions, masks, required elements, members | ✅ (via services/E2E for core; some forms only manually exercised) |
| Run creation with immutable config snapshot; queued capture_jobs rows are the queue (no Redis/outbox) | ✅ |
| Database-queue drainers: local polling worker and Netlify `capture-step` function; concurrent drainers never double-process | ✅ (integration + E2E in both modes) |
| Page-driven captures on Netlify (signed per-run token, time budget per call, 2 lanes, back-off on errors) | ✅ (integration + E2E in page mode) |
| Quotas (daily captures, pages per project) | 🟡 |
| Baseline capture → explicit approval (failed/unstable excluded) | ✅ |
| Comparison against active baseline; cross-environment by route key | ✅ (same env) / 🟡 (UAT vs prod) |
| Review workflow: assign, comment, request changes, mark ready, approve, resolve, reopen, separation of duties, optimistic row versions | ✅ |
| Rerun as new immutable run (failed or all) against the same baseline | ✅ |
| Explicit promotion → immutable baseline version, CAS on active pointer, concurrency conflict 409 | ✅ |
| Activate older version (pointer revert, audited) | ✅ |
| Release readiness derived from policy (never “job finished”) | ✅ |
| Printable HTML report, CSV (formula-injection safe), expiring private share links | ✅ |
| Audit log for decisions, config, baselines, support access | ✅ |
| Worker heartbeat / function activity record, health/readiness endpoints, structured JSON logs with correlation IDs | ✅ |
| Stale RUNNING job recovery (function killed mid-capture), bounded retries with back-off → FAILED | ✅ |
| Retention sweeper (non-baseline artifacts, legal hold respected; hourly locally, opportunistic on Netlify) | 🟡 |
| First-run `/setup` (SETUP_TOKEN, closes after first account, race-safe) | ✅ (integration) / 🟡 (UI form manual) |

### UI
| Screen | Status |
|---|---|
| Login, invite acceptance, 403/404/error/loading states | ✅ login; 🟡 invite |
| Overview with 7/30/90/all filter, DB-only counters, deterministic recommendation, DEMO labelling | ✅ |
| Projects list/search/filter, create wizard with validation | ✅ list; 🟡 wizard (manual) |
| Project overview (4-step workflow), run history | ✅ |
| Configuration tabs (pages, environments, devices, capture, rules, members, schedule placeholder) | ✅ renders; 🟡 each form |
| Run setup (count summary, baseline version, release details) | ✅ |
| Run details: live polling progress, matrix, device/status filters, rerun, cancel, approve/promote panels | ✅ |
| Compare workspace: side-by-side/slider/diff/baseline/current, synced zoom/pan/scroll, keyboard shortcuts, region navigation, mask & evidence overlays, findings panel, assign/comment/decide, full screen | ✅ |
| Review inbox, baselines history, reports, audit, workers & storage, org settings/invites | ✅ render / 🟡 some actions |
| Responsive: collapsible sidebar, mobile drawer, no horizontal overflow at 360/390px on 19 pages | ✅ |
| Command search (Ctrl/⌘+K) | 🟡 |

### Infrastructure & docs
| Item | Status |
|---|---|
| pnpm workspace, pinned versions, lockfile, strict TypeScript | ✅ |
| Drizzle schema + SQL migration + idempotent DEMO seed (env passwords) | ✅ |
| Next.js standalone build boots and serves (local production mode) | ✅ |
| Netlify build with the Netlify CLI (Next.js adapter 5.16.10, function packaging, Blobs staging) | ✅ offline build |
| `capture-step` function bundle size | ✅ 21.3 MB zipped (limit 50 MB); browser loaded from deploy Blobs |
| The packaged function itself, run against a local Netlify Blobs server + Postgres: 9/9 captures, 18 objects in Blobs | ✅ |
| Netlify Blobs storage driver (`onlyIfNew` immutability) | ✅ contract test + E2E via real client/local server; 🟡 hosted service |
| Netlify Database migrations (`apps/web/netlify/database/migrations`, kept in sync with Drizzle) | ✅ applied to Postgres in tests; 🟡 Netlify provisioning |
| Live deploy on netlify.com (DB provisioning, Lambda runtime, cold start, credits) | 🟡 **not performed** |
| Paid-service infrastructure (Redis/BullMQ, S3/R2, Docker production images, Render/Oracle/DigitalOcean guides) | Removed |
| ESLint | ⏳ (`lint` currently runs strict `tsc`) |
| Docs: README, ARCHITECTURE, SECURITY, DEPLOYMENT, USER_GUIDE, TEST_RESULTS, IMPLEMENTATION_PLAN | ✅ written |

## Deviations from the specification (documented decisions)
1. **Drizzle ORM instead of Prisma** (ADR-001): Prisma needs engine binaries from a host blocked here, so migrations could not be generated or verified. Drizzle gives typed schema, FKs, indexes, SQL migrations and transactions with no binary download. Switching back is possible but would need re-verification.
2. **Custom DB sessions instead of Auth.js** (ADR-002): revocable server sessions with Argon2id, hashed tokens and invite flow are simpler to audit and test than Auth.js credentials mode (which forces JWT sessions).
3. **Database queue instead of Redis/BullMQ, page-driven captures on Netlify** (ADR-003, ADR-009): required to run on Netlify alone without paid services. Trade-off: no captures while no run page is open on Netlify.
4. **`APP_ENV` separate from `NODE_ENV`** (ADR-005): safety rules (fixture ban, secret length) key off the deployment environment, so a production *build* can still run the labelled local demo.
5. **shadcn/ui-style components hand-written** (the shadcn CLI registry was not used), Tailwind v4.

## Known limitations
- On Netlify, captures only progress while someone has the run page open (Free plan: no always-on compute or Background Functions). Interrupted captures resume when the page is reopened.
- Netlify Free: 300 credits/month; when exhausted **all projects pause** until the next cycle. Deploys cost 15 credits; function time 10 credits per GB-hour; Database ~10 credits per active hour; bandwidth 20 credits/GB (see `docs/NETLIFY_DEPLOYMENT.md`).
- Each function call is limited to 60 s and 1024 MB; very heavy or very tall pages can fail (reported as **Failed**, never as a pass).
- Application-level SSRF checks + Playwright request interception are the only layer on Netlify; DNS rebinding is not prevented at network level (no egress proxy possible on Netlify Functions).
- In this sandbox the installed Chrome ran with `--no-sandbox` (root user); the serverless Chromium always runs with its Lambda flags.
- Rate limiting is in-memory per web instance.
- Single active organization per session (no org switcher yet).
- No email delivery: invite links are shown to the inviting Super Admin.
- Branding/limits are stored per org but have no edit UI yet.
- Phase 2 items (schedules, webhooks/CI gate, notifications, sitemap import, multi-browser, private runners, authenticated capture, PDF export) are not implemented; the schedules endpoint returns 501.

## Next milestones
1. First live Netlify deploy: confirm Database provisioning, Blobs, cold-start time and real credit usage; add a CI pipeline running the three test layers.
2. Production-like SSRF tests (redirect, rebinding, IPv6) against the function runtime.
3. ESLint, invite/lockout/quota/override tests.
4. Phase 2: schedules, signed deploy webhook + CI release gate (PASS/FAIL/INCOMPLETE), email/Google Chat notifications, sitemap import.
