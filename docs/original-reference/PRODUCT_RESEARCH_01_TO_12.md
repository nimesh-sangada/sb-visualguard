# SB VisualGuard — Product research, architecture and user experience

**Tagline:** Catch visual bugs before your clients do.  
**Purpose:** Better quality for clients through automated website regression testing.  
**Status:** Proposed product, not a deployed system. All demonstration data are fictional. This document consolidates the twelve sections from the preceding product research; the original detailed implementation specification is preserved in `MASTER_PROMPT.md`. The visuals are offline reference material, not evidence of live regression detection.

## 1. Product concept

Automatically detect unintended visual changes following WordPress core/plugin/theme updates, CSS/JS modifications, content changes, redesigns and UAT-to-production deployments. The platform is independent of website technology: WordPress, HTML, PHP, React, Next.js, Shopify and other CMS platforms. No companion plugin is mandatory for public authorized sites. Private or VPN-only sites require an approved isolated runner and access configuration.

Unlike a simple screenshot tool, VisualGuard tracks approved baselines, produces before/after/diff evidence, identifies possible layout defects, assigns findings and records review decisions. Developers and PM/QA can decide whether a release is visually ready before deployment. The core must work without a paid AI API; optional AI can explain evidence, not replace deterministic checks or human review.

| Device | Default viewport |
|---|---|
| Desktop | 1440 × 900 |
| Tablet | 768 × 1024 |
| Mobile | 390 × 844 |

These are browser viewport profiles, not physical-device tests. A candidate is the new capture; a baseline is an explicitly approved prior capture. A diff identifies pixels that changed, not necessarily defects.

![Before/after comparison and issue evidence](visuals/04_run_results.png)

## 2. Technical architecture

![Technical architecture](visuals/01_technical_architecture.png)

Users interact with Next.js dashboard/API; PostgreSQL records configuration, membership, run metadata, immutable baseline pointers and reviews. Redis/BullMQ queues captures; a persistent isolated Node worker launches Playwright, loads authorized URLs using consistent browser profiles, stores screenshots and bounded DOM geometry, and runs Pixelmatch plus layout checks. Store PNG artifacts and diff regions in private object storage; provide signed access after project authorization. The dashboard reads persisted progress and results. Worker handles retries, cancellation, idempotency, cleanup and resource limits. Review decisions remain auditable. Keep the web request path separate from browser processing.

| Component | Proposed technology |
|---|---|
| Frontend | Next.js App Router, TypeScript |
| UI | Tailwind CSS, shadcn/ui; Motion sparingly |
| API | Next.js Route Handlers |
| Authentication | Auth.js with secure session configuration |
| Database | PostgreSQL, Neon optional |
| ORM | Prisma |
| Browser automation | Playwright Chromium |
| Comparison | Pixelmatch, PNGJS, Sharp |
| Layout checks | DOM geometry, computed CSS and hit-test evidence |
| Background jobs | Node.js, Redis, BullMQ |
| Artifacts | Private S3-compatible storage; MinIO locally |
| Notifications | SMTP, later Google Chat adapter |
| Local | Docker Compose |
| Cloud | Web/API on Netlify or Vercel; persistent isolated worker |
| AI | Optional provider interface, off by default |

Pixelmatch compares actual images. Playwright supports screenshot masking, animation handling and full-page capture. DOM analysis helps classify possible issues; pixel differences alone cannot establish a defect. See `REFERENCE_SOURCES.md` and the master prompt for precise capture/security requirements.

## 3. Complete user workflow

![User journey and release flow](visuals/02_user_workflow.png)

1. Login and create a project, configure authorized production and optional UAT URLs.
2. Select pages and device profiles, capture settings, expected elements and permitted masks.
3. Capture the existing approved website; review and explicitly approve initial baseline.
4. Developer updates the website outside VisualGuard, through the normal deployment or maintenance workflow.
5. Run comparison against that baseline on the same environment or on a mapped UAT environment.
6. Worker captures all required combinations, records progress, computes diffs and generates evidence-backed findings. Failed or incompatible captures are incomplete, never passes.
7. PM/QA reviews findings, approves intentional changes or assigns regressions for correction. Developer fixes and reruns against the same baseline. Preserve previous results.
8. When all required captures and reviews pass and blockers are resolved, approve release readiness and explicitly promote a new baseline where appropriate. Keep old versions; this does not deploy or roll back a website.
9. Generate a report with actual results, configuration, evidence and decisions.

## 4. How the user will use VisualGuard

### Example project configuration (illustrative)

| Setting | Example |
|---|---|
| Client | Demo Realty (fictional) |
| Production | https://demo-realty.example |
| UAT | https://uat.demo-realty.example |
| Pages | Homepage, About Us, Contact Us, Projects, Landing Pages |
| Device profiles | Desktop, Tablet, Mobile |
| Workload | 5 pages × 3 devices = 15 screenshots per complete capture set |

For the smaller HTML prototype, the configured example is three pages (`/`, `/contact-us`, `/projects`) × three viewports = nine simulated captures. The two examples deliberately use different project sizes; they are not inconsistent counts for the same run.

![Prototype setup and baseline controls](visuals/03_project_setup.png)

| Before development | After development |
|---|---|
| Select project | Select same project |
| Capture baseline | Run visual regression |
| Approve expected appearance | Compare new screenshots |
| Perform update outside platform | Review changes |
| — | Fix, rerun, request approval |

The project is configured once and reused for future changes. A real run setup should show baseline version, environment mapping, release label, capture count, viewport and masks. Configuration changes must not silently compare incompatible screenshots.

## 5. Expected dashboard output

The overview should show actual organization-scoped metrics, projects, recent runs, open blockers and pending approvals; include 7/30/90 days/all-time date range filters. The following example is illustrative only and is distinct from the single-run prototype.

| Metric | Demo example |
|---|---:|
| Active projects | 12 |
| Test runs | 86 |
| Open regressions | 7 |
| Pending approvals | 4 |

| Project | Example status |
|---|---|
| Demo Realty | 2 regressions |
| Demo Healthcare | Passed |
| Demo Manufacturing | Needs review |
| Demo Foods | Passed |

**Example data-driven recommendation:** Fix the overlapping mobile CTA on Demo Realty's Contact Us page before approving the release. In production, derive this from the highest-priority unresolved actionable finding; never fabricate it from an empty state. Use explicit readiness states instead of unsupported health scores.

![Dashboard / run results from the interactive prototype](visuals/04_run_results.png)

Design: Social Beat-inspired red (#D71920), neutral backgrounds, readable type, compact responsive sidebar, meaningful empty/loading/error states, accessible controls. Prioritize screenshot clarity over heavy animation.

## 6. Visual comparison — interactive preview

The comparison workspace is the product's primary screen. Offer Before, After, Side-by-side, Slider and Diff-only modes; synchronized zoom, pan and scrolling; Desktop, Tablet, Mobile and custom viewport filters; page selection; changed regions, evidence, severity, assignment and review controls. Preserve screenshot aspect ratio.

Example: on Demo Realty `/contact-us` at mobile 390 × 844, a sticky CTA moved and overlaps the email input. Illustrative visual difference 4.6%, one blocking finding. This is a simulated percentage, not a computed pixel result. Desktop/tablet in the example are unchanged. A developer fixes the overlap and reruns; the simulated mobile result is 0%. In a real system, use the stored raw changed/comparable pixel counts and actual geometry, and distinguish small differences from critical layout failures.

![Diff workspace](visuals/05_diff_workspace.png)

![Slider workspace — 46% reveal](visuals/06_slider_workspace.png)

Open `demo/SB_VisualGuard_Demo.html` in Chrome to try the comparison, request a fix, simulate a rerun, approve the intentional homepage change and promote the baseline. The prototype contains fixed desktop and mobile findings; the complete application must provide actual device-specific captures and interactive device selection.

## 7. What types of issues will it detect?

| Issue | Detection approach |
|---|---|
| Button overlapping a form | Geometry, hit-testing and visual evidence |
| Broken responsive layout | Viewport overflow, geometry and diff |
| Missing banner or image | Visual change and required-element checks |
| Header or footer changes | Changed-region comparison |
| Missing CTA button | Required-element validation |
| Font or colour changed | Pixel and selected computed CSS comparison |
| Horizontal scrolling | Viewport overflow checks |
| Unexpected spacing | Element position and size comparison |
| Broken image | Browser image-load validation |
| Missing website section | Visual and DOM comparison |
| Unexpected popup | Overlay and visual analysis |
| Page loading failure | HTTP, readiness and browser checks |

Rules are heuristic unless sufficient evidence confirms a configured failure. An overlap can be intentional, a changed banner is not necessarily broken, and a pre-existing problem must be distinguished from a regression. Capture deterministic browser/font/locale/timezone settings, handle dynamic regions with explicit masks, avoid resizing mismatched images, record mask coverage and compare only compatible profiles. Report failed, unstable and all-masked captures explicitly. Refer to master prompt §6–7 for formulas, thresholds, dimension differences, region clustering and severity policies.

## 8. User roles and access

| Functionality | Super Admin | PM / Admin | Developer | QA |
|---|---|---|---|---|
| Manage users | Yes | Limited | No | No |
| Create projects | Yes | Yes | No | No |
| Configure pages | Yes | Yes | Yes* | Yes* |
| Capture screenshots | Yes | Yes | Yes* | Yes* |
| Run regression tests | Yes | Yes | Yes* | Yes* |
| Assign issues | Yes | Yes | No | Yes* |
| Resolve assigned issues | Yes | Yes | Yes* | Yes* |
| Approve changes | Yes* | Yes* | No | Yes* |
| Approve baseline | Yes* | Yes* | No | Yes* |
| Generate reports | Yes | Yes | Yes* | Yes* |
| Manage global settings | Yes | No | No | No |

*Within authorized project scope and explicitly granted permissions; enforce server-side. Super Admin support access follows policy, not blanket screenshot access. The earlier matrix describes a proposed permission UX; the more restrictive master prompt governs implementation. Separate developer and reviewer authority when required. Optional client viewer is read-only, explicitly shared and later-phase. Audit every decision and baseline change.

## 9. Full master prompt for Claude AI / Claude Code

Read `MASTER_PROMPT.md` in full. It is the original detailed 13-section prompt, including product requirements, architecture, data model and API, worker implementation, capture policies, review flows, design, security, deployment, roadmap, deterministic fixtures and acceptance tests. It is the source of truth for implementation. Read `CLAUDE_START_HERE.md` for the launch instruction and precedence rules. Do not copy the illustrative counts into the application as actual metrics.

## 10. Working interactive HTML prototype

Open `demo/SB_VisualGuard_Demo.html` locally in a browser. It is an offline clickable design reference; no npm, cloud account or paid API needed.

Walkthrough: Capture demo baseline (9 snapshots) → Approve baseline v1 → Run comparison → Review Contact / Mobile → Diff or Slider → Request fix → Simulate fix & rerun → Review Home / Desktop → Approve change → Promote approved baseline v2 → View report. Reset demo restarts the session.

![Approved release and report after the simulated workflow](visuals/07_approved_release.png)

The demo shows initial 7 unchanged and 2 changed captures, one blocking contact regression and one intentional homepage change. After the simulated fix, 8 unchanged and 1 changed; approval of the remaining intentional change allows promotion. All values are illustrative and no live screenshots are generated. See `DEMO_VALIDATION.md` for browser smoke-test results and limitations.

## 11. Recommended development phases

| Phase | Objective | Deliverables |
|---|---|---|
| 1 | Core platform | Auth, project settings, real worker, approved baselines, screenshot diff, responsive testing |
| 2 | Review workspace | Comparison modes, evidence, assignments, comments, approval, history and reports |
| 3 | Automated testing | Scheduled jobs, signed GitHub/deploy or WordPress update triggers, notifications |
| 4 | Visual intelligence | Optional AI explanations, historical trends, smart region matching, client portal, advanced reports |
| 5 | Commercial SaaS | Multi-organization onboarding, quotas, usage/billing, white labelling |

For implementation, master prompt §11 groups the first two product milestones into a functional Phase 1 MVP, puts automation in Phase 2, and later intelligence/commercial work in Phase 3. This is a planning granularity difference, not a scope change. Deliver a real end-to-end baseline → capture → diff → review path before expanding. No fake working dashboards or fabricated test results. Test and document each vertical slice.

## 12. Cloud deployment recommendation

![Cloud deployment architecture](visuals/08_cloud_deployment.png)

| Service | Proposed hosting |
|---|---|
| Next.js dashboard and API | Netlify or Vercel |
| Database | Neon PostgreSQL or equivalent |
| Capture worker | Dedicated persistent Docker container or Linux VM |
| Queue | Managed Redis compatible with BullMQ |
| Screenshot storage | Private Cloudflare R2 or S3 |
| Local | Docker Compose on Windows 11/Linux |
| Source | Private GitHub repository |

Do not place the entire long-lived browser/queue engine in ordinary short-lived serverless functions. Select provider and capacity after real workload testing. Since user-supplied URLs are opened by a browser, verify SSRF prevention, controlled egress, DNS/redirect validation, network isolation, browser sandboxing, resource quotas, auth, artifact privacy and retention. Private/VPN environments require separate approved runners, not access-control bypasses. Do not deploy or modify actual client websites without permission. Hosting costs and current provider limitations have not been evaluated for this package.

### Success criteria

Real browser captures, immutable baseline management, correct pixel counts/masks, evidence-backed layout warnings, explicit review and release decisions, tenant isolation, and repeatable local setup. Acceptance tests must cover unchanged/changed captures, failures, masks, varying heights, required elements, overlap, authorization, SSRF and promotion conflicts. The original master prompt specifies the detailed requirements and is authoritative over these illustrative examples.
