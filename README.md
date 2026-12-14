# SB VisualGuard

**Catch visual bugs before your clients do.**

SB VisualGuard is a multi-project visual regression and responsive-layout testing platform for agencies. It captures real Chromium screenshots of authorized websites, compares them with explicitly approved baselines, adds DOM-backed layout evidence (overlaps, missing required elements, overflow), and runs an auditable review → rerun → promote workflow. The core needs **no paid AI API**.

> Status: Phase 1 MVP. Runs on your own computer or **entirely on Netlify** (Netlify hosting, Functions, Database and Blobs — no other paid service). See [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md) for what is verified vs pending and [`docs/SECURITY.md`](docs/SECURITY.md) for residual risk.

## What's in the box

```
apps/web/                 Next.js 16 App Router — UI + API, sessions, RBAC, /setup, Netlify config
apps/web/netlify/         functions-src/capture-step.mts (Netlify capture function), database/migrations
apps/worker/              Database-queue drainer, Playwright capture engine, comparison, local worker
apps/fixtures/            Fictional "Demo Realty" site with variants (dev/test only)
packages/db/              Drizzle schema, SQL migrations, admin bootstrap, DEMO seed
packages/contracts/       Zod schemas, enums, permission matrix, readiness policy
packages/visual-engine/   pixelmatch diff, masks, region clustering, DOM collector & rules
packages/storage/         Private immutable storage (local folder / Netlify Blobs), signed URLs
packages/config/          Env validation (local / netlify targets), SSRF URL policy
docs/                     Architecture, security, deployment, Netlify guide, user guide, test results
tests/e2e/                Playwright UI tests (desktop + mobile)
```

## Put it live on Netlify

Step-by-step: [`docs/NETLIFY_DEPLOYMENT.md`](docs/NETLIFY_DEPLOYMENT.md). In short: push to GitHub → import in Netlify with package directory `apps/web` → add `APP_ENV`, `APP_SECRET`, `SECURE_COOKIES`, `DEPLOY_TARGET`, `SETUP_TOKEN` → deploy → open `/setup`. Captures run while the run page is open (Netlify Free has no always-on workers).

## Quick start (your computer)

Requirements: Node 22 LTS, pnpm 10, PostgreSQL 16+, and either Playwright's Chromium (`pnpm --filter @sbvg/worker exec playwright-core install chromium`) or a system Chrome via `CHROMIUM_EXECUTABLE_PATH`. No Redis or object storage service is needed.

```bash
pnpm install
cp .env.example .env            # edit DATABASE_URL / APP_SECRET / SEED_DEMO_PASSWORD
set -a; . ./.env; set +a        # PowerShell: see docs/DEPLOYMENT.md
pnpm db:migrate && pnpm db:seed # creates the DEMO org, 5 test accounts, Demo Realty project

# three terminals:
pnpm dev:fixtures               # http://127.0.0.1:4400  (fictional site)
pnpm dev:worker                 # capture worker (polls the database queue; health on :9464)
pnpm dev:web                    # http://localhost:3000
```

Sign in with any seeded account and the password from `SEED_DEMO_PASSWORD` (if unset, the seed prints a generated one):

| Account | Project role |
|---|---|
| `admin@visualguard.local` | Super Admin + Project Admin |
| `pm@visualguard.local` | Project Admin / PM (can create projects) |
| `qa@visualguard.local` | QA / Reviewer |
| `dev@visualguard.local` | Developer |
| `viewer@visualguard.local` | Viewer |
| `outsider@other-agency.local` | Super Admin of a *different* org (tenant-isolation checks) |

## Demo walkthrough (≈5 minutes)

The fixture has switchable variants: `good`, `intentional`, `broken`, `tall`, `unstable`, `failure`.

```bash
curl -X POST http://127.0.0.1:4400/__fixture/variant -d '{"variant":"good"}'
```

1. **PM** → Projects → *Demo Realty website* → **Capture baseline** → 3 pages × 3 viewports = 9 captures. Watch live progress.
2. **QA** → open the run → **Approve baseline** (failed/unstable captures can't be selected) → v1.
3. Switch the fixture to `broken`. **Developer** → **Run comparison** with a release label.
4. Results: `/contact-us` Mobile shows *Needs review* + **Critical** "call-cta covers contact-submit" (real hit-test evidence); `/projects` loses its required CTA on every device; desktop home hero changed. Release is **Blocked**.
5. Open the mobile contact result → side-by-side / slider / diff, region navigation (`[` `]`), blue evidence boxes.
6. **QA** assigns to the developer and **Request fix**. Developer sees it in the **Review inbox**.
7. Switch the fixture to `intentional`. Developer → **Rerun all** (new immutable run, same baseline v1). Contact page is clean; homepage banner text changed on all devices.
8. **QA** → **Approve change** on each homepage result → run becomes **Ready to release** → **Promote** → baseline v2. The previous run stays blocked and intact.
9. **Report** (print to PDF), **CSV**, or **Share** an expiring read-only link.

All counts, percentages and findings are computed from real captures of the fixture — nothing is hard-coded.

## Scripts

| Command | What it does |
|---|---|
| `pnpm test:unit` | Visual engine, SSRF policy, readiness/permissions, storage, redaction |
| `pnpm test:integration` | Real Chromium against the fixture + full service-level workflow on Postgres (`TEST_DATABASE_URL`, default `visualguard_test`), plus the Netlify path (capture function, Blobs storage contract, serverless Chromium, Netlify migrations, /setup) |
| `pnpm test:e2e` | Playwright UI tests against a running stack on a **freshly seeded** DB (`pnpm db:reset` first) |
| `pnpm typecheck` | Strict TypeScript across all packages |
| `pnpm --filter @sbvg/web build` | Next.js production build (standalone locally; Netlify adapter on Netlify) |
| `pnpm db:generate` / `db:migrate` / `db:seed` / `db:reset` | Drizzle migrations (also mirrored for Netlify Database), DEMO seed, dev-only reset |
| `pnpm admin:create` | Create an organization + Super Admin from a terminal (ADMIN_EMAIL, ADMIN_NAME, ADMIN_PASSWORD, ORG_NAME). On Netlify use `/setup` instead |

Integration/E2E in a root container: set `CHROMIUM_NO_SANDBOX=true` (never in production).

## Documentation

- [Implementation plan & phased checklist](docs/IMPLEMENTATION_PLAN.md)
- [Architecture & decisions](docs/ARCHITECTURE.md)
- [Security model & residual risk](docs/SECURITY.md)
- [Running locally and database changes](docs/DEPLOYMENT.md)
- [Step-by-step: Netlify only (Database + Blobs + Functions)](docs/NETLIFY_DEPLOYMENT.md)
- [User guide](docs/USER_GUIDE.md)
- [Test results (executed)](docs/TEST_RESULTS.md)

Screenshots in `docs/screenshots/` were captured by the E2E suite from the running application against the fictional fixture.

## Boundaries

- Captures only explicitly authorized origins; never bypasses login, VPN, WAF or CAPTCHA; never submits forms.
- Chromium responsive viewports — not physical devices, not other browsers (yet).
- Does not deploy, update or roll back websites. "Activate version" only moves the comparison reference.
- Demo Realty is fictional. Do not present fixture results as client evidence.
