# Architecture

## System overview

```
 Browser ──► Next.js (apps/web)
              │  Server Components + Route Handlers
              │  session auth · RBAC/tenant checks · Zod validation · CSRF origin check
              ▼
         PostgreSQL  (local Postgres, or Netlify Database)
   (config, runs, captures, comparisons, findings, reviews, baselines, audit, heartbeats)
              │ run + capture_jobs committed in ONE transaction
              │ QUEUED capture_jobs rows ARE the queue
              ▼
   Drainer — claims a job with a conditional UPDATE (idempotent), then captures
     • local:   apps/worker polling loop (`pnpm dev:worker`), installed Chrome
     • Netlify: `capture-step` Function, called by the open run page with a signed per-run token;
                serverless Chromium (@sparticuz/chromium-min) loaded from deploy Blobs
              │ Playwright Chromium, isolated context, request interception + URL policy
              ▼
   authorized website (or local fixture in dev) ──► PNG + DOM evidence
              │
   visual-engine: pixelmatch, masks, regions, DOM rules
              │
   private object storage (local folder, or Netlify Blobs) — immutable keys org/project/run/capture/id
              │
   comparisons · diff_regions · findings ──► review ► readiness ► promotion ► report
```

In local mode the web tier never runs a browser. On Netlify, captures run in a separate function (`capture-step`), never in the Next.js server function. Progress is persisted and read by API polling.

## Components

| Component | Responsibility |
|---|---|
| `apps/web` | UI, typed API, sessions, authorization, run creation (snapshot + queued jobs), review, promotion, reports, share links, signed artifact access, first-run `/setup`, Netlify `capture-step` function entry (`netlify/functions-src`) |
| `apps/worker` | Database-queue drainer (`drainQueue`), capture, comparison, findings, run finalization, stale-job recovery, retention sweep; local polling worker with heartbeat + `/healthz` `/readyz`; `capture-step` handler for Netlify (`drive.ts`) and serverless Chromium loading (`chromium-pack.ts`) |
| `packages/visual-engine` | Pure functions: `compareImages`, `clusterRegions`, `analyzeDom`, `classifyComparison`, browser-side `DOM_COLLECTOR_JS` |
| `packages/contracts` | Enums, Zod input schemas, permission matrix, readiness policy, run snapshot type |
| `packages/config` | Env validation + production safety assertions, SSRF `checkUrl` / `checkUrlStatic` |
| `packages/storage` | `LocalStorage` / `NetlifyBlobsStorage` with refuse-overwrite semantics (`wx` flag / Blobs `onlyIfNew`), HMAC signed URLs |
| `packages/db` | Drizzle schema, migrations (mirrored to `apps/web/netlify/database/migrations` for Netlify Database), audit helper, Argon2id password hashing, admin bootstrap, DEMO seed |
| `apps/fixtures` | Deterministic fictional site with variants (refuses to start in production/staging) |

## Run lifecycle

1. **Create run** (`createRun`): validate role, environment, pages/devices, quota and every target URL against the project's authorized origins; build an immutable `RunConfigSnapshot` (settings revision, masks, required selectors, devices, baseline version); insert the run and one `capture_job` per page×device (idempotency key `run:page:device:rev`) in one transaction with a project row lock for numbering. The QUEUED rows are the queue — there is no separate broker.
2. **Drain**: a drainer selects QUEUED jobs (oldest first, skipping runs with cancel requested) and claims one at a time. Locally the worker runs `WORKER_CONCURRENCY` polling loops; on Netlify the open run page calls `capture-step` in two parallel lanes, and each call stops starting captures when the remaining time could not fit one more (60 s platform limit). Jobs stuck RUNNING longer than `STALE_JOB_MS` (default 3 min — e.g. a function killed by its timeout) are requeued at the start of each drain (max 3 attempts, then `WORKER_LOST`). Infrastructure errors put the job back and end the call so the next attempt is backed off.
3. **Process**: `UPDATE … SET status='RUNNING' WHERE id=? AND status='QUEUED'` — duplicate deliveries are no-ops. Capture → store PNG + thumbnail → mark SUCCEEDED/FAILED with evidence. For comparison runs, create the comparison (unique per capture), regions and findings. Cancellation is checked between steps.
4. **Finalize**: the run becomes COMPLETED/CANCELED only when no job is QUEUED/RUNNING.
5. **Readiness** (`computeReadiness`) is derived on read: INCOMPLETE (failed/canceled/INCOMPATIBLE/NO_BASELINE), BLOCKED (unresolved critical/high), PENDING_REVIEW, READY.
6. **Promotion** creates a new immutable `baseline_version` = parent items overlaid with selected captures, then compare-and-swaps `projects.active_baseline_version_id` under a row lock.

## State axes (kept separate)

| Axis | Values |
|---|---|
| Run status | QUEUED, RUNNING, COMPLETED, CANCELED |
| Capture status | QUEUED, RUNNING, SUCCEEDED, FAILED, CANCELED (+ `stable` flag) |
| Diff state | NO_CHANGE, CHANGED, NEEDS_REVIEW, INCOMPATIBLE, NO_BASELINE, CAPTURE_FAILED, UNSTABLE, ALL_MASKED |
| Finding severity | CRITICAL, HIGH, MEDIUM, LOW, INFO (original severity preserved on override) |
| Review state | OPEN, IN_REVIEW, CHANGES_REQUESTED, APPROVED, RESOLVED |
| Readiness | READY, BLOCKED, INCOMPLETE, PENDING_REVIEW, IN_PROGRESS, NOT_APPLICABLE |

## Comparison algorithm (sbvg-diff/1.0.0)

- Decode both PNGs. Different widths → `INCOMPATIBLE` (no resizing).
- Canvas = width × max(height). Union of mask rects (baseline + current DOM snapshots) → bitmap; masked pixels are equalised before pixelmatch and excluded from the denominator.
- pixelmatch(threshold 0.1, `includeAA:false`) on the overlapping area; rows present in only one image count as changed unless masked.
- `changedPercent = changedPixels / (canvasPixels − maskedPixels) × 100`; `null` when all masked → `ALL_MASKED`.
- Regions: 8 px tiles → 8-connected components → merge boxes within 16 px → exact pixel bounds, top 50.
- Classification: ≥ review threshold (1%) or dimension change or a change touching a critical element or any non-pre-existing finding ≥ MEDIUM → NEEDS_REVIEW; ≥ ignore threshold (0.1%) → CHANGED; else NO_CHANGE.

## Data model (outline)

Tenancy: `organizations`, `users`, `memberships`, `sessions`, `invites`. Projects: `projects` (active baseline pointer), `project_members`, `environments`, `authorized_domains`, `pages` (route key), `device_profiles`, `capture_profile_versions` (immutable revisions + config hash), `mask_rules`, `required_element_rules`. Baselines: `baseline_versions`, `baseline_items` (→ artifact + capture + fingerprint). Execution: `test_runs` (config snapshot), `capture_jobs` (evidence, DOM snapshot, fingerprint), `screenshot_artifacts` (sha256, retention, legal hold), `comparisons`, `diff_regions`. Review: `findings` (row version), `review_decisions`, `comments`. Platform: `audit_events`, `notifications`, `share_links`, `worker_heartbeats`, `schedules` (Phase 2), `integration_secret_refs` (references only).

Indexes cover run/status, project/review-state, assignee/review-state, audit org/time. Unique constraints: run number per project, capture idempotency key, one comparison per capture, baseline item per version/page/device, version number per project.

## API surface

`GET/POST /api/projects` · `GET/PATCH /api/projects/:id` · `POST /api/projects/:id/{pages,environments,profiles,masks,required,members}` · `PUT /api/projects/:id/settings` · `POST /api/projects/:id/baselines/{capture,approve,promote,activate}` · `GET/POST /api/projects/:id/runs` · `GET /api/runs/:id[?view=progress]` · `GET /api/runs/:id/results` · `POST /api/runs/:id/{cancel,retry,share}` · `GET /api/runs/:id/report[?format=csv]` · `GET /api/comparisons/:id` · `POST /api/comparisons/:id/review` · `POST /api/findings/:id/{review,assign,comments,severity}` · `GET /api/artifacts/:id/access` · `GET /api/artifacts/:id/raw?exp&sig` · `GET /api/health` · `GET /api/ready` · `/api/projects/:id/schedules` → 501 (Phase 2).

Errors: `{ error: { code, message, details? } }` with 401/403/404/409/413/422/429/500. Non-members get 404 (no existence leak).

## Architecture decision records

**ADR-001 — Drizzle ORM instead of Prisma.** Prisma 6/7 download schema/query engine binaries from `binaries.prisma.sh`, which the build environment blocks, so migrations could not be generated or verified. Drizzle (pure JS) provides typed schema, FKs, indexes, generated SQL migrations and transactions. Consequence: migration workflow is `drizzle-kit generate` + `pnpm db:migrate`.

**ADR-002 — Server-side DB sessions instead of Auth.js.** 32-byte random token in an httpOnly `SameSite=Lax` cookie (`__Host-` + `Secure` behind HTTPS), SHA-256 hash stored, 12 h idle / 7 day absolute, revocable on logout. Argon2id (19 MiB, t=2). Lockout after 5 failures for 15 min. Invite-only membership. Auth.js credentials mode would force JWT sessions and add little.

**ADR-003 — Database queue (replaces the earlier outbox + Redis/BullMQ).** The capture_jobs rows are the queue, so run creation and enqueueing cannot diverge and no paid queue service is needed. Duplicate or concurrent drainers are absorbed by the conditional claim. Trade-off: polling instead of push; fine at agency scale.

**ADR-004 — Polling over SSE (MVP).** The run page polls `/api/runs/:id?view=progress` every 2 s and refreshes server data on change.

**ADR-005 — `APP_ENV` vs `NODE_ENV`.** Safety assertions (fixture ban, secret strength) key off `APP_ENV` (deployment environment). `NODE_ENV` only describes the build, so `next start` (which forces production mode) can still run the labelled local demo with `APP_ENV=development`.

**ADR-006 — DOM collector as a JS string.** Avoids transpiler helpers (e.g. esbuild `__name`) breaking `page.evaluate` serialization.

**ADR-007 — Fingerprint covers capture-affecting settings only.** Browser version, platform, viewport, DSF, mode, locale, timezone, colour scheme, readiness/consent selectors, lazy scroll, max height. Comparison thresholds do not invalidate baselines; masks are applied at comparison time from both DOM snapshots.

**ADR-008 — Signed artifact URLs proxied through the web app.** Access is authorised (membership + `artifact.view`) before issuing a 15-minute HMAC URL; bytes are streamed by the web app so buckets stay fully private for both drivers.

**ADR-009 — Netlify-only deployment.** Netlify Free has no always-on compute and no Background Functions, and scheduled functions would keep Netlify Database awake (billed per active hour). Captures are therefore driven by the open run page through a synchronous function with a signed per-run token. Serverless Chromium (~75 MB) exceeds the 50 MB zipped function limit, so the function uses `@sparticuz/chromium-min` and loads the compressed browser from a deploy-specific Blobs store written at build time (private, versioned with the deploy). The function is pre-bundled with esbuild (`scripts/build-functions.mjs`) because the workspace packages are TypeScript sources.

**ADR-010 — Netlify Database migrations.** Drizzle remains the source of truth; `pnpm db:generate` mirrors each SQL migration into `apps/web/netlify/database/migrations`, which Netlify applies before publishing each production deploy. `drizzle-kit migrate` is never run against `NETLIFY_DB_URL` (Netlify's guidance).
