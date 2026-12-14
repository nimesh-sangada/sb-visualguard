import { eq, sql } from "drizzle-orm";
import { passwordSchema } from "@sbvg/contracts";
import type { Db } from "./client";
import { writeAudit } from "./audit";
import { hashPassword } from "./password";
import * as s from "./schema";

export interface BootstrapInput {
  email: string;
  name: string;
  password: string;
  orgName: string;
}

export class BootstrapError extends Error {
  constructor(
    public code: "INVALID" | "ALREADY_SET_UP" | "EMAIL_EXISTS",
    message: string,
  ) {
    super(message);
  }
}

export function validateBootstrap(input: BootstrapInput): BootstrapInput {
  const email = (input.email ?? "").trim().toLowerCase();
  const name = (input.name ?? "").trim();
  const orgName = (input.orgName ?? "").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) throw new BootstrapError("INVALID", "Enter a valid email address.");
  if (!name || name.length > 120) throw new BootstrapError("INVALID", "Enter your name.");
  if (!orgName || orgName.length > 120) throw new BootstrapError("INVALID", "Enter the organization name.");
  const pw = passwordSchema.safeParse(input.password ?? "");
  if (!pw.success) throw new BootstrapError("INVALID", `Password is too weak: ${pw.error.issues.map((i) => i.message).join("; ")}`);
  return { email, name, orgName, password: input.password };
}

/**
 * Create an organization and its Super Admin.
 * `onlyIfEmpty` (used by the web /setup page) refuses once any user exists, under an advisory lock so two
 * simultaneous setup attempts cannot both succeed.
 */
export async function bootstrapAdmin(db: Db, raw: BootstrapInput, opts: { onlyIfEmpty: boolean; source: string }) {
  const input = validateBootstrap(raw);
  const slug = input.orgName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "org";
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(424242)`);
    if (opts.onlyIfEmpty) {
      const [row] = await tx.select({ n: sql<number>`count(*)::int` }).from(s.users);
      if ((row?.n ?? 0) > 0) throw new BootstrapError("ALREADY_SET_UP", "Setup has already been completed. Sign in instead.");
    }
    const existing = await tx.query.users.findFirst({ where: eq(s.users.email, input.email) });
    if (existing) throw new BootstrapError("EMAIL_EXISTS", `A user with ${input.email} already exists.`);
    let org = await tx.query.organizations.findFirst({ where: eq(s.organizations.slug, slug) });
    if (!org) [org] = await tx.insert(s.organizations).values({ name: input.orgName, slug }).returning();
    const [user] = await tx.insert(s.users).values({ email: input.email, name: input.name, passwordHash }).returning();
    await tx.insert(s.memberships).values({ orgId: org!.id, userId: user!.id, role: "SUPER_ADMIN", canCreateProjects: true });
    await writeAudit(tx, { orgId: org!.id, actorId: user!.id, action: "admin.bootstrap", targetType: "user", targetId: user!.id, metadata: { email: input.email, source: opts.source } });
    return { orgId: org!.id, userId: user!.id, email: input.email };
  });
}

export async function hasAnyUser(db: Db): Promise<boolean> {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(s.users);
  return (row?.n ?? 0) > 0;
}
