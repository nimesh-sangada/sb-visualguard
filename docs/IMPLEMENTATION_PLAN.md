# Implementation plan

Source of truth: `MASTER_PROMPT.md`. Product/UX references: research doc, diagrams, prototype screenshots.

## Approach
Vertical slices, each tested before moving on, prioritising **baseline → comparison → review** over dashboard polish:

1. **Engine first** — pure visual-engine (diff, masks, heights, regions, DOM rules) with unit tests.
2. **Fixture** — deterministic fictional Demo Realty site with all required variants.
3. **Persistence** — normalized schema, migrations, DEMO seed, immutable storage.
4. **Worker** — real Playwright capture with SSRF policy, stability, fingerprint, DOM evidence; database queue (originally outbox + BullMQ, replaced for the Netlify-only deployment); idempotent processing; comparison + findings; finalization. Real-browser integration tests.
5. **Services** — auth, RBAC/tenancy, runs, review, baselines/promotion, reports, dashboard. Service-level integration test of the whole workflow on Postgres with the real worker processor and Chromium.
6. **HTTP + UI** — route handlers over services; premium responsive UI following the prototype (red accent, step cards, matrix, compare workspace).
7. **E2E** — Playwright UI walkthrough on desktop + mobile against the live stack (web, worker or page-driven captures, fixture).
8. **Infra + docs** — Netlify configuration (functions, Database migrations, Blobs), env template, status and guides.

## Key decisions
See ADR-001…010 in `docs/ARCHITECTURE.md` (Drizzle, DB sessions, database queue, polling, APP_ENV, collector string, fingerprint scope, proxied signed URLs).

## Phased checklist

### Phase 1 — MVP (this delivery)
- [x] Login/sessions, invites, roles, tenant isolation
- [x] Project, pages, environments, devices, capture profile revisions, masks, required elements, members
- [x] Real browser capture worker with queue, progress, cancellation, idempotency
- [x] Baseline capture → explicit approval
- [x] Pixel diff with masks, height bands, regions; DOM rules with evidence
- [x] Review: assign, comment, request changes, mark ready, approve, resolve, separation of duties
- [x] Rerun against the same baseline; explicit promotion with optimistic concurrency
- [x] Reports (HTML/print, CSV, share links), audit log
- [x] Fixture demo, docs, unit/integration/E2E tests
- [ ] First live Netlify deploy (Database provisioning, real Blobs, Lambda cold start, credit usage)
- [ ] ESLint
- [ ] Network-level egress control (not available on Netlify Functions; residual risk documented)

### Phase 2
Schedules (timezone, no overlap), GitHub/CI release gate (PASS/FAIL/INCOMPLETE) + signed deploy webhook (HMAC, replay protection, idempotency), email/Google Chat notifications, sitemap import with preview, multi-browser, private runners, authenticated capture, PDF export, SSE progress.

### Phase 3
Optional AI explanations (provider interface, off by default, no screenshots to third parties without approval), historical trends, smart region matching, client portal, billing.
