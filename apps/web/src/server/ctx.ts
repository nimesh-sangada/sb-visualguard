import { getEnv, type AppEnv } from "@sbvg/config";
import { getDb, type Db } from "@sbvg/db";
import { createStorage, type ObjectStorage } from "@sbvg/storage";
import type { OrgRole } from "@sbvg/contracts";

export interface Ctx {
  db: Db;
  env: AppEnv;
  storage: ObjectStorage;
}

const g = globalThis as unknown as { __sbvgCtx?: Ctx };

export function getCtx(): Ctx {
  if (!g.__sbvgCtx) {
    const env = getEnv();
    g.__sbvgCtx = { db: getDb(), env, storage: createStorage(env) };
  }
  return g.__sbvgCtx;
}

/** The authenticated principal. Always resolved server-side from the session. */
export interface Actor {
  userId: string;
  orgId: string;
  orgRole: OrgRole;
  canCreateProjects: boolean;
  email: string;
  name: string;
  sessionId?: string;
}
