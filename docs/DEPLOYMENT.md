# Running SB VisualGuard

There are two supported ways to run the app. Neither needs a paid service.

| | Your own computer (local) | Netlify (live website) |
|---|---|---|
| Use for | Development, demos, internal use | Sharing with your team on the internet |
| Database | PostgreSQL 16 on your machine | Netlify Database (automatic) |
| Screenshots | Folder `.data/artifacts` | Netlify Blobs (automatic) |
| Captures | `pnpm dev:worker` (always on while running) | `capture-step` function, runs while the run page is open |
| Guide | below | [`NETLIFY_DEPLOYMENT.md`](NETLIFY_DEPLOYMENT.md) |

> Nothing in this repository deploys anything automatically or spends money. On Netlify's Free plan usage is capped by credits; see the Netlify guide.

## Local (Windows, macOS or Linux)

Requirements: Node 22 LTS, pnpm 10 (`npm i -g pnpm@10`), PostgreSQL 16+ (install it, or `docker compose up -d` if you already use Docker), and Chromium for Playwright.

```bash
pnpm install
pnpm --filter @sbvg/worker exec playwright-core install chromium   # or set CHROMIUM_EXECUTABLE_PATH to an installed Chrome
cp .env.example .env            # set APP_SECRET and SEED_DEMO_PASSWORD
```

Load the variables into the shell, then create the database tables and demo data:

```bash
# macOS / Linux
set -a; . ./.env; set +a
# Windows PowerShell
Get-Content .env | Where-Object { $_ -match '^[A-Z_]+=' } | ForEach-Object { $k,$v = $_ -split '=',2; Set-Item "env:$k" $v }

pnpm db:migrate && pnpm db:seed
```

Start three terminals (each with the variables loaded):

```bash
pnpm dev:fixtures   # fictional demo site on http://127.0.0.1:4400
pnpm dev:worker     # capture worker (reads the database queue)
pnpm dev:web        # http://localhost:3000
```

For real (non-demo) use on your machine: leave out the seed, set `APP_ENV=production`, `ALLOW_LOCAL_FIXTURE=false`, a strong `APP_SECRET`, then either open `/setup` (with `SETUP_TOKEN` set) or run `pnpm admin:create` with `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD`, `ORG_NAME`.

Production build on your machine: `pnpm --filter @sbvg/web build`, then `node apps/web/.next/standalone/apps/web/server.js` (copy `apps/web/.next/static` to `apps/web/.next/standalone/apps/web/.next/static` first) plus `pnpm --filter @sbvg/worker start`.

### Try the Netlify capture flow locally

Set `CAPTURE_MODE=page` and do not start the worker. The run page then drives captures through `/api/capture-step`, exactly like the Netlify function does. The E2E suite passes in this mode.

## Netlify

See [`NETLIFY_DEPLOYMENT.md`](NETLIFY_DEPLOYMENT.md) for the step-by-step guide.

## Database changes

1. Edit `packages/db/src/schema.ts`.
2. `pnpm db:generate` — writes the Drizzle migration **and** mirrors it to `apps/web/netlify/database/migrations` (Netlify applies those on the next production deploy).
3. Locally: `pnpm db:migrate`. Never run `drizzle-kit migrate` or `push` against Netlify Database.
4. Prefer backwards-compatible migrations (add first, remove later).

## Backups

Local: `pg_dump` the database and copy `.data/artifacts`. Netlify: check Netlify's Database documentation for the backup options on your plan, and export important reports (CSV/PDF) as an additional record.
