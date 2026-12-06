import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { MembershipStatus, SchoolStatus } from "@/generated/prisma/enums";
import { createSchoolSchema, slugify, suspendSchoolSchema } from "@/features/platform/schemas";
import { writeAudit, writeAuditSafely } from "@/server/audit/audit";
import type { EmailSender } from "@/server/email/email";
import { invitationEmail } from "@/server/email/templates";
import { NotFoundError } from "@/server/errors";
import { assertPlatformAdmin } from "@/server/platform/access";
import { formatMoney } from "@/lib/money";
import { subscriptionState, type SubscriptionStateName } from "@/lib/subscription";
import { parseIdOrNotFound } from "./ids";
import { startTrialInTx } from "./platform-billing";
import { INVITE_TTL_DAYS, MAX_SENDS_PER_INVITE, inviteUrl, newInviteToken } from "./invitations";
import { fail, fromZodError, ok, type ActionResult } from "./result";

/**
 * The IFALI platform area: setting up schools and switching them off and on.
 *
 * Rules:
 * - Every function first checks, fresh from the database, that the caller is a platform admin.
 * - It works across schools, so it uses the main client, but it only ever reads what IFALI needs
 *   to run the service: school names and status, and who the school admins are. Never students,
 *   guardians, fees, invoices or payments.
 * - A new school's first admin joins through the normal invitation link (one use, 7 days).
 * - Nothing is deleted. A suspended school keeps all its data; its people simply can't sign in to it.
 */

type Deps = { db: PrismaClient; sender: EmailSender; baseUrl: string };

const INVITER = "IFALI Technologies";

function expiryFromNow(): Date {
  return new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
}

/** Sends the first-admin invitation. A failure is recorded, never undoes the school. */
async function sendAdminInvite(
  deps: Deps,
  actorUserId: string,
  school: { id: string; name: string },
  invitation: { id: string; email: string },
  token: string,
): Promise<boolean> {
  try {
    await deps.sender.send(
      invitationEmail({
        to: invitation.email,
        schoolName: school.name,
        roleLabel: "school admin",
        inviterName: INVITER,
        url: inviteUrl(deps.baseUrl, token),
        expiresInDays: INVITE_TTL_DAYS,
      }),
    );
    return true;
  } catch (error) {
    console.error("[email] first-admin invitation email failed", invitation.id, error);
    await writeAuditSafely(deps.db, {
      action: "email.send_failed",
      schoolId: school.id,
      actorUserId,
      entityType: "Invitation",
      entityId: invitation.id,
    });
    return false;
  }
}

/** A free slug: "bright-future", then "bright-future-2", "bright-future-3"… */
async function freeSlug(db: PrismaClient, name: string): Promise<string> {
  const base = slugify(name);
  const taken = new Set(
    (
      await db.school.findMany({
        where: { slug: { startsWith: base } },
        select: { slug: true },
      })
    ).map((s) => s.slug),
  );
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

// ── Reading ─────────────────────────────────────────────────────

export type PlatformSchoolRow = {
  id: string;
  name: string;
  status: SchoolStatus;
  createdAt: string;
  activeAdmins: number;
  /** Email of an open first-admin invitation, if nobody has joined yet. */
  pendingAdminEmail: string | null;
  /** How many students are admitted now (a number only, for the plan's limit). */
  currentStudents: number;
  subscription: SubscriptionSummary | null;
};

export type SubscriptionSummary = {
  planId: string;
  planName: string;
  studentLimit: number;
  /** One billing period of the plan: its price (pesewas) and length. */
  price: number;
  periodMonths: number;
  isTrial: boolean;
  state: SubscriptionStateName;
  endsAt: string;
  graceEndsAt: string;
  daysLeft: number;
};

const SUBSCRIPTION_SELECT = {
  select: {
    isTrial: true,
    currentPeriodEnd: true,
    plan: { select: { id: true, name: true, studentLimit: true, price: true, periodMonths: true } },
  },
} as const;

function summarize(
  sub: {
    isTrial: boolean;
    currentPeriodEnd: Date;
    plan: { id: string; name: string; studentLimit: number; price: number; periodMonths: number };
  } | null,
): SubscriptionSummary | null {
  const s = subscriptionState(sub);
  if (!sub || !s) return null;
  return {
    planId: sub.plan.id,
    planName: sub.plan.name,
    studentLimit: sub.plan.studentLimit,
    price: sub.plan.price,
    periodMonths: sub.plan.periodMonths,
    isTrial: sub.isTrial,
    state: s.state,
    endsAt: s.endsAt.toISOString(),
    graceEndsAt: s.graceEndsAt.toISOString(),
    daysLeft: s.daysLeft,
  };
}

const ADMITTED_COUNT = {
  students: { where: { admissionStatus: "ADMITTED" as const } },
};

export async function listSchools(db: PrismaClient, actorUserId: string): Promise<PlatformSchoolRow[]> {
  await assertPlatformAdmin(db, actorUserId);
  const schools = await db.school.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      status: true,
      createdAt: true,
      _count: {
        select: {
          memberships: { where: { role: "SCHOOL_ADMIN", status: "ACTIVE" } },
          ...ADMITTED_COUNT,
        },
      },
      invitations: {
        where: { role: "SCHOOL_ADMIN", status: "PENDING" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { email: true },
      },
      subscription: SUBSCRIPTION_SELECT,
    },
  });
  return schools.map((s) => ({
    id: s.id,
    name: s.name,
    status: s.status,
    createdAt: s.createdAt.toISOString(),
    activeAdmins: s._count.memberships,
    pendingAdminEmail: s.invitations[0]?.email ?? null,
    currentStudents: s._count.students,
    subscription: summarize(s.subscription),
  }));
}

export type PlatformSchoolDetail = {
  id: string;
  name: string;
  slug: string;
  status: SchoolStatus;
  createdAt: string;
  admins: { name: string; email: string; status: MembershipStatus }[];
  adminInvitations: {
    id: string;
    email: string;
    expiresAt: string;
    expired: boolean;
    sendCount: number;
  }[];
  currentStudents: number;
  subscription: SubscriptionSummary | null;
  /** What IFALI has done to this school (set up, suspended, plan changes…), newest first. */
  history: {
    action: string;
    at: string;
    by: string | null;
    reason: string | null;
    note: string | null;
  }[];
};

/** A short line about an event's details, e.g. "Starter → Standard". */
function historyNote(action: string, meta: Record<string, unknown>): string | null {
  const s = (k: string) => (typeof meta[k] === "string" || typeof meta[k] === "number" ? String(meta[k]) : null);
  if (action === "platform.subscription.started") return `${s("plan")}, ${s("trialDays")}-day free trial (until ${s("until")})`;
  if (action === "platform.subscription.plan_changed") return `${s("from")} → ${s("to")}`;
  if (action === "platform.subscription.extended") return `${s("days")} more days (now until ${s("until")})`;
  if (action === "platform.subscription.payment_recorded") return `${s("receiptNumber")}: ${formatMoney(Number(meta.amount))} for ${s("periods")} period(s) (now until ${s("until")})`;
  if (action === "platform.subscription.payment_reversed") return `${s("receiptNumber")} reversed (back to ${s("until")})`;
  return null;
}

export async function getSchoolDetail(db: PrismaClient, actorUserId: string, schoolId: unknown): Promise<PlatformSchoolDetail> {
  await assertPlatformAdmin(db, actorUserId);
  const id = parseIdOrNotFound(schoolId);
  const school = await db.school.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      createdAt: true,
      memberships: {
        where: { role: "SCHOOL_ADMIN" },
        orderBy: { createdAt: "asc" },
        select: { status: true, user: { select: { name: true, email: true } } },
      },
      invitations: {
        where: { role: "SCHOOL_ADMIN", status: "PENDING" },
        orderBy: { createdAt: "desc" },
        select: { id: true, email: true, expiresAt: true, sendCount: true },
      },
      subscription: SUBSCRIPTION_SELECT,
      _count: { select: ADMITTED_COUNT },
    },
  });
  if (!school) throw new NotFoundError();

  const events = await db.auditLog.findMany({
    where: { schoolId: id, action: { startsWith: "platform." } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
    select: {
      action: true,
      createdAt: true,
      actorUserId: true,
      metadata: true,
    },
  });
  const actorIds = [...new Set(events.map((e) => e.actorUserId).filter((x): x is string => x !== null))];
  const actors = new Map(
    (
      await db.user.findMany({
        where: { id: { in: actorIds } },
        select: { id: true, name: true },
      })
    ).map((u) => [u.id, u.name]),
  );

  const now = Date.now();
  return {
    id: school.id,
    name: school.name,
    slug: school.slug,
    status: school.status,
    createdAt: school.createdAt.toISOString(),
    admins: school.memberships.map((m) => ({
      name: m.user.name,
      email: m.user.email,
      status: m.status,
    })),
    adminInvitations: school.invitations.map((i) => ({
      id: i.id,
      email: i.email,
      expiresAt: i.expiresAt.toISOString(),
      expired: i.expiresAt.getTime() <= now,
      sendCount: i.sendCount,
    })),
    currentStudents: school._count.students,
    subscription: summarize(school.subscription),
    history: events.map((e) => {
      const meta = (e.metadata ?? {}) as Record<string, unknown>;
      return {
        action: e.action,
        at: e.createdAt.toISOString(),
        by: e.actorUserId ? (actors.get(e.actorUserId) ?? null) : null,
        reason: typeof meta.reason === "string" ? meta.reason : null,
        note: historyNote(e.action, meta),
      };
    }),
  };
}

// ── Changing ────────────────────────────────────────────────────

/** Creates a school and invites its first school admin by email, all or nothing (except the email). */
export async function createSchoolWithFirstAdmin(
  deps: Deps,
  actorUserId: string,
  input: unknown,
): Promise<ActionResult<{ schoolId: string; emailSent: boolean }>> {
  await assertPlatformAdmin(deps.db, actorUserId);
  const parsed = createSchoolSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { schoolName, adminEmail, planId, trialDays } = parsed.data;

  const sameName = await deps.db.school.findFirst({
    where: { name: { equals: schoolName, mode: "insensitive" } },
    select: { id: true },
  });
  if (sameName)
    return fail("A school with this name already exists.", {
      schoolName: "Already used by another school.",
    });

  const { token, tokenHash } = newInviteToken();
  // Two people setting up schools with the same name at the same moment: try the next slug.
  for (let attempt = 0; attempt < 3; attempt++) {
    const slug = await freeSlug(deps.db, schoolName);
    try {
      const created = await deps.db.$transaction(async (tx) => {
        const school = await tx.school.create({
          data: { name: schoolName, slug },
          select: { id: true, name: true },
        });
        await writeAudit(tx, {
          action: "platform.school.created",
          schoolId: school.id,
          actorUserId,
          entityType: "School",
          entityId: school.id,
          metadata: { name: school.name, slug },
        });
        // Every new school starts on a plan with a free trial, saved together with the school.
        const trial = await startTrialInTx(tx, actorUserId, school.id, { planId, trialDays });
        if (!trial.ok) throw new PlanNotOffered();
        const invitation = await tx.invitation.create({
          data: { schoolId: school.id, email: adminEmail, role: "SCHOOL_ADMIN", tokenHash, expiresAt: expiryFromNow(), invitedById: actorUserId },
          select: { id: true, email: true },
        });
        await writeAudit(tx, {
          action: "user.invited",
          schoolId: school.id,
          actorUserId,
          entityType: "Invitation",
          entityId: invitation.id,
          metadata: { email: adminEmail, role: "SCHOOL_ADMIN", by: "IFALI" },
        });
        return { school, invitation };
      });
      const emailSent = await sendAdminInvite(deps, actorUserId, created.school, created.invitation, token);
      return ok({ schoolId: created.school.id, emailSent });
    } catch (error) {
      if (error instanceof PlanNotOffered)
        return fail("Choose a plan that is still offered.", {
          planId: "Choose a plan.",
        });
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
      throw error;
    }
  }
  return fail("Could not save the school just now. Please try again.");
}

class PlanNotOffered extends Error {}

/** Sends the first-admin invitation again with a fresh link (older links stop working). */
export async function resendAdminInvitation(deps: Deps, actorUserId: string, invitationId: unknown): Promise<ActionResult<{ emailSent: boolean }>> {
  await assertPlatformAdmin(deps.db, actorUserId);
  const id = parseIdOrNotFound(invitationId);
  // Only school-admin invitations: IFALI does not manage a school's teachers, parents or accountants.
  const current = await deps.db.invitation.findFirst({
    where: { id, role: "SCHOOL_ADMIN" },
    select: {
      id: true,
      email: true,
      status: true,
      sendCount: true,
      school: { select: { id: true, name: true, status: true } },
    },
  });
  if (!current) throw new NotFoundError();
  if (current.status !== "PENDING") return fail("Only open invitations can be re-sent.");
  if (current.school.status !== "ACTIVE") return fail("Reactivate the school before inviting anyone to it.");
  if (current.sendCount >= MAX_SENDS_PER_INVITE) {
    return fail("This invitation has been sent too many times. Ask the school to check the email address.");
  }

  const { token, tokenHash } = newInviteToken();
  const updated = await deps.db.$transaction(async (tx) => {
    const result = await tx.invitation.updateMany({
      where: { id, status: "PENDING" },
      data: {
        tokenHash,
        expiresAt: expiryFromNow(),
        sendCount: { increment: 1 },
      },
    });
    if (result.count === 0) return false;
    await writeAudit(tx, {
      action: "user.invite.resent",
      schoolId: current.school.id,
      actorUserId,
      entityType: "Invitation",
      entityId: id,
      metadata: { email: current.email, role: "SCHOOL_ADMIN", by: "IFALI" },
    });
    return true;
  });
  if (!updated) return fail("This invitation was just accepted or revoked.");
  return ok({
    emailSent: await sendAdminInvite(deps, actorUserId, current.school, current, token),
  });
}

/** Suspends a school: nobody can sign in to it until it is reactivated. No data is removed. */
export async function suspendSchool(db: PrismaClient, actorUserId: string, schoolId: unknown, input: unknown): Promise<ActionResult> {
  await assertPlatformAdmin(db, actorUserId);
  const id = parseIdOrNotFound(schoolId);
  const parsed = suspendSchoolSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  return changeStatus(db, actorUserId, id, "ACTIVE", "SUSPENDED", parsed.data.reason);
}

/** Reactivates a suspended school: its people can sign in again, with everything as it was. */
export async function reactivateSchool(db: PrismaClient, actorUserId: string, schoolId: unknown): Promise<ActionResult> {
  await assertPlatformAdmin(db, actorUserId);
  const id = parseIdOrNotFound(schoolId);
  return changeStatus(db, actorUserId, id, "SUSPENDED", "ACTIVE", null);
}

async function changeStatus(
  db: PrismaClient,
  actorUserId: string,
  id: string,
  from: SchoolStatus,
  to: SchoolStatus,
  reason: string | null,
): Promise<ActionResult> {
  return db.$transaction(async (tx) => {
    const school = await tx.school.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!school) throw new NotFoundError();
    const result = await tx.school.updateMany({
      where: { id, status: from },
      data: { status: to },
    });
    if (result.count === 0) {
      return fail(to === "SUSPENDED" ? "Only an active school can be suspended." : "Only a suspended school can be reactivated.");
    }
    await writeAudit(tx, {
      action: to === "SUSPENDED" ? "platform.school.suspended" : "platform.school.reactivated",
      schoolId: id,
      actorUserId,
      entityType: "School",
      entityId: id,
      metadata: reason ? { reason } : undefined,
    });
    return ok();
  });
}
