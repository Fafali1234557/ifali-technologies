import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { InvoiceStatus, PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";
import { formatReceiptNumber, recordPaymentSchema, reversePaymentSchema } from "@/features/payments/schemas";
import { writeAudit } from "@/server/audit/audit";
import { NotFoundError } from "@/server/errors";
import { can, requirePermission } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";
import { fromDbDate, toDbDate } from "./academic-calendar";
import { translateKnownDbError, type DbRule } from "./db-errors";
import { parseIdOrNotFound } from "./ids";
import { fullName } from "./invoices";
import { fail, fromZodError, ok, type ActionResult } from "./result";
import { nextSequenceValue, todayIn } from "./sequences";

/**
 * Payments for ONE school. All amounts are whole pesewas.
 *
 * - Recording a payment is one transaction: lock the student's invoices, check each amount
 *   against what is still owed, write the payment and how it is split over invoices, update
 *   the invoices, and write the audit entry. All or nothing.
 * - The form sends an idempotency key, so a double-click or a retry returns the SAME receipt
 *   instead of recording the money twice.
 * - A mobile money / bank / cheque reference can only be recorded once per method.
 * - Payments are never edited or deleted. A mistake is REVERSED with a reason: the invoices
 *   go back to owing that money, and the receipt stays on record marked reversed.
 * - The database re-checks all of this at commit (see the payments migration).
 */

const RECORD = "payments.record" as const;
const REVERSE = "payments.reverse" as const;

type ScopedClient = ReturnType<typeof scopedDb>;
type Tx = Omit<ScopedClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;
type Failure = { ok: false; error: string; fieldErrors?: Record<string, string> };

const DB_RULES: DbRule[] = [
  { match: "transactionRef", message: "A payment with this reference was already recorded.", field: "transactionRef" },
  { match: "receiptNumber", message: "Another payment was recorded at the same moment. Please try again." },
  { match: "payments_amount_range", message: "Enter an amount from 0.01 to 1,000,000.00.", field: "amount" },
];

class RollbackWith extends Error {
  constructor(readonly result: Failure) {
    super(result.error);
  }
}

function requireView(ctx: TenantContext) {
  if (!can(ctx, RECORD)) requirePermission(ctx, "payments.view");
}

const isUniqueOn = (error: unknown, field: string) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === "P2002" &&
  `${error.message} ${JSON.stringify(error.meta ?? {})}`.includes(field);

/** The invoice's status after its amountPaid changes. */
function statusFor(total: number, amountPaid: number): InvoiceStatus {
  if (amountPaid >= total) return "PAID";
  return amountPaid > 0 ? "PARTIALLY_PAID" : "ISSUED";
}

/** Locks invoice rows (in a fixed order, so two cashiers can't deadlock). */
async function lockInvoices(tx: Tx, schoolId: string, ids: string[]) {
  const sorted = [...new Set(ids)].sort();
  for (const id of sorted) {
    await tx.$queryRaw`SELECT 1 FROM "student_invoices" WHERE "id" = ${id}::uuid AND "schoolId" = ${schoolId}::uuid FOR UPDATE`;
  }
}

// ── Recording ───────────────────────────────────────────────────

export type RecordedPayment = { id: string; receiptNumber: string; duplicate: boolean };

export async function recordPayment(db: PrismaClient, ctx: TenantContext, input: unknown): Promise<ActionResult<RecordedPayment>> {
  requirePermission(ctx, RECORD);
  const parsed = recordPaymentSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;
  const sdb = scopedDb(db, ctx.schoolId);

  const existing = () =>
    sdb.payment.findUnique({
      where: { schoolId_idempotencyKey: { schoolId: ctx.schoolId, idempotencyKey: v.idempotencyKey } },
      select: { id: true, receiptNumber: true, studentId: true },
    });
  const sameAgain = (p: { id: string; receiptNumber: string; studentId: string }): ActionResult<RecordedPayment> =>
    p.studentId === v.studentId ? ok({ id: p.id, receiptNumber: p.receiptNumber, duplicate: true }) : fail("This form was already used. Reload the page.");

  // A double-click that arrives after the first one finished.
  const before = await existing();
  if (before) return sameAgain(before);

  try {
    return await sdb.$transaction(async (tx) => {
      const school = await tx.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timeZone: true, currency: true } });
      if (v.paidOn > todayIn(school.timeZone)) return fail("The payment date can't be in the future.", { paidOn: "The payment date can't be in the future." });

      // Any student of this school, including one who has left but still owes.
      const student = await tx.student.findUnique({ where: { id: v.studentId, schoolId: ctx.schoolId }, select: { id: true, admissionNumber: true } });
      if (!student) return fail("Choose a student.", { studentId: "Choose a student." });

      if (v.transactionRef) {
        const dup = await tx.payment.findFirst({
          where: { schoolId: ctx.schoolId, method: v.method, transactionRef: v.transactionRef, status: "RECORDED" },
          select: { receiptNumber: true },
        });
        if (dup) {
          const message = `This reference was already recorded on receipt ${dup.receiptNumber}.`;
          return fail(message, { transactionRef: message });
        }
      }

      const ids = v.allocations.map((a) => a.invoiceId);
      await lockInvoices(tx, ctx.schoolId, ids);
      // A second click that waited for these locks finds the first click's payment here.
      const raced = await tx.payment.findUnique({
        where: { schoolId_idempotencyKey: { schoolId: ctx.schoolId, idempotencyKey: v.idempotencyKey } },
        select: { id: true, receiptNumber: true, studentId: true },
      });
      if (raced) return sameAgain(raced);
      const invoices = await tx.studentInvoice.findMany({ where: { schoolId: ctx.schoolId, id: { in: ids } } });
      const byId = new Map(invoices.map((i) => [i.id, i]));
      for (const a of v.allocations) {
        const inv = byId.get(a.invoiceId);
        // Another school's invoice, or another student's, looks the same as a missing one.
        if (!inv || inv.studentId !== student.id || (inv.status !== "ISSUED" && inv.status !== "PARTIALLY_PAID")) {
          throw new RollbackWith(fail("One of the invoices is no longer open. Reload the page and try again.", { allocations: "Reload the page." }));
        }
        const owed = inv.total - inv.amountPaid;
        if (a.amount > owed) {
          // Someone else may have just recorded a payment on it.
          throw new RollbackWith(fail(`That is more than ${inv.invoiceNumber} still owes. Reload the page and try again.`, { allocations: "More than is owed." }));
        }
      }

      const year = Number(v.paidOn.slice(0, 4));
      const receiptNumber = formatReceiptNumber(year, await nextSequenceValue(tx, ctx.schoolId, `RECEIPT:${year}`));
      const payment = await tx.payment.create({
        data: {
          schoolId: ctx.schoolId,
          receiptNumber,
          studentId: student.id,
          amount: v.amount,
          currency: school.currency,
          method: v.method,
          transactionRef: v.transactionRef,
          payerName: v.payerName,
          note: v.note,
          paidOn: toDbDate(v.paidOn),
          idempotencyKey: v.idempotencyKey,
          recordedById: ctx.userId,
        },
      });
      await tx.paymentAllocation.createMany({
        data: v.allocations.map((a) => ({ schoolId: ctx.schoolId, paymentId: payment.id, invoiceId: a.invoiceId, amount: a.amount })),
      });
      for (const a of v.allocations) {
        const inv = byId.get(a.invoiceId)!;
        const amountPaid = inv.amountPaid + a.amount;
        await tx.studentInvoice.update({
          where: { id: inv.id, schoolId: ctx.schoolId },
          data: { amountPaid, status: statusFor(inv.total, amountPaid) },
        });
      }
      await writeAudit(tx, {
        action: "payment.recorded",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "Payment",
        entityId: payment.id,
        metadata: {
          receiptNumber,
          student: student.admissionNumber,
          amount: v.amount,
          method: v.method,
          invoices: v.allocations.map((a) => ({ invoice: byId.get(a.invoiceId)!.invoiceNumber, amount: a.amount })),
        },
      });
      return ok({ id: payment.id, receiptNumber, duplicate: false });
    });
  } catch (error) {
    if (error instanceof RollbackWith) return error.result;
    // Two clicks at the same moment: the second waited for the first, then hit the unique key.
    if (isUniqueOn(error, "idempotencyKey")) {
      const after = await existing();
      if (after) return sameAgain(after);
    }
    return translateKnownDbError(error, DB_RULES);
  }
}

// ── Reversing ───────────────────────────────────────────────────

/** Undoes a payment: its invoices owe that money again. The receipt stays, marked reversed. */
export async function reversePayment(db: PrismaClient, ctx: TenantContext, paymentId: unknown, input: unknown): Promise<ActionResult> {
  requirePermission(ctx, REVERSE);
  const id = parseIdOrNotFound(paymentId);
  const parsed = reversePaymentSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);

  try {
    return await scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "payments" WHERE "id" = ${id}::uuid AND "schoolId" = ${ctx.schoolId}::uuid FOR UPDATE`;
      const p = await tx.payment.findUnique({ where: { id, schoolId: ctx.schoolId }, include: { allocations: true } });
      if (!p) throw new NotFoundError();
      if (p.status === "REVERSED") return ok(); // already done (e.g. a double-click)

      await lockInvoices(tx, ctx.schoolId, p.allocations.map((a) => a.invoiceId));
      for (const a of p.allocations) {
        const inv = await tx.studentInvoice.findUniqueOrThrow({ where: { id: a.invoiceId, schoolId: ctx.schoolId } });
        const amountPaid = inv.amountPaid - a.amount;
        await tx.studentInvoice.update({
          where: { id: inv.id, schoolId: ctx.schoolId },
          data: { amountPaid, status: statusFor(inv.total, amountPaid) },
        });
      }
      await tx.payment.update({ where: { id, schoolId: ctx.schoolId }, data: { status: "REVERSED" } });
      await tx.paymentReversal.create({ data: { schoolId: ctx.schoolId, paymentId: id, reason: parsed.data.reason, reversedById: ctx.userId } });
      await writeAudit(tx, {
        action: "payment.reversed",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "Payment",
        entityId: id,
        metadata: { receiptNumber: p.receiptNumber, amount: p.amount, reason: parsed.data.reason },
      });
      return ok();
    });
  } catch (error) {
    return translateKnownDbError(error, DB_RULES);
  }
}

// ── Reading ─────────────────────────────────────────────────────

const studentSelect = { id: true, firstName: true, middleName: true, lastName: true, admissionNumber: true } as const;

export type PaymentListItem = {
  id: string;
  receiptNumber: string;
  student: { id: string; name: string; admissionNumber: string };
  paidOn: string;
  amount: number;
  currency: string;
  method: PaymentMethod;
  transactionRef: string | null;
  status: PaymentStatus;
};

type PaymentRow = Prisma.PaymentGetPayload<{ include: { student: { select: typeof studentSelect } } }>;
const toListItem = (p: PaymentRow): PaymentListItem => ({
  id: p.id,
  receiptNumber: p.receiptNumber,
  student: { id: p.student.id, name: fullName(p.student), admissionNumber: p.student.admissionNumber },
  paidOn: fromDbDate(p.paidOn),
  amount: p.amount,
  currency: p.currency,
  method: p.method,
  transactionRef: p.transactionRef,
  status: p.status,
});

export const PAYMENT_PERIODS = ["today", "month", "all"] as const;
export type PaymentPeriod = (typeof PAYMENT_PERIODS)[number];

export async function listPayments(
  db: PrismaClient,
  ctx: TenantContext,
  opts: { page: number; pageSize: number; q: string; period: PaymentPeriod; includeReversed: boolean },
): Promise<{ payments: PaymentListItem[]; total: number; collected: number }> {
  requireView(ctx);
  const sdb = scopedDb(db, ctx.schoolId);
  const school = await sdb.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timeZone: true } });
  const today = todayIn(school.timeZone);
  const and: Prisma.PaymentWhereInput[] = [];
  if (opts.period === "today") and.push({ paidOn: toDbDate(today) });
  if (opts.period === "month") and.push({ paidOn: { gte: toDbDate(`${today.slice(0, 7)}-01`) } });
  if (!opts.includeReversed) and.push({ status: "RECORDED" });
  for (const word of opts.q.split(/\s+/).filter(Boolean).slice(0, 5)) {
    and.push({
      OR: [
        { receiptNumber: { contains: word, mode: "insensitive" } },
        { transactionRef: { contains: word.toUpperCase() } },
        { student: { firstName: { contains: word, mode: "insensitive" } } },
        { student: { lastName: { contains: word, mode: "insensitive" } } },
        { student: { admissionNumber: { contains: word, mode: "insensitive" } } },
      ],
    });
  }
  const where: Prisma.PaymentWhereInput = { schoolId: ctx.schoolId, AND: and };
  const [rows, total, sum] = await Promise.all([
    sdb.payment.findMany({
      where,
      orderBy: [{ paidOn: "desc" }, { receiptNumber: "desc" }],
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
      include: { student: { select: studentSelect } },
    }),
    sdb.payment.count({ where }),
    sdb.payment.aggregate({ where: { AND: [where, { status: "RECORDED" }] }, _sum: { amount: true } }),
  ]);
  return { payments: rows.map(toListItem), total, collected: sum._sum.amount ?? 0 };
}

export type PaymentDetail = PaymentListItem & {
  payerName: string | null;
  note: string | null;
  recordedBy: string;
  createdAt: string;
  className: string | null;
  allocations: { invoiceId: string; invoiceNumber: string; title: string; amount: number; balanceNow: number }[];
  /** What the student still owes on all open invoices, right now. */
  studentBalance: number;
  reversal: { reason: string; by: string; at: string } | null;
  school: { name: string; address: string | null; phone: string | null; email: string | null };
  canReverse: boolean;
};

export async function getPayment(db: PrismaClient, ctx: TenantContext, paymentId: unknown): Promise<PaymentDetail> {
  requireView(ctx);
  return readPaymentDetail(db, ctx, { id: parseIdOrNotFound(paymentId) });
}

/**
 * Loads one payment of this school matching `where`, or throws NotFoundError.
 * NO permission check: the caller must check permission and add any row scope.
 */
export async function readPaymentDetail(db: PrismaClient, ctx: TenantContext, where: Prisma.PaymentWhereInput): Promise<PaymentDetail> {
  const sdb = scopedDb(db, ctx.schoolId);
  const p = await sdb.payment.findFirst({
    where: { ...where, schoolId: ctx.schoolId },
    include: {
      student: {
        select: {
          ...studentSelect,
          enrollments: { where: { status: "ACTIVE" }, orderBy: { startDate: "desc" }, take: 1, select: { class: { select: { name: true } } } },
        },
      },
      allocations: {
        orderBy: { createdAt: "asc" },
        include: { invoice: { select: { id: true, invoiceNumber: true, title: true, total: true, amountPaid: true, status: true } } },
      },
      recordedBy: { select: { name: true } },
      reversal: { include: { reversedBy: { select: { name: true } } } },
      school: { select: { name: true, address: true, phone: true, email: true } },
    },
  });
  if (!p) throw new NotFoundError();
  const owed = await sdb.studentInvoice.aggregate({
    where: { schoolId: ctx.schoolId, studentId: p.studentId, status: { in: ["ISSUED", "PARTIALLY_PAID"] } },
    _sum: { total: true, amountPaid: true },
  });
  return {
    ...toListItem(p),
    payerName: p.payerName,
    note: p.note,
    recordedBy: p.recordedBy.name,
    createdAt: p.createdAt.toISOString(),
    className: p.student.enrollments[0]?.class.name ?? null,
    allocations: p.allocations.map((a) => ({
      invoiceId: a.invoice.id,
      invoiceNumber: a.invoice.invoiceNumber,
      title: a.invoice.title,
      amount: a.amount,
      balanceNow: a.invoice.status === "VOID" ? 0 : a.invoice.total - a.invoice.amountPaid,
    })),
    studentBalance: (owed._sum.total ?? 0) - (owed._sum.amountPaid ?? 0),
    reversal: p.reversal ? { reason: p.reversal.reason, by: p.reversal.reversedBy.name, at: p.reversal.createdAt.toISOString() } : null,
    school: p.school,
    canReverse: can(ctx, REVERSE) && p.status === "RECORDED",
  };
}

/** A student's payments, newest first (for the student page). */
export async function listStudentPayments(db: PrismaClient, ctx: TenantContext, studentId: unknown): Promise<PaymentListItem[]> {
  requireView(ctx);
  const id = parseIdOrNotFound(studentId);
  const rows = await scopedDb(db, ctx.schoolId).payment.findMany({
    where: { schoolId: ctx.schoolId, studentId: id },
    orderBy: [{ paidOn: "desc" }, { receiptNumber: "desc" }],
    include: { student: { select: studentSelect } },
  });
  return rows.map(toListItem);
}

/** The payments that went towards one invoice (for the invoice page). */
export async function listInvoicePayments(db: PrismaClient, ctx: TenantContext, invoiceId: string) {
  requireView(ctx);
  const rows = await scopedDb(db, ctx.schoolId).paymentAllocation.findMany({
    where: { schoolId: ctx.schoolId, invoiceId },
    orderBy: { createdAt: "asc" },
    include: { payment: { select: { id: true, receiptNumber: true, paidOn: true, method: true, status: true } } },
  });
  return rows.map((a) => ({
    paymentId: a.payment.id,
    receiptNumber: a.payment.receiptNumber,
    paidOn: fromDbDate(a.payment.paidOn),
    method: a.payment.method,
    status: a.payment.status,
    amount: a.amount,
  }));
}

export type PaymentStudentOption = { id: string; name: string; admissionNumber: string; className: string | null; balance: number };

/** Find a student to take a payment from: by name or admission number. Shows what they owe. */
export async function searchPaymentStudents(db: PrismaClient, ctx: TenantContext, q: unknown): Promise<PaymentStudentOption[]> {
  requirePermission(ctx, RECORD);
  const term = typeof q === "string" ? q.trim().slice(0, 60) : "";
  if (term.length < 2) return [];
  const words = term.split(/\s+/).filter(Boolean).slice(0, 4);
  const rows = await scopedDb(db, ctx.schoolId).student.findMany({
    where: {
      schoolId: ctx.schoolId,
      AND: words.map((w) => ({
        OR: [
          { firstName: { contains: w, mode: "insensitive" as const } },
          { lastName: { contains: w, mode: "insensitive" as const } },
          { admissionNumber: { contains: w, mode: "insensitive" as const } },
        ],
      })),
    },
    take: 10,
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: {
      ...studentSelect,
      enrollments: { where: { status: "ACTIVE" }, orderBy: { startDate: "desc" }, take: 1, select: { class: { select: { name: true } } } },
      invoices: { where: { status: { in: ["ISSUED", "PARTIALLY_PAID"] } }, select: { total: true, amountPaid: true } },
    },
  });
  return rows.map((s) => ({
    id: s.id,
    name: fullName(s),
    admissionNumber: s.admissionNumber,
    className: s.enrollments[0]?.class.name ?? null,
    balance: s.invoices.reduce((sum, i) => sum + i.total - i.amountPaid, 0),
  }));
}

export type OpenInvoice = { id: string; invoiceNumber: string; title: string; dueDate: string; total: number; amountPaid: number; balance: number };

/** The student's unpaid invoices, oldest due first (for the payment form). */
export async function listOpenInvoices(db: PrismaClient, ctx: TenantContext, studentId: unknown): Promise<{ student: PaymentStudentOption; invoices: OpenInvoice[] } | null> {
  requirePermission(ctx, RECORD);
  const id = parseIdOrNotFound(studentId);
  const sdb = scopedDb(db, ctx.schoolId);
  const s = await sdb.student.findUnique({
    where: { id, schoolId: ctx.schoolId },
    select: {
      ...studentSelect,
      enrollments: { where: { status: "ACTIVE" }, orderBy: { startDate: "desc" }, take: 1, select: { class: { select: { name: true } } } },
    },
  });
  if (!s) return null;
  const rows = await sdb.studentInvoice.findMany({
    where: { schoolId: ctx.schoolId, studentId: id, status: { in: ["ISSUED", "PARTIALLY_PAID"] } },
    orderBy: [{ dueDate: "asc" }, { invoiceNumber: "asc" }],
  });
  const invoices = rows.map((i) => ({
    id: i.id,
    invoiceNumber: i.invoiceNumber,
    title: i.title,
    dueDate: fromDbDate(i.dueDate),
    total: i.total,
    amountPaid: i.amountPaid,
    balance: i.total - i.amountPaid,
  }));
  return {
    student: {
      id: s.id,
      name: fullName(s),
      admissionNumber: s.admissionNumber,
      className: s.enrollments[0]?.class.name ?? null,
      balance: invoices.reduce((sum, i) => sum + i.balance, 0),
    },
    invoices,
  };
}
