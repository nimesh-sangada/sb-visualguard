import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { netlifyMigrationFiles } from "./netlify-migrations";

/** Writes apps/web/netlify/database/migrations from the Drizzle migrations. Run after `pnpm db:generate`. */
export const NETLIFY_MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../apps/web/netlify/database/migrations");

const files = netlifyMigrationFiles();
mkdirSync(NETLIFY_MIGRATIONS_DIR, { recursive: true });
const keep = new Set(files.map((f) => f.name));
for (const f of readdirSync(NETLIFY_MIGRATIONS_DIR)) if (!keep.has(f)) rmSync(join(NETLIFY_MIGRATIONS_DIR, f));
for (const f of files) writeFileSync(join(NETLIFY_MIGRATIONS_DIR, f.name), f.sql);
console.log(`Wrote ${files.length} Netlify migration file(s) to apps/web/netlify/database/migrations`);
