import type { DbOrTx } from "./client";
import { auditEvents } from "./schema";

export async function writeAudit(
  db: DbOrTx,
  e: {
    orgId: string;
    projectId?: string | null;
    actorId?: string | null;
    action: string;
    targetType: string;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await db.insert(auditEvents).values({
    orgId: e.orgId,
    projectId: e.projectId ?? null,
    actorId: e.actorId ?? null,
    action: e.action,
    targetType: e.targetType,
    targetId: e.targetId ?? null,
    metadata: e.metadata ?? {},
  });
}
