import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { PaymentMethod } from "@/generated/prisma/enums";
import { formatSubscriptionReceipt, recordSubscriptionPaymentSchema, reverseSubscriptionPaymentSchema } from "@/features/platform/schemas";
import { addMonths } from "@/lib/subscription";
import { writeAudit } from "@/server/audit/audit";
import { NotFoundError } from "@/server/errors";
import { assertPlatformAdmin } from "@/server/platform/access";
import { scopedDb } from "@/server/tenant/scoped-db";
import { fromDbDate, toDbDate } from "./academic-calendar";
import { parseIdOrNotFound } from "./ids";
import { fail, fromZodError, ok, type ActionResult } from "./result";
import { todayIn } from "./sequences";

/**
 * Subscription payments (Phase 11c): money a school paid IFALI, recorded by hand by IFALI staff.
 *
 * - Each payment pays for whole billing periods of the school's plan and moves the end date
 *   forward by that many periods, counted from the current end date, or from today if that is
 *   already past (so a read-only or locked school gets full use back at once, as with "Give more
 *   days"). The first payment also ends the free trial.
 * - Payments are never deleted. A mistake is reversed: the row is kept and marked, and the end
 *   date goes back to what it was. Only the latest payment can be reversed, and only while
 *   nothing else has moved the end date since, so the dates always add up.
 * - Platform admins only (checked fresh each time). A school can read its own payments.
 */

type Tx = Prisma.TransactionClient;
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Lock the school's subscription row so two payments (or a payment and an extension) can't race. */
async function lockSubscription(tx: Tx, schoolId: string) {
  const rows = await tx.$queryRaw<{ currentPeriodEnd: Date }[]>`
    SELECT "currentPeriodEnd" FROM "school_subscriptions" WHERE "schoolId" = ${schoolId}::uuid FOR UPDATE`;
  return rows[0]?.currentPeriodEnd ?? null;
}

export type RecordedSubscriptionPayment = { id: string; receiptNumber: string; until: string; duplicate: boolean };

export async function recordSubscriptionPayment(
  db: PrismaClient,
  actorUserId: string,
  schoolId: unknown,
  input: unknown,
): Promise<ActionResult<RecordedSubscriptionPayment>> {
  await assertPlatformAdmin(db, actorUserId);
  const id = parseIdOrNotFound(schoolId);
  const parsed = recordSubscriptionPaymentSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;

  const already = async (): Promise<ActionResult<RecordedSubscriptionPayment> | null> => {
    const p = await db.subscriptionPayment.findUnique({
      where: { idempotencyKey: v.idempotencyKey },
      select: { id: true, schoolId: true, receiptNumber: true, newPeriodEnd: true },
    });
    if (!p) return null;
    if (p.schoolId !== id) return fail("This form was already used. Reload the page.");
    return ok({ id: p.id, receiptNumber: p.receiptNumber, until: p.newPeriodEnd.toISOString(), duplicate: true });
  };
  const seen = await already();
  if (seen) return seen;

  try {
    return await db.$transaction(async (tx) => {
      const school = await tx.school.findUnique({ where: { id }, select: { timeZone: true, currency: true } });
      if (!school) throw new NotFoundError();
      if (v.paidOn > todayIn(school.timeZone)) {
        return fail("The payment date can't be in the future.", { paidOn: "The payment date can't be in the future." });
      }

      const current = await lockSubscription(tx, id);
      if (!current) return fail("This school has no subscription yet. Start one first.");
      // A double-click waits for the lock above; once it has it, the first copy is already saved.
      const sameForm = await tx.subscriptionPayment.findUnique({
        where: { idempotencyKey: v.idempotencyKey },
        select: { id: true, schoolId: true, receiptNumber: true, newPeriodEnd: true },
      });
      if (sameForm) {
        if (sameForm.schoolId !== id) return fail("This form was already used. Reload the page.");
        return ok({ id: sameForm.id, receiptNumber: sameForm.receiptNumber, until: sameForm.newPeriodEnd.toISOString(), duplicate: true });
      }
      const sub = await tx.schoolSubscription.findUniqueOrThrow({
        where: { schoolId: id },
        select: { plan: { select: { id: true, name: true, periodMonths: true } } },
      });

      if (v.reference) {
        const dup = await tx.subscriptionPayment.findFirst({
          where: { reference: v.reference, reversedAt: null },
          select: { receiptNumber: true },
        });
        if (dup) {
          const message = `This reference was already recorded on ${dup.receiptNumber}.`;
          return fail(message, { reference: message });
        }
      }

      const from = new Date(Math.max(current.getTime(), Date.now()));
      const until = addMonths(from, v.periods * sub.plan.periodMonths);
      const [{ n }] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('subscription_payment_number_seq') AS n`;
      const receiptNumber = formatSubscriptionReceipt(n);

      const payment = await tx.subscriptionPayment.create({
        data: {
          schoolId: id,
          receiptNumber,
          planId: sub.plan.id,
          planName: sub.plan.name,
          periods: v.periods,
          amount: v.amount,
          currency: school.currency,
          method: v.method,
          reference: v.reference,
          paidOn: toDbDate(v.paidOn),
          note: v.note,
          previousPeriodEnd: current,
          newPeriodEnd: until,
          idempotencyKey: v.idempotencyKey,
          recordedById: actorUserId,
        },
        select: { id: true },
      });
      await tx.schoolSubscription.update({ where: { schoolId: id }, data: { currentPeriodEnd: until, isTrial: false } });
      await writeAudit(tx, {
        action: "platform.subscription.payment_recorded",
        schoolId: id,
        actorUserId,
        entityType: "SubscriptionPayment",
        entityId: payment.id,
        metadata: {
          receiptNumber,
          plan: sub.plan.name,
          periods: v.periods,
          amount: v.amount,
          method: v.method,
          reference: v.reference,
          paidOn: v.paidOn,
          from: day(current),
          until: day(until),
        },
      });
      return ok({ id: payment.id, receiptNumber, until: until.toISOString(), duplicate: false });
    });
  } catch (error) {
    // The same form sent twice at the same moment: the second one finds the first.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const seenNow = await already();
      if (seenNow) return seenNow;
    }
    throw error;
  }
}

export async function reverseSubscriptionPayment(
  db: PrismaClient,
  actorUserId: string,
  paymentId: unknown,
  input: unknown,
): Promise<ActionResult<{ until: string }>> {
  await assertPlatformAdmin(db, actorUserId);
  const id = parseIdOrNotFound(paymentId);
  const parsed = reverseSubscriptionPaymentSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);

  const target = await db.subscriptionPayment.findUnique({ where: { id }, select: { schoolId: true } });
  if (!target) throw new NotFoundError();

  return db.$transaction(async (tx) => {
    const current = await lockSubscription(tx, target.schoolId);
    const payment = await tx.subscriptionPayment.findUniqueOrThrow({ where: { id } });
    if (payment.reversedAt) return fail("This payment was already reversed.");

    const latest = await tx.subscriptionPayment.findFirst({
      where: { schoolId: payment.schoolId, reversedAt: null },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true },
    });
    if (latest?.id !== payment.id) return fail("Only the latest payment can be reversed. Reverse the later ones first.");
    if (!current || current.getTime() !== payment.newPeriodEnd.getTime()) {
      return fail(
        "The end date has changed since this payment (days were given or another change was made), so it can't be put back automatically. Correct the end date with “Give more days” instead.",
      );
    }

    const now = new Date();
    await tx.subscriptionPayment.update({
      where: { id },
      data: { reversedAt: now, reversedById: actorUserId, reversalReason: parsed.data.reason },
    });
    const othersLeft = await tx.subscriptionPayment.count({ where: { schoolId: payment.schoolId, reversedAt: null } });
    await tx.schoolSubscription.update({
      where: { schoolId: payment.schoolId },
      // With no payments left, the school is back on the trial it had before.
      data: { currentPeriodEnd: payment.previousPeriodEnd, isTrial: othersLeft === 0 },
    });
    await writeAudit(tx, {
      action: "platform.subscription.payment_reversed",
      schoolId: payment.schoolId,
      actorUserId,
      entityType: "SubscriptionPayment",
      entityId: id,
      metadata: {
        receiptNumber: payment.receiptNumber,
        amount: payment.amount,
        from: day(payment.newPeriodEnd),
        until: day(payment.previousPeriodEnd),
        reason: parsed.data.reason,
      },
    });
    return ok({ until: payment.previousPeriodEnd.toISOString() });
  });
}

// ── Reading ─────────────────────────────────────────────────────

export type SubscriptionPaymentRow = {
  id: string;
  receiptNumber: string;
  schoolId: string;
  schoolName: string;
  planName: string;
  periods: number;
  amount: number;
  currency: string;
  method: PaymentMethod;
  reference: string | null;
  paidOn: string;
  note: string | null;
  previousPeriodEnd: string;
  newPeriodEnd: string;
  recordedBy: string;
  createdAt: string;
  reversed: { at: string; by: string; reason: string } | null;
};

const ROW_SELECT = {
  id: true,
  receiptNumber: true,
  schoolId: true,
  school: { select: { name: true } },
  planName: true,
  periods: true,
  amount: true,
  currency: true,
  method: true,
  reference: true,
  paidOn: true,
  note: true,
  previousPeriodEnd: true,
  newPeriodEnd: true,
  createdAt: true,
  recordedBy: { select: { name: true } },
  reversedAt: true,
  reversalReason: true,
  reversedBy: { select: { name: true } },
} satisfies Prisma.SubscriptionPaymentSelect;

function toRow(p: Prisma.SubscriptionPaymentGetPayload<{ select: typeof ROW_SELECT }>): SubscriptionPaymentRow {
  return {
    id: p.id,
    receiptNumber: p.receiptNumber,
    schoolId: p.schoolId,
    schoolName: p.school.name,
    planName: p.planName,
    periods: p.periods,
    amount: p.amount,
    currency: p.currency,
    method: p.method,
    reference: p.reference,
    paidOn: fromDbDate(p.paidOn),
    note: p.note,
    previousPeriodEnd: p.previousPeriodEnd.toISOString(),
    newPeriodEnd: p.newPeriodEnd.toISOString(),
    recordedBy: p.recordedBy.name,
    createdAt: p.createdAt.toISOString(),
    reversed: p.reversedAt ? { at: p.reversedAt.toISOString(), by: p.reversedBy?.name ?? "", reason: p.reversalReason ?? "" } : null,
  };
}

/** Newest first. One school's payments, or everyone's (the platform Payments page, at most `take`). */
export async function listSubscriptionPayments(
  db: PrismaClient,
  actorUserId: string,
  opts: { schoolId?: unknown; take?: number } = {},
): Promise<SubscriptionPaymentRow[]> {
  await assertPlatformAdmin(db, actorUserId);
  const schoolId = opts.schoolId === undefined ? undefined : parseIdOrNotFound(opts.schoolId);
  const rows = await db.subscriptionPayment.findMany({
    where: schoolId ? { schoolId } : {},
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: Math.min(opts.take ?? 200, 500),
    select: ROW_SELECT,
  });
  return rows.map(toRow);
}

/** What a school sees of its own payments to IFALI (through the school's restricted connection). */
export type SchoolSubscriptionPayment = Pick<
  SubscriptionPaymentRow,
  "id" | "receiptNumber" | "planName" | "periods" | "amount" | "currency" | "method" | "reference" | "paidOn" | "newPeriodEnd"
> & { reversed: boolean };

export async function listOwnSubscriptionPayments(db: PrismaClient, schoolId: string): Promise<SchoolSubscriptionPayment[]> {
  const rows = await scopedDb(db, schoolId).subscriptionPayment.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
    select: {
      id: true,
      receiptNumber: true,
      planName: true,
      periods: true,
      amount: true,
      currency: true,
      method: true,
      reference: true,
      paidOn: true,
      newPeriodEnd: true,
      reversedAt: true,
    },
  });
  return rows.map(({ paidOn, newPeriodEnd, reversedAt, ...p }) => ({
    ...p,
    paidOn: fromDbDate(paidOn),
    newPeriodEnd: newPeriodEnd.toISOString(),
    reversed: reversedAt !== null,
  }));
}
