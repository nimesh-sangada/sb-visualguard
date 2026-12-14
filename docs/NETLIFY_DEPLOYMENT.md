# Deploying SB VisualGuard on Netlify only

Everything runs on Netlify. No Render, Neon, Cloudflare, Redis, S3, Docker or credit card is required.

| What the app needs | Netlify service used | How it is set up |
|---|---|---|
| Web app + API (Next.js) | Netlify hosting + Functions | Automatic (Next.js adapter) |
| Database (PostgreSQL) | **Netlify Database** | Automatic: provisioned on the first deploy because the app depends on `@netlify/database`; migrations in `apps/web/netlify/database/migrations` are applied before each production deploy goes live |
| Screenshot storage | **Netlify Blobs** (site store `visualguard-artifacts`) | Automatic, private (no public URLs) |
| Browser captures | **Netlify Function** `capture-step` + serverless Chromium | Automatic; the browser files are uploaded as deploy Blobs during the build and loaded by the function |
| Queue | The database itself (`capture_jobs` rows) | Nothing to set up |

The only other account you need is **GitHub** (free) to hold the code; Netlify deploys from it.

## How captures work on Netlify (important)

Netlify's Free plan has no always-on server and no Background Functions (those need a paid plan). So:

* When you start a run, the captures are queued in the database.
* **The run page processes them while it is open.** It calls the `capture-step` function repeatedly (2 in parallel). Each call captures as many pages as fit safely in Netlify's 60-second function limit.
* If you close the tab, captures pause; open the run again and they continue. A capture interrupted by a timeout is retried automatically (up to 3 attempts, then marked **Failed** — never treated as "no change").
* The first capture after a while takes a few seconds longer (the browser is unpacked into the function's temporary disk).

Measured locally with the exact function bundle Netlify would deploy: 9 captures (3 pages × 3 viewports of the demo site) finished in one 11-second call. Real sites are slower; expect a few seconds per page.

## Netlify Free plan limits that matter

| Limit (Netlify Free, credit-based plan) | Effect on VisualGuard |
|---|---|
| 300 credits per month; when they run out **all your Netlify projects are paused** until the next month | Watch **Usage & billing** in Netlify |
| Production deploy = 15 credits | ~20 deploys/month max if nothing else used credits. Avoid many small pushes to the production branch |
| Function compute = 10 credits per GB-hour (functions run at 1 GB) | 1 hour of capture time ≈ 10 credits. 100 captures × ~6 s ≈ 1.7 credits |
| Netlify Database: sleeps after ~5 minutes idle; compute is billed while awake (1 CU ≈ 10 credits per active hour), capped at 48 compute units per period on Free | Each working session wakes it; short sessions are cheap, leaving a page polling for hours is not. This is why there is no scheduled job |
| Bandwidth = 20 credits per GB | Viewing screenshots counts. A full-page desktop screenshot is typically 0.3–2 MB |
| Function limit 60 s, 1024 MB | Very long or heavy pages may fail to capture; they show as **Failed** with the reason |

These figures come from Netlify's documentation in December 2026; check the current pricing page.

## Step by step

### 1. Put the code on GitHub
1. Create a free account at github.com.
2. Create a **private** repository (for example `sb-visualguard`).
3. Upload the project folder (GitHub Desktop or `git push`). Do **not** upload `.env` files.

### 2. Create the Netlify project
1. Sign up at netlify.com with **"Sign up with GitHub"** (Free plan, no card).
2. **Add new project → Import an existing project → GitHub** → choose the repository.
3. Build settings:
   * **Base directory:** leave empty
   * **Package directory:** `apps/web`
   * Leave build command / publish directory empty — they come from `apps/web/netlify.toml`.
4. Before the first deploy, open **Environment variables** and add:

| Key | Value |
|---|---|
| `APP_ENV` | `production` |
| `APP_SECRET` | a random value of 48+ characters (e.g. from a password manager) |
| `SECURE_COOKIES` | `true` |
| `DEPLOY_TARGET` | `netlify` |
| `SETUP_TOKEN` | another random value of 16+ characters (used once, in step 4) |

You do **not** set a database URL or storage keys: Netlify injects `NETLIFY_DB_URL` and Blobs access automatically. `APP_URL` defaults to your Netlify site URL; set it only if you add a custom domain.

5. Click **Deploy**. The build installs packages, builds Next.js, bundles the capture function, stages the browser files as deploy Blobs, provisions Netlify Database and applies the migrations. The first build takes a few minutes.

### 3. If the deploy fails
* Open the deploy log. "Netlify Database setup" errors: confirm the project is on a credit-based plan (all accounts created since September 2025 are).
* "function exceeds the maximum size": the browser must not be inside the function. Confirm `apps/web/netlify.toml` is unchanged (it bundles the function with `scripts/build-functions.mjs` and stages Chromium as Blobs).

### 4. Create the first Super Admin
1. Open `https://<your-site>.netlify.app/setup`.
2. Enter the `SETUP_TOKEN` value, your organization name, your name, email and a password (12+ characters, letters and numbers).
3. You are sent to the sign-in page. The setup page closes permanently once an account exists.
4. Optional: delete `SETUP_TOKEN` from the environment variables afterwards (it takes effect on the next deploy; the page is already closed).

### 5. First real test
1. **Settings → People**: invite teammates. No email service is used, so copy the one-time invite link shown and send it to them yourself.
2. **Projects → New project**: add an HTTPS website you are authorized to test (production or staging URL).
3. **Capture baseline** and keep the run page open until it completes.
4. Approve the baseline, then run comparisons for later releases.

## Updating the app
Every push to the production branch triggers a production deploy (15 credits). To save credits, batch changes, or turn off auto-publishing and publish manually. Database migrations are applied automatically before a new deploy is published.

## Security notes specific to Netlify
* Screenshots are in a private Blobs store and are only served through short-lived signed URLs after a permission check.
* The capture function only accepts a signed, per-run token that expires after 6 hours, so it cannot be used to process anything other than already-queued work.
* **Residual risk:** Netlify Functions cannot be placed behind your own egress firewall. The app's URL policy blocks private/loopback/metadata addresses and re-checks every request and redirect, but there is no network-level second layer. Only add websites you are authorized to test. See `docs/SECURITY.md`.
* The demo fixture and demo seed are refused in production (`APP_ENV=production`).

## What has and has not been verified
Verified in the build environment (see `docs/TEST_RESULTS.md`): the Netlify build with the official Netlify CLI (`netlify build --offline`) completes; the capture function bundle is 21 MB zipped (limit 50 MB); that exact bundle, run against a local Netlify Blobs server, loaded Chromium from deploy Blobs and completed a 9-capture run with screenshots stored in Blobs; the schema created only from the Netlify migration files passes the integration suite; the full browser E2E suite passes in page-driven mode with Blobs storage.

Not verified: a live deploy on netlify.com (Netlify Database provisioning, real Blobs, real Lambda runtime, cold-start time and credit usage). Please report the first deploy log if anything differs.
