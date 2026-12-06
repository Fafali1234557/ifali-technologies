import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { SchoolRole } from "@/generated/prisma/enums";
import { acceptInviteSchema, inviteSchema, tokenSchema } from "@/features/users/schemas";
import { ROLE_LABELS } from "@/lib/labels";
import { subscriptionState } from "@/lib/subscription";
import { writeAudit, writeAuditSafely } from "@/server/audit/audit";
import type { EmailSender } from "@/server/email/email";
import { invitationEmail } from "@/server/email/templates";
import { NotFoundError } from "@/server/errors";
import { requirePermission } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";
import { parseIdOrNotFound } from "./ids";
import { fail, fromZodError, ok, type ActionResult } from "./result";

/**
 * Invitations: how teachers, accountants, parents and other admins join a school.
 *
 * Security in short:
 * - The link carries a random 256-bit secret. Only its SHA-256 hash is stored, so the
 *   database alone cannot be used to accept an invitation.
 * - A link works once, for 7 days, for one email, one school and one role.
 * - Re-sending replaces the secret, so older emails stop working.
 * - Only people with "users.manage" in THIS school can invite, re-send or revoke.
 */

const MANAGE = "users.manage" as const;
export const INVITE_TTL_DAYS = 7;
const INVITES_PER_SCHOOL_PER_HOUR = 50;
export const MAX_SENDS_PER_INVITE = 5;

export function newInviteToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function expiryFromNow(): Date {
  return new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
}

export function inviteUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/$/, "")}/accept-invite?token=${token}`;
}

type SendDeps = { db: PrismaClient; sender: EmailSender; baseUrl: string };

/** Sends the invitation email. A failure is recorded and reported, but never undoes the invitation. */
async function sendInvite(
  deps: SendDeps,
  ctx: TenantContext,
  invitation: { id: string; email: string; role: SchoolRole },
  token: string,
): Promise<boolean> {
  try {
    const inviter = await deps.db.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { name: true } });
    await deps.sender.send(
      invitationEmail({
        to: invitation.email,
        schoolName: ctx.school.name,
        roleLabel: ROLE_LABELS[invitation.role].toLowerCase(),
        inviterName: inviter.name,
        url: inviteUrl(deps.baseUrl, token),
        expiresInDays: INVITE_TTL_DAYS,
      }),
    );
    return true;
  } catch (error) {
    console.error("[email] invitation email failed", invitation.id, error);
    await writeAuditSafely(deps.db, {
      action: "email.send_failed",
      schoolId: ctx.schoolId,
      actorUserId: ctx.userId,
      entityType: "Invitation",
      entityId: invitation.id,
    });
    return false;
  }
}

// ── Managing invitations (school admins) ────────────────────────

export async function createInvitation(
  deps: SendDeps,
  ctx: TenantContext,
  input: unknown,
): Promise<ActionResult<{ emailSent: boolean }>> {
  requirePermission(ctx, MANAGE);
  const parsed = inviteSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { email, role } = parsed.data;
  const sdb = scopedDb(deps.db, ctx.schoolId);

  const existing = await sdb.schoolMembership.findFirst({
    where: { schoolId: ctx.schoolId, role, user: { email } },
    select: { status: true },
  });
  if (existing?.status === "ACTIVE") {
    return fail(`This person is already a ${ROLE_LABELS[role].toLowerCase()} in your school.`, { email: "Already a member with this role." });
  }
  if (existing?.status === "SUSPENDED") {
    return fail("This person's access is suspended. Reactivate them from the members list instead.", { email: "Suspended member." });
  }

  const recent = await sdb.invitation.count({
    where: { schoolId: ctx.schoolId, createdAt: { gt: new Date(Date.now() - 60 * 60 * 1000) } },
  });
  if (recent >= INVITES_PER_SCHOOL_PER_HOUR) {
    return fail("Too many invitations in the last hour. Please wait a little and try again.");
  }

  const { token, tokenHash } = newInviteToken();
  let invitation: { id: string; email: string; role: SchoolRole };
  try {
    invitation = await sdb.$transaction(async (tx) => {
      const created = await tx.invitation.create({
        data: { schoolId: ctx.schoolId, email, role, tokenHash, expiresAt: expiryFromNow(), invitedById: ctx.userId },
        select: { id: true, email: true, role: true },
      });
      await writeAudit(tx, {
        action: "user.invited",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "Invitation",
        entityId: created.id,
        metadata: { email, role },
      });
      return created;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return fail("This person already has an open invitation for this role. Re-send it from the list.", {
        email: "Already invited.",
      });
    }
    throw error;
  }

  return ok({ emailSent: await sendInvite(deps, ctx, invitation, token) });
}

/** Sends a fresh link (the old one stops working) and gives another 7 days. */
export async function resendInvitation(
  deps: SendDeps,
  ctx: TenantContext,
  invitationId: unknown,
): Promise<ActionResult<{ emailSent: boolean }>> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(invitationId);
  const sdb = scopedDb(deps.db, ctx.schoolId);

  const current = await sdb.invitation.findUnique({ where: { id, schoolId: ctx.schoolId } });
  if (!current) throw new NotFoundError();
  if (current.status !== "PENDING") return fail("Only open invitations can be re-sent.");
  if (current.sendCount >= MAX_SENDS_PER_INVITE) {
    return fail("This invitation has been sent too many times. Revoke it and create a new one if needed.");
  }

  const { token, tokenHash } = newInviteToken();
  const updated = await sdb.$transaction(async (tx) => {
    const result = await tx.invitation.updateMany({
      where: { id, schoolId: ctx.schoolId, status: "PENDING" },
      data: { tokenHash, expiresAt: expiryFromNow(), sendCount: { increment: 1 } },
    });
    if (result.count === 0) return false;
    await writeAudit(tx, {
      action: "user.invite.resent",
      schoolId: ctx.schoolId,
      actorUserId: ctx.userId,
      entityType: "Invitation",
      entityId: id,
      metadata: { email: current.email, role: current.role },
    });
    return true;
  });
  if (!updated) return fail("This invitation was just accepted or revoked.");

  return ok({ emailSent: await sendInvite(deps, ctx, current, token) });
}

export async function revokeInvitation(db: PrismaClient, ctx: TenantContext, invitationId: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(invitationId);
  const sdb = scopedDb(db, ctx.schoolId);

  return sdb.$transaction(async (tx) => {
    const current = await tx.invitation.findUnique({ where: { id, schoolId: ctx.schoolId } });
    if (!current) throw new NotFoundError();
    const result = await tx.invitation.updateMany({
      where: { id, schoolId: ctx.schoolId, status: "PENDING" },
      data: { status: "REVOKED", revokedAt: new Date() },
    });
    if (result.count === 0) return fail("Only open invitations can be revoked.");
    await writeAudit(tx, {
      action: "user.invite.revoked",
      schoolId: ctx.schoolId,
      actorUserId: ctx.userId,
      entityType: "Invitation",
      entityId: id,
      metadata: { email: current.email, role: current.role },
    });
    return ok();
  });
}

export type InvitationView = {
  id: string;
  email: string;
  role: SchoolRole;
  invitedBy: string;
  createdAt: string;
  expiresAt: string;
  expired: boolean;
};

/** Open invitations (including expired ones, which can be re-sent or revoked). */
export async function listOpenInvitations(db: PrismaClient, ctx: TenantContext): Promise<InvitationView[]> {
  requirePermission(ctx, MANAGE);
  const rows = await scopedDb(db, ctx.schoolId).invitation.findMany({
    where: { schoolId: ctx.schoolId, status: "PENDING" },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { invitedBy: { select: { name: true } } },
  });
  const now = Date.now();
  return rows.map((r) => ({
    id: r.id,
    email: r.email,
    role: r.role,
    invitedBy: r.invitedBy.name,
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    expired: r.expiresAt.getTime() <= now,
  }));
}

// ── Accepting an invitation (the invited person; no school context yet) ──

export type InvitationLookup =
  | {
      state: "valid";
      invitationId: string;
      email: string;
      role: SchoolRole;
      schoolName: string;
      /** True when an account with this email already exists: they must sign in to accept. */
      accountExists: boolean;
    }
  | { state: "invalid" | "expired" | "used" };

/** Looks an invitation up by the secret from the link. Says as little as possible when it is not usable. */
export async function lookupInvitation(db: PrismaClient, token: unknown): Promise<InvitationLookup> {
  const parsed = tokenSchema.safeParse(token);
  if (!parsed.success) return { state: "invalid" };
  // Deliberately not tenant-scoped: the link itself identifies the school.
  const invitation = await db.invitation.findUnique({
    where: { tokenHash: hashToken(parsed.data) },
    include: { school: { select: { name: true, status: true, subscription: { select: { isTrial: true, currentPeriodEnd: true } } } } },
  });
  if (!invitation || invitation.status === "REVOKED" || invitation.school.status !== "ACTIVE") return { state: "invalid" };
  // A school locked because its subscription ended takes no new people until it is renewed.
  if (subscriptionState(invitation.school.subscription)?.state === "LOCKED") return { state: "invalid" };
  if (invitation.status === "ACCEPTED") return { state: "used" };
  if (invitation.expiresAt.getTime() <= Date.now()) return { state: "expired" };
  const account = await db.user.findUnique({ where: { email: invitation.email }, select: { id: true } });
  return {
    state: "valid",
    invitationId: invitation.id,
    email: invitation.email,
    role: invitation.role,
    schoolName: invitation.school.name,
    accountExists: account !== null,
  };
}

const LINK_NOT_USABLE = "This invitation link is no longer valid. Ask your school administrator to send a new one.";

/**
 * Claims the invitation inside a transaction: succeeds for exactly one caller, only
 * while it is open and unexpired. Returns null if someone else got there first.
 */
async function claimInvitation(tx: Prisma.TransactionClient, tokenHash: string, userId: string) {
  const invitation = await tx.invitation.findUnique({ where: { tokenHash } });
  if (!invitation) return null;
  const claimed = await tx.invitation.updateMany({
    where: { id: invitation.id, status: "PENDING", expiresAt: { gt: new Date() } },
    data: { status: "ACCEPTED", acceptedAt: new Date(), acceptedUserId: userId },
  });
  return claimed.count === 1 ? invitation : null;
}

/** For someone with no account yet: creates the account and joins the school, all or nothing. */
export async function acceptInvitationAsNewUser(
  db: PrismaClient,
  input: { token: unknown; form: unknown },
): Promise<ActionResult<{ email: string }>> {
  const token = tokenSchema.safeParse(input.token);
  if (!token.success) return fail(LINK_NOT_USABLE);
  const parsed = acceptInviteSchema.safeParse(input.form);
  if (!parsed.success) return fromZodError(parsed.error);

  const lookup = await lookupInvitation(db, token.data);
  if (lookup.state !== "valid") return fail(LINK_NOT_USABLE);
  if (lookup.accountExists) return fail("An account with this email already exists. Sign in to accept the invitation.");

  const passwordHash = await hashPassword(parsed.data.password);
  try {
    return await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        // The person proved they own this email address by opening the link sent to it.
        data: { name: parsed.data.name, email: lookup.email, emailVerified: true },
      });
      const invitation = await claimInvitation(tx, hashToken(token.data), user.id);
      if (!invitation) throw new InvitationGoneError();
      await tx.account.create({
        data: { userId: user.id, providerId: "credential", accountId: user.id, password: passwordHash },
      });
      await tx.schoolMembership.create({ data: { schoolId: invitation.schoolId, userId: user.id, role: invitation.role } });
      await writeAudit(tx, {
        action: "user.account.created",
        schoolId: invitation.schoolId,
        actorUserId: user.id,
        entityType: "User",
        entityId: user.id,
        metadata: { via: "invitation" },
      });
      await writeAudit(tx, {
        action: "user.invite.accepted",
        schoolId: invitation.schoolId,
        actorUserId: user.id,
        entityType: "Invitation",
        entityId: invitation.id,
        metadata: { role: invitation.role, newAccount: true },
      });
      return ok({ email: user.email });
    });
  } catch (error) {
    if (error instanceof InvitationGoneError) return fail(LINK_NOT_USABLE);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return fail("An account with this email already exists. Sign in to accept the invitation.");
    }
    throw error;
  }
}

/** For a signed-in person whose email matches the invitation: adds the new school/role to their account. */
export async function acceptInvitationAsExistingUser(
  db: PrismaClient,
  input: { token: unknown; userId: string },
): Promise<ActionResult<{ membershipId: string }>> {
  const token = tokenSchema.safeParse(input.token);
  if (!token.success) return fail(LINK_NOT_USABLE);
  const lookup = await lookupInvitation(db, token.data);
  if (lookup.state !== "valid") return fail(LINK_NOT_USABLE);

  const user = await db.user.findUnique({ where: { id: input.userId }, select: { id: true, email: true } });
  if (!user || user.email !== lookup.email) {
    return fail("This invitation was sent to a different email address. Sign in with that account to accept it.");
  }

  try {
    return await db.$transaction(async (tx) => {
      const invitation = await claimInvitation(tx, hashToken(token.data), user.id);
      if (!invitation) throw new InvitationGoneError();
      const existing = await tx.schoolMembership.findUnique({
        where: { schoolId_userId_role: { schoolId: invitation.schoolId, userId: user.id, role: invitation.role } },
      });
      if (existing?.status === "SUSPENDED") throw new SuspendedMemberError();
      const membership =
        existing ?? (await tx.schoolMembership.create({ data: { schoolId: invitation.schoolId, userId: user.id, role: invitation.role } }));
      await writeAudit(tx, {
        action: "user.invite.accepted",
        schoolId: invitation.schoolId,
        actorUserId: user.id,
        entityType: "Invitation",
        entityId: invitation.id,
        metadata: { role: invitation.role, newAccount: false },
      });
      return ok({ membershipId: membership.id });
    });
  } catch (error) {
    if (error instanceof InvitationGoneError) return fail(LINK_NOT_USABLE);
    if (error instanceof SuspendedMemberError) {
      return fail("Your access to this school is suspended. Please contact the school administrator.");
    }
    throw error;
  }
}

class InvitationGoneError extends Error {}
class SuspendedMemberError extends Error {}
