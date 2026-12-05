import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { PaymentMethod } from "@/generated/prisma/enums";
import { can, requirePermission } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";
import { fromDbDate, toDbDate } from "./academic-calendar";
import { fullName } from "./invoices";
import { todayIn } from "./sequences";

/**
 * Dashboard figures, calculated from the school's real records on every visit.
 * Each dashboard checks its own permission; finance figures appear only for people
 * allowed to see invoices / payments.
 */

const OPEN = ["ISSUED", "PARTIALLY_PAID"] as const;

async function schoolClock(db: PrismaClient, ctx: TenantContext) {
  const school = await scopedDb(db, ctx.schoolId).school.findUniqueOrThrow({
    where: { id: ctx.schoolId },
    select: { timeZone: true, currency: true },
  });
  const today = todayIn(school.timeZone);
  return { today, monthStart: `${today.slice(0, 7)}-01`, currency: school.currency };
}

async function currentPeriod(db: PrismaClient, ctx: TenantContext) {
  const sdb = scopedDb(db, ctx.schoolId);
  const year = await sdb.academicYear.findFirst({
    where: { schoolId: ctx.schoolId, isCurrent: true },
    select: { id: true, name: true, terms: { where: { isCurrent: true }, select: { name: true }, take: 1 } },
  });
  return year ? { yearId: year.id, yearName: year.name, termName: year.terms[0]?.name ?? null } : null;
}

export type MoneySummary = {
  currency: string;
  outstanding: number;
  openInvoices: number;
  overdue: number;
  overdueInvoices: number;
  /** null when this person may not see payments. */
  collectedToday: number | null;
  collectedThisMonth: number | null;
  paymentsThisMonth: number | null;
};

async function moneySummary(db: PrismaClient, ctx: TenantContext): Promise<MoneySummary> {
  const sdb = scopedDb(db, ctx.schoolId);
  const { today, monthStart, currency } = await schoolClock(db, ctx);
  const seesPayments = can(ctx, "payments.view") || can(ctx, "payments.record");
  const [open, late, todaySum, monthSum] = await Promise.all([
    sdb.studentInvoice.aggregate({ where: { schoolId: ctx.schoolId, status: { in: [...OPEN] } }, _sum: { total: true, amountPaid: true }, _count: true }),
    sdb.studentInvoice.aggregate({
      where: { schoolId: ctx.schoolId, status: { in: [...OPEN] }, dueDate: { lt: toDbDate(today) } },
      _sum: { total: true, amountPaid: true },
      _count: true,
    }),
    seesPayments ? sdb.payment.aggregate({ where: { schoolId: ctx.schoolId, status: "RECORDED", paidOn: toDbDate(today) }, _sum: { amount: true } }) : null,
    seesPayments
      ? sdb.payment.aggregate({ where: { schoolId: ctx.schoolId, status: "RECORDED", paidOn: { gte: toDbDate(monthStart) } }, _sum: { amount: true }, _count: true })
      : null,
  ]);
  return {
    currency,
    outstanding: (open._sum.total ?? 0) - (open._sum.amountPaid ?? 0),
    openInvoices: open._count,
    overdue: (late._sum.total ?? 0) - (late._sum.amountPaid ?? 0),
    overdueInvoices: late._count,
    collectedToday: todaySum ? (todaySum._sum.amount ?? 0) : null,
    collectedThisMonth: monthSum ? (monthSum._sum.amount ?? 0) : null,
    paymentsThisMonth: monthSum ? monthSum._count : null,
  };
}

// ── School admin ────────────────────────────────────────────────

export type AdminDashboard = {
  period: { yearName: string; termName: string | null } | null;
  students: { admitted: number; pending: number; unplaced: number };
  classes: { current: number; withoutClassTeacher: number } | null;
  staff: { teachers: number; accountants: number; parents: number; admins: number };
  money: MoneySummary | null;
};

export async function getAdminDashboard(db: PrismaClient, ctx: TenantContext): Promise<AdminDashboard> {
  requirePermission(ctx, "dashboard.admin");
  const sdb = scopedDb(db, ctx.schoolId);
  const period = await currentPeriod(db, ctx);
  const [admitted, pending, unplaced, classes, withoutCT, members, money] = await Promise.all([
    sdb.student.count({ where: { schoolId: ctx.schoolId, admissionStatus: "ADMITTED" } }),
    sdb.student.count({ where: { schoolId: ctx.schoolId, admissionStatus: "PENDING" } }),
    sdb.student.count({ where: { schoolId: ctx.schoolId, admissionStatus: "ADMITTED", enrollments: { none: { status: "ACTIVE" } } } }),
    period ? sdb.schoolClass.count({ where: { schoolId: ctx.schoolId, academicYearId: period.yearId, archivedAt: null } }) : null,
    period
      ? sdb.schoolClass.count({
          where: { schoolId: ctx.schoolId, academicYearId: period.yearId, archivedAt: null, teachers: { none: { isClassTeacher: true } } },
        })
      : null,
    sdb.schoolMembership.groupBy({ by: ["role"], where: { schoolId: ctx.schoolId, status: "ACTIVE" }, _count: { _all: true } }),
    can(ctx, "invoices.view") ? moneySummary(db, ctx) : null,
  ]);
  const count = (role: string) => members.find((m) => m.role === role)?._count._all ?? 0;
  return {
    period: period ? { yearName: period.yearName, termName: period.termName } : null,
    students: { admitted, pending, unplaced },
    classes: classes === null ? null : { current: classes, withoutClassTeacher: withoutCT ?? 0 },
    staff: { teachers: count("TEACHER"), accountants: count("ACCOUNTANT"), parents: count("PARENT"), admins: count("SCHOOL_ADMIN") },
    money,
  };
}

// ── Accountant ──────────────────────────────────────────────────

export type FinanceDashboard = {
  period: { yearName: string; termName: string | null } | null;
  money: MoneySummary;
  byMethod: { method: PaymentMethod; amount: number; count: number }[];
  recentPayments: { id: string; receiptNumber: string; studentName: string; paidOn: string; amount: number; method: PaymentMethod }[];
  mostOverdue: { id: string; invoiceNumber: string; studentId: string; studentName: string; dueDate: string; balance: number }[];
};

export async function getFinanceDashboard(db: PrismaClient, ctx: TenantContext): Promise<FinanceDashboard> {
  requirePermission(ctx, "dashboard.finance");
  const sdb = scopedDb(db, ctx.schoolId);
  const { today, monthStart } = await schoolClock(db, ctx);
  const name = { select: { firstName: true, middleName: true, lastName: true } } as const;
  const [period, money, methods, recent, overdue] = await Promise.all([
    currentPeriod(db, ctx),
    moneySummary(db, ctx),
    sdb.payment.groupBy({
      by: ["method"],
      where: { schoolId: ctx.schoolId, status: "RECORDED", paidOn: { gte: toDbDate(monthStart) } },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    sdb.payment.findMany({
      where: { schoolId: ctx.schoolId, status: "RECORDED" },
      orderBy: [{ createdAt: "desc" }],
      take: 5,
      include: { student: name },
    }),
    sdb.studentInvoice.findMany({
      where: { schoolId: ctx.schoolId, status: { in: [...OPEN] }, dueDate: { lt: toDbDate(today) } },
      orderBy: [{ dueDate: "asc" }, { invoiceNumber: "asc" }],
      take: 5,
      include: { student: name },
    }),
  ]);
  return {
    period: period ? { yearName: period.yearName, termName: period.termName } : null,
    money,
    byMethod: methods
      .map((m) => ({ method: m.method, amount: m._sum.amount ?? 0, count: m._count._all }))
      .sort((a, b) => b.amount - a.amount),
    recentPayments: recent.map((p) => ({
      id: p.id,
      receiptNumber: p.receiptNumber,
      studentName: fullName(p.student),
      paidOn: fromDbDate(p.paidOn),
      amount: p.amount,
      method: p.method,
    })),
    mostOverdue: overdue.map((i) => ({
      id: i.id,
      invoiceNumber: i.invoiceNumber,
      studentId: i.studentId,
      studentName: fullName(i.student),
      dueDate: fromDbDate(i.dueDate),
      balance: i.total - i.amountPaid,
    })),
  };
}

// ── Teacher ─────────────────────────────────────────────────────

export type TeacherDashboard = {
  period: { yearName: string; termName: string | null } | null;
  classes: { id: string; name: string; yearName: string; students: number; isClassTeacher: boolean }[];
  totalStudents: number;
};

export async function getTeacherDashboard(db: PrismaClient, ctx: TenantContext): Promise<TeacherDashboard> {
  requirePermission(ctx, "dashboard.teacher");
  const sdb = scopedDb(db, ctx.schoolId);
  const [period, rows] = await Promise.all([
    currentPeriod(db, ctx),
    sdb.classTeacher.findMany({
      where: { schoolId: ctx.schoolId, membershipId: ctx.membershipId, class: { archivedAt: null } },
      orderBy: [{ class: { academicYear: { startDate: "desc" } } }, { class: { name: "asc" } }],
      select: {
        isClassTeacher: true,
        class: {
          select: {
            id: true,
            name: true,
            academicYear: { select: { name: true } },
            _count: { select: { enrollments: { where: { status: "ACTIVE", student: { admissionStatus: "ADMITTED" } } } } },
          },
        },
      },
    }),
  ]);
  const classes = rows.map((r) => ({
    id: r.class.id,
    name: r.class.name,
    yearName: r.class.academicYear.name,
    students: r.class._count.enrollments,
    isClassTeacher: r.isClassTeacher,
  }));
  return {
    period: period ? { yearName: period.yearName, termName: period.termName } : null,
    classes,
    totalStudents: classes.reduce((s, c) => s + c.students, 0),
  };
}
