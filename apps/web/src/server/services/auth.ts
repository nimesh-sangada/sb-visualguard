import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { acceptInviteSchema, inviteSchema, loginSchema } from "@sbvg/contracts";
import { hashPassword, s, verifyPassword, writeAudit } from "@sbvg/db";
import type { Actor, Ctx } from "../ctx";
import { AppError, conflict, forbidden, notFound } from "../errors";

export const SESSION_IDLE_MS = 12 * 3600_000;
export const SESSION_ABSOLUTE_MS = 7 * 24 * 3600_000;
const LOCK_AFTER = 5;
const LOCK_MS = 15 * 60_000;

export const tokenHash = (t: string) => createHash("sha256").update(t).digest("hex");

export async function login(ctx: Ctx, input: unknown, userAgent?: string): Promise<{ token: string; expiresAt: Date; actor: Actor }> {
  const { email, password } = loginSchema.parse(input);
  const user = await ctx.db.query.users.findFirst({ where: eq(s.users.email, email) });
  const generic = new AppError(401, "INVALID_CREDENTIALS", "Email or password is incorrect");
  if (user?.lockedUntil && user.lockedUntil > new Date()) {
    await verifyPassword(null, password);
    throw new AppError(429, "LOCKED", "Too many failed attempts. Try again later.");
  }
  const ok = await verifyPassword(user?.passwordHash, password);
  if (!user || !ok || !user.isActive) {
    if (user) {
      const failed = user.failedLogins + 1;
      await ctx.db
        .update(s.users)
        .set({ failedLogins: failed >= LOCK_AFTER ? 0 : failed, lockedUntil: failed >= LOCK_AFTER ? new Date(Date.now() + LOCK_MS) : null })
        .where(eq(s.users.id, user.id));
    }
    throw generic;
  }
  const membership = await ctx.db.query.memberships.findFirst({ where: eq(s.memberships.userId, user.id), orderBy: (m, { asc }) => [asc(m.createdAt)] });
  if (!membership) throw generic;
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_ABSOLUTE_MS);
  const [sess] = await ctx.db
    .insert(s.sessions)
    .values({ userId: user.id, orgId: membership.orgId, tokenHash: tokenHash(token), expiresAt, userAgent: userAgent?.slice(0, 200) })
    .returning();
  await ctx.db.update(s.users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(s.users.id, user.id));
  await writeAudit(ctx.db, { orgId: membership.orgId, actorId: user.id, action: "auth.login", targetType: "user", targetId: user.id });
  return {
    token,
    expiresAt,
    actor: { userId: user.id, orgId: membership.orgId, orgRole: membership.role, canCreateProjects: membership.canCreateProjects, email: user.email, name: user.name, sessionId: sess!.id },
  };
}

export async function resolveSession(ctx: Ctx, token: string | undefined | null): Promise<Actor | null> {
  if (!token || token.length > 200) return null;
  const now = new Date();
  const row = await ctx.db
    .select({ session: s.sessions, user: s.users, m: s.memberships })
    .from(s.sessions)
    .innerJoin(s.users, eq(s.users.id, s.sessions.userId))
    .innerJoin(s.memberships, and(eq(s.memberships.userId, s.sessions.userId), eq(s.memberships.orgId, s.sessions.orgId)))
    .where(and(eq(s.sessions.tokenHash, tokenHash(token)), gt(s.sessions.expiresAt, now)))
    .limit(1);
  const r = row[0];
  if (!r || !r.user.isActive) return null;
  if (now.getTime() - r.session.lastSeenAt.getTime() > SESSION_IDLE_MS) {
    await ctx.db.delete(s.sessions).where(eq(s.sessions.id, r.session.id));
    return null;
  }
  if (now.getTime() - r.session.lastSeenAt.getTime() > 5 * 60_000) {
    await ctx.db.update(s.sessions).set({ lastSeenAt: now }).where(eq(s.sessions.id, r.session.id));
  }
  return {
    userId: r.user.id,
    orgId: r.session.orgId,
    orgRole: r.m.role,
    canCreateProjects: r.m.canCreateProjects,
    email: r.user.email,
    name: r.user.name,
    sessionId: r.session.id,
  };
}

export async function logout(ctx: Ctx, token: string | undefined): Promise<void> {
  if (token) await ctx.db.delete(s.sessions).where(eq(s.sessions.tokenHash, tokenHash(token)));
}

/** Super Admin invites a user; returns the one-time token (delivered via mail adapter / shown once). */
export async function createInvite(ctx: Ctx, actor: Actor, input: unknown): Promise<{ token: string; inviteId: string; expiresAt: Date }> {
  if (actor.orgRole !== "SUPER_ADMIN") throw forbidden();
  const data = inviteSchema.parse(input);
  const existing = await ctx.db
    .select({ id: s.memberships.id })
    .from(s.memberships)
    .innerJoin(s.users, eq(s.users.id, s.memberships.userId))
    .where(and(eq(s.users.email, data.email), eq(s.memberships.orgId, actor.orgId)));
  if (existing.length) throw conflict("This user is already a member of the organization");
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600_000);
  const [inv] = await ctx.db
    .insert(s.invites)
    .values({ orgId: actor.orgId, email: data.email, name: data.name, orgRole: data.orgRole, canCreateProjects: data.canCreateProjects, tokenHash: tokenHash(token), invitedBy: actor.userId, expiresAt })
    .returning();
  await writeAudit(ctx.db, { orgId: actor.orgId, actorId: actor.userId, action: "invite.create", targetType: "invite", targetId: inv!.id, metadata: { email: data.email, orgRole: data.orgRole } });
  return { token, inviteId: inv!.id, expiresAt };
}

export async function acceptInvite(ctx: Ctx, input: unknown): Promise<{ userId: string }> {
  const data = acceptInviteSchema.parse(input);
  return ctx.db.transaction(async (tx) => {
    const inv = await tx.query.invites.findFirst({ where: and(eq(s.invites.tokenHash, tokenHash(data.token)), isNull(s.invites.acceptedAt), gt(s.invites.expiresAt, new Date())) });
    if (!inv) throw notFound("Invite");
    let user = await tx.query.users.findFirst({ where: eq(s.users.email, inv.email) });
    const pw = await hashPassword(data.password);
    if (!user) {
      [user] = await tx.insert(s.users).values({ email: inv.email, name: data.name ?? inv.name, passwordHash: pw }).returning();
    } else if (!user.passwordHash) {
      await tx.update(s.users).set({ passwordHash: pw }).where(eq(s.users.id, user.id));
    }
    await tx.insert(s.memberships).values({ orgId: inv.orgId, userId: user!.id, role: inv.orgRole, canCreateProjects: inv.canCreateProjects }).onConflictDoNothing();
    await tx.update(s.invites).set({ acceptedAt: new Date() }).where(eq(s.invites.id, inv.id));
    await writeAudit(tx, { orgId: inv.orgId, actorId: user!.id, action: "invite.accept", targetType: "invite", targetId: inv.id });
    return { userId: user!.id };
  });
}
