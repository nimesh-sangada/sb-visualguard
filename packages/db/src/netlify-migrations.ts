import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MIGRATIONS_DIR } from "./migrate-lib";

/**
 * Netlify Database applies plain SQL files from `netlify/database/migrations` automatically before each
 * production deploy is published. We keep Drizzle as the source of truth (packages/db/migrations) and
 * mirror each Drizzle migration there unchanged, apart from a provenance header.
 */
export function netlifyMigrationFiles(): { name: string; sql: string }[] {
  const journal = JSON.parse(readFileSync(join(MIGRATIONS_DIR, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };
  return journal.entries.map((e) => {
    if (!/^\d+_[a-z0-9_-]+$/.test(e.tag)) throw new Error(`Migration tag ${e.tag} does not match Netlify's <number>_<slug> naming`);
    const body = readFileSync(join(MIGRATIONS_DIR, `${e.tag}.sql`), "utf8");
    return { name: `${e.tag}.sql`, sql: `-- Generated from packages/db/migrations/${e.tag}.sql by \`pnpm db:netlify-migrations\`. Do not edit.\n${body}` };
  });
}
