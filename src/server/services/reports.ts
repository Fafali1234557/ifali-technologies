import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { PaymentMethod } from "@/generated/prisma/enums";
import { requirePermission } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";
import { scopedRead } from "@/server/tenant/scoped-db";
import { fromDbDate, toDbDate } from "./academic-calendar";
import { todayIn } from "./sequences";

/**
 * Finance reports, calculated from the school's real invoices and payments on every visit.
 * Everything is read in ONE transaction (scopedRead), so all figures come from the same moment.
 *
 * What counts:
 * - "Invoiced" = invoices whose ISSUE date is in the period, voided invoices left out.
 * - "Received" = payments whose PAID-ON date is in the period, reversed payments left out
 *   (shown separately, so the totals match the Payments page).
 * - "Still owed" is always as of today, across every unpaid invoice, whatever the period.
 */

export const REPORT_PRESETS = ["month", "last-month", "term", "year", "custom"] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number];

/** The longest custom period allowed, so one report never reads years of records day by day. */
export const MAX_REPORT_DAYS = 3 * 366;

const OPEN = ["ISSUED", "PARTIALLY_PAID"] as const;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export type ReportRange = {
  preset: ReportPreset;
  from: string;
  to: string;
  /** Set when the requested period could not be used and the report fell back to this month. */
  error: string | null;
};

type Period = { name: string; startDate: string; endDate: string } | null;

const isRealDate = (s: string) => ISO.test(s) && fromDbDate(toDbDate(s)) === s;
const daysBetween = (from: string, to: string) => Math.round((toDbDate(to).getTime() - toDbDate(from).getTime()) / 86_400_000);

function monthBounds(year: number, month0: number) {
  const start = new Date(Date.UTC(year, month0, 1));
  const end = new Date(Date.UTC(year, month0 + 1, 0));
  return { from: fromDbDate(start), to: fromDbDate(end) };
}

/**
 * Works out the report period from what the URL asked for. Never throws: anything it cannot
 * use falls back to this month, with a plain-language reason.
 */
export function resolveReportRange(
  input: { preset?: string; from?: string; to?: string },
  today: string,
  term: Period,
  year: Period,
): ReportRange {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const thisMonth = { preset: "month" as const, ...monthBounds(y, m - 1), error: null };
  const fallback = (error: string): ReportRange => ({ ...thisMonth, error });
  const preset = (REPORT_PRESETS as readonly string[]).includes(input.preset ?? "") ? (input.preset as ReportPreset) : "month";

  switch (preset) {
    case "month":
      return thisMonth;
    case "last-month":
      return { preset, ...monthBounds(y, m - 2), error: null };
    case "term":
      return term ? { preset, from: term.startDate, to: term.endDate, error: null } : fallback("No current term is set, so this month is shown instead.");
    case "year":
      return year ? { preset, from: year.startDate, to: year.endDate, error: null } : fallback("No current academic year is set, so this month is shown instead.");
    case "custom": {
      const from = input.from ?? "";
      const to = input.to ?? "";
      if (!isRealDate(from) || !isRealDate(to)) return fallback("Choose both a start and an end date.");
      if (from > to) return fallback("The start date must be on or before the end date.");
      if (daysBetween(from, to) > MAX_REPORT_DAYS) return fallback("Choose a period of 3 years or less.");
      return { preset, from, to, error: null };
    }
  }
}

/** Every calendar month ("2026-09") that the period touches, in order. */
export function monthsIn(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number) as [number, number];
  const last = to.slice(0, 7);
  for (;;) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    out.push(key);
    if (key >= last) return out;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
}

export type FinanceReport = {
  currency: string;
  today: string;
  range: ReportRange;
  current: { term: Period; year: Period };
  invoiced: {
    count: number;
    total: number;
    /** Paid so far towards the invoices issued in the period (by any payment, on any date). */
    paid: number;
    balance: number;
    voidedCount: number;
  };
  received: {
    count: number;
    total: number;
    reversedCount: number;
    reversedTotal: number;
  };
  /** As of today, whatever the period. */
  owedNow: { total: number; invoices: number; overdue: number; overdueInvoices: number };
  byMethod: { method: PaymentMethod; count: number; total: number }[];
  byMonth: { month: string; invoiced: number; received: number; payments: number }[];
};

export async function getFinanceReport(
  db: PrismaClient,
  ctx: TenantContext,
  input: { preset?: string; from?: string; to?: string },
): Promise<FinanceReport> {
  requirePermission(ctx, "reports.finance");
  const schoolId = ctx.schoolId;

  return scopedRead(db, schoolId, async (tx) => {
    const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timeZone: true, currency: true } });
    const today = todayIn(school.timeZone);
    const yearRow = await tx.academicYear.findFirst({
      where: { schoolId, isCurrent: true },
      select: {
        name: true,
        startDate: true,
        endDate: true,
        terms: { where: { isCurrent: true }, select: { name: true, startDate: true, endDate: true }, take: 1 },
      },
    });
    const asPeriod = (p: { name: string; startDate: Date; endDate: Date } | undefined | null): Period =>
      p ? { name: p.name, startDate: fromDbDate(p.startDate), endDate: fromDbDate(p.endDate) } : null;
    const year = asPeriod(yearRow);
    const term = asPeriod(yearRow?.terms[0]);

    const range = resolveReportRange(input, today, term, year);
    const between = { gte: toDbDate(range.from), lte: toDbDate(range.to) };

    const inv = await tx.studentInvoice.aggregate({
      where: { schoolId, issueDate: between, status: { not: "VOID" } },
      _sum: { total: true, amountPaid: true },
      _count: true,
    });
    const voided = await tx.studentInvoice.count({ where: { schoolId, issueDate: between, status: "VOID" } });
    const paid = await tx.payment.aggregate({
      where: { schoolId, paidOn: between, status: "RECORDED" },
      _sum: { amount: true },
      _count: true,
    });
    const reversed = await tx.payment.aggregate({
      where: { schoolId, paidOn: between, status: "REVERSED" },
      _sum: { amount: true },
      _count: true,
    });
    const open = await tx.studentInvoice.aggregate({
      where: { schoolId, status: { in: [...OPEN] } },
      _sum: { total: true, amountPaid: true },
      _count: true,
    });
    const late = await tx.studentInvoice.aggregate({
      where: { schoolId, status: { in: [...OPEN] }, dueDate: { lt: toDbDate(today) } },
      _sum: { total: true, amountPaid: true },
      _count: true,
    });
    const methods = await tx.payment.groupBy({
      by: ["method"],
      where: { schoolId, paidOn: between, status: "RECORDED" },
      _sum: { amount: true },
      _count: { _all: true },
    });
    // One row per day at most (the period is capped), folded into months below.
    const payDays = await tx.payment.groupBy({
      by: ["paidOn"],
      where: { schoolId, paidOn: between, status: "RECORDED" },
      _sum: { amount: true },
      _count: { _all: true },
    });
    const invDays = await tx.studentInvoice.groupBy({
      by: ["issueDate"],
      where: { schoolId, issueDate: between, status: { not: "VOID" } },
      _sum: { total: true },
    });

    const months = new Map(monthsIn(range.from, range.to).map((month) => [month, { month, invoiced: 0, received: 0, payments: 0 }]));
    for (const d of payDays) {
      const row = months.get(fromDbDate(d.paidOn).slice(0, 7));
      if (row) {
        row.received += d._sum.amount ?? 0;
        row.payments += d._count._all;
      }
    }
    for (const d of invDays) {
      const row = months.get(fromDbDate(d.issueDate).slice(0, 7));
      if (row) row.invoiced += d._sum.total ?? 0;
    }

    const invTotal = inv._sum.total ?? 0;
    const invPaid = inv._sum.amountPaid ?? 0;
    return {
      currency: school.currency,
      today,
      range,
      current: { term, year },
      invoiced: { count: inv._count, total: invTotal, paid: invPaid, balance: invTotal - invPaid, voidedCount: voided },
      received: {
        count: paid._count,
        total: paid._sum.amount ?? 0,
        reversedCount: reversed._count,
        reversedTotal: reversed._sum.amount ?? 0,
      },
      owedNow: {
        total: (open._sum.total ?? 0) - (open._sum.amountPaid ?? 0),
        invoices: open._count,
        overdue: (late._sum.total ?? 0) - (late._sum.amountPaid ?? 0),
        overdueInvoices: late._count,
      },
      byMethod: methods
        .map((x) => ({ method: x.method, count: x._count._all, total: x._sum.amount ?? 0 }))
        .sort((a, b) => b.total - a.total),
      byMonth: [...months.values()],
    };
  });
}
