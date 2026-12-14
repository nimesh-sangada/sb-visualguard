import { closeDb, getDb } from "./client";
import { runMigrations } from "./migrate-lib";

const started = Date.now();
await runMigrations(getDb());
console.log(JSON.stringify({ msg: "migrations applied", ms: Date.now() - started }));
await closeDb();
