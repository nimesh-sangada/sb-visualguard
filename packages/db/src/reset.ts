import { sql } from "drizzle-orm";
import { closeDb, getDb } from "./client";

// Development/test only: drops all VisualGuard tables so `seed` can recreate a clean demo.
if (process.env.NODE_ENV === "production" || process.env.APP_ENV === "production" || process.env.APP_ENV === "staging") {
  console.error("Refusing to reset a production/staging database.");
  process.exit(1);
}
const db = getDb();
await db.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`);
await db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
await db.execute(sql`CREATE SCHEMA public`);
console.log(JSON.stringify({ msg: "database reset (development only)" }));
await closeDb();
