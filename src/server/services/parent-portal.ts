import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { AdmissionStatus } from "@/generated/prisma/enums";
import { writeAudit } from "@/server/audit/audit";
import { NotFoundError } from "@/server/errors";
import { can, requirePermission } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";
import { fromDbDate } from "./academic-calendar";
import { translateKnownDbError, type DbRule } from "./db-errors";
import { parseIdOrNotFound } from "./ids";
import { fullName, readInvoiceDetail, type InvoiceDetail } from "./invoices";
import { readPaymentDetail, type PaymentDetail } from "./payments";
import { fail, ok, type ActionResult } from "./result";
import { todayIn } from "./sequences";

/**
 * The parent portal for ONE school.
 *
 * - A school admin links a guardian record to a PARENT account. Only then can that account
 *   see the guardian's children. The database refuses a link to any other kind of account.
 * - Every read here is scoped to "students linked to a guardian whose account is the signed-in
 *   membership". A parent asking for another family's child, invoice or receipt gets
 *   NotFoundError, exactly as if it did not exist.
 * - Parents never see staff-only notes (why an invoice was voided or a payment reversed).
 */

const DB_RULES: DbRule[] = [
  { match: "only a parent account can be linked", message: "Choose a parent account.", field: "membershipId" },
];

// ── Linking (school admins) ─────────────────────────────────────

export type ParentAccountOption = { membershipId: string; name: string; email: string; linkedGuardians: number };

/** Active parent accounts of this school, to link to a guardian. */
export async function listParentAccounts(db: PrismaClient, ctx: TenantContext): Promise<ParentAccountOption[]> {
  requirePermission(ctx, "students.manage");
  const rows = await scopedDb(db, ctx.schoolId).schoolMembership.findMany({
    where: { schoolId: ctx.schoolId, role: "PARENT", status: "ACTIVE" },
    orderBy: { user: { name: "asc" } },
    select: { id: true, user: { select: { name: true, email: true } }, _count: { select: { guardians: true } } },
  });
  return rows.map((m) => ({ membershipId: m.id, name: m.user.name, email: m.user.email, linkedGuardians: m._count.guardians }));
}

/** Gives a guardian portal access through a parent account (membershipId), or removes it (null). */
export async function setGuardianPortalAccess(db: PrismaClient, ctx: TenantContext, guardianId: unknown, membershipId: unknown): Promise<ActionResult> {
  requirePermission(ctx, "students.manage");
  const id = parseIdOrNotFound(guardianId);
  const target = membershipId === null || membershipId === "" ? null : typeof membershipId === "string" ? membershipId : undefined;
  if (target === undefined) return fail("Choose a parent account.", { membershipId: "Choose a parent account." });

  try {
    return await scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const g = await tx.guardian.findUnique({ where: { id, schoolId: ctx.schoolId } });
      if (!g) throw new NotFoundError();
      if (g.membershipId === target) return ok();
      let account: { email: string } | null = null;
      if (target) {
        // Another school's account looks the same as one that does not exist.
        const m = /^[0-9a-f-]{36}$/i.test(target)
          ? await tx.schoolMembership.findUnique({ where: { id: target, schoolId: ctx.schoolId }, include: { user: { select: { email: true } } } })
          : null;
        if (!m || m.role !== "PARENT" || m.status !== "ACTIVE") return fail("Choose an active parent account.", { membershipId: "Choose an active parent account." });
        account = { email: m.user.email };
      }
      await tx.guardian.update({ where: { id, schoolId: ctx.schoolId }, data: { membershipId: target } });
      await writeAudit(tx, {
        action: target ? "guardian.portal_linked" : "guardian.portal_unlinked",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "Guardian",
        entityId: id,
        metadata: { guardian: g.fullName, account: account?.email ?? null },
      });
      return ok();
    });
  } catch (error) {
    return translateKnownDbError(error, DB_RULES);
  }
}

// ── What a parent may see ───────────────────────────────────────

/** Children a parent sees: linked through a guardian record to their account. */
const VISIBLE_STATUSES: AdmissionStatus[] = ["ADMITTED", "WITHDRAWN"];

function linkedStudents(ctx: TenantContext): Prisma.StudentWhereInput {
  return {
    schoolId: ctx.schoolId,
    admissionStatus: { in: VISIBLE_STATUSES },
    guardians: { some: { guardian: { membershipId: ctx.membershipId } } },
  };
}

export type MyChild = {
  id: string;
  name: string;
  admissionNumber: string;
  status: AdmissionStatus;
  className: string | null;
  yearName: string | null;
  classTeacher: string | null;
  /** What is still owed, or null if this account may not see fees. */
  balance: number | null;
  overdue: number | null;
};

export async function listMyChildren(db: PrismaClient, ctx: TenantContext): Promise<{ children: MyChild[]; currency: string }> {
  requirePermission(ctx, "children.view.linked");
  const sdb = scopedDb(db, ctx.schoolId);
  const seesFees = can(ctx, "invoices.view.linked");
  const school = await sdb.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timeZone: true, currency: true } });
  const today = todayIn(school.timeZone);
  const rows = await sdb.student.findMany({
    where: linkedStudents(ctx),
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      admissionNumber: true,
      admissionStatus: true,
      enrollments: {
        where: { status: "ACTIVE" },
        orderBy: { startDate: "desc" },
        take: 1,
        select: {
          academicYear: { select: { name: true } },
          class: {
            select: {
              name: true,
              teachers: { where: { isClassTeacher: true }, take: 1, select: { membership: { select: { user: { select: { name: true } } } } } },
            },
          },
        },
      },
      invoices: seesFees ? { where: { status: { in: ["ISSUED", "PARTIALLY_PAID"] } }, select: { total: true, amountPaid: true, dueDate: true } } : false,
    },
  });
  return {
    currency: school.currency,
    children: rows.map((s) => {
      const e = s.enrollments[0];
      const open = s.invoices ?? null;
      return {
        id: s.id,
        name: fullName(s),
        admissionNumber: s.admissionNumber,
        status: s.admissionStatus,
        className: e?.class.name ?? null,
        yearName: e?.academicYear.name ?? null,
        classTeacher: e?.class.teachers[0]?.membership.user.name ?? null,
        balance: open ? open.reduce((sum, i) => sum + i.total - i.amountPaid, 0) : null,
        overdue: open ? open.filter((i) => fromDbDate(i.dueDate) < today).reduce((sum, i) => sum + i.total - i.amountPaid, 0) : null,
      };
    }),
  };
}

export type MyFeesChild = {
  id: string;
  name: string;
  admissionNumber: string;
  balance: number;
  invoices: { id: string; invoiceNumber: string; title: string; dueDate: string; total: number; amountPaid: number; balance: number; status: "ISSUED" | "PARTIALLY_PAID" | "PAID"; overdue: boolean }[];
  payments: { id: string; receiptNumber: string; paidOn: string; amount: number; method: string; reversed: boolean }[] | null;
};

/** Every linked child's invoices (not cancelled ones) and receipts. */
export async function getMyFees(db: PrismaClient, ctx: TenantContext): Promise<{ children: MyFeesChild[]; currency: string }> {
  requirePermission(ctx, "invoices.view.linked");
  const seesPayments = can(ctx, "payments.view.linked");
  const sdb = scopedDb(db, ctx.schoolId);
  const school = await sdb.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timeZone: true, currency: true } });
  const today = todayIn(school.timeZone);
  const rows = await sdb.student.findMany({
    where: linkedStudents(ctx),
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      admissionNumber: true,
      invoices: { where: { status: { not: "VOID" } }, orderBy: [{ dueDate: "desc" }, { invoiceNumber: "desc" }] },
      payments: seesPayments ? { orderBy: [{ paidOn: "desc" }, { receiptNumber: "desc" }] } : false,
    },
  });
  return {
    currency: school.currency,
    children: rows.map((s) => {
      const invoices = s.invoices.map((i) => {
        const open = i.status === "ISSUED" || i.status === "PARTIALLY_PAID";
        return {
          id: i.id,
          invoiceNumber: i.invoiceNumber,
          title: i.title,
          dueDate: fromDbDate(i.dueDate),
          total: i.total,
          amountPaid: i.amountPaid,
          balance: open ? i.total - i.amountPaid : 0,
          status: i.status as "ISSUED" | "PARTIALLY_PAID" | "PAID",
          overdue: open && fromDbDate(i.dueDate) < today,
        };
      });
      return {
        id: s.id,
        name: fullName(s),
        admissionNumber: s.admissionNumber,
        balance: invoices.reduce((sum, i) => sum + i.balance, 0),
        invoices,
        payments: s.payments
          ? s.payments.map((p) => ({
              id: p.id,
              receiptNumber: p.receiptNumber,
              paidOn: fromDbDate(p.paidOn),
              amount: p.amount,
              method: p.method,
              reversed: p.status === "REVERSED",
            }))
          : null,
      };
    }),
  };
}

/** One of the parent's children's invoices. Void invoices and staff notes are not shown. */
export async function getMyInvoice(db: PrismaClient, ctx: TenantContext, invoiceId: unknown): Promise<InvoiceDetail> {
  requirePermission(ctx, "invoices.view.linked");
  const inv = await readInvoiceDetail(db, ctx, { id: parseIdOrNotFound(invoiceId), status: { not: "VOID" }, student: linkedStudents(ctx) });
  return { ...inv, voided: null, canManage: false };
}

/** One of the parent's children's receipts. A reversed one is shown as cancelled, without the staff note. */
export async function getMyReceipt(db: PrismaClient, ctx: TenantContext, paymentId: unknown): Promise<PaymentDetail> {
  requirePermission(ctx, "payments.view.linked");
  const p = await readPaymentDetail(db, ctx, { id: parseIdOrNotFound(paymentId), student: linkedStudents(ctx) });
  return { ...p, reversal: p.reversal ? { reason: "", by: "", at: p.reversal.at } : null, canReverse: false };
}

/** The payments towards one of the parent's invoices (for the invoice page). */
export async function listMyInvoicePayments(db: PrismaClient, ctx: TenantContext, invoiceId: string) {
  requirePermission(ctx, "payments.view.linked");
  const rows = await scopedDb(db, ctx.schoolId).paymentAllocation.findMany({
    where: { schoolId: ctx.schoolId, invoiceId, invoice: { student: linkedStudents(ctx) } },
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
