import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { databaseUrl } from "@sbvg/config";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbOrTx = Db | Tx;

const g = globalThis as unknown as { __sbvgPool?: pg.Pool; __sbvgDb?: Db };

export function createDb(url: string, max = 10): { db: Db; pool: pg.Pool } {
  const pool = new pg.Pool({ connectionString: url, max, idleTimeoutMillis: 30_000 });
  return { db: drizzle(pool, { schema }), pool };
}

/** Process-wide singleton (survives Next.js dev hot reloads). */
export function getDb(): Db {
  if (!g.__sbvgDb) {
    // Serverless functions (Netlify) get a small pool per instance.
    const { db, pool } = createDb(databaseUrl(), process.env.DEPLOY_TARGET === "netlify" ? 3 : 10);
    g.__sbvgPool = pool;
    g.__sbvgDb = db;
  }
  return g.__sbvgDb;
}

export async function closeDb(): Promise<void> {
  await g.__sbvgPool?.end();
  g.__sbvgPool = undefined;
  g.__sbvgDb = undefined;
}

export { schema };
