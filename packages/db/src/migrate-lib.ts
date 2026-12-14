import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type { Db } from "./client";

export const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

export async function runMigrations(db: Db): Promise<void> {
  await db.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto");
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
}
