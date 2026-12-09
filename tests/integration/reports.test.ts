import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError } from "@/server/errors";
import { createAcademicTerm, createAcademicYear, setCurrentAcademicTerm, setCurrentAcademicYear } from "@/server/services/academic-calendar";
import { createClass } from "@/server/services/classes";
import { createInvoice, voidInvoice } from "@/server/services/invoices";
import { recordPayment, reversePayment } from "@/server/services/payments";
import { getFinanceReport, monthsIn, resolveReportRange } from "@/server/services/reports";
import { createAdmission } from "@/server/services/students";
import { contextFor, createSchoolWithStaff } from "../support/factories";

type Staff = Awaited<ReturnType<typeof createSchoolWithStaff>>;
type Ctx = ReturnType<typeof contextFor>;

let A: Staff;
let B: Staff;
let acc: Ctx;
let accB: Ctx;

async function must<T>(p: Promise<{ ok: true; data: T } | { ok: false; error: string; fieldErrors?: Record<string, string> }>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.fieldErrors ?? {})}`);
  return r.data;
}

async function admit(staff: Staff, classId: string) {
  const tag = Math.random().toString(36).slice(2, 7);
  return (
    await must(
      createAdmission(db, contextFor(staff, "SCHOOL_ADMIN"), {
        firstName: `Kofi${tag}`,
        lastName: "Boateng",
        dateOfBirth: "2017-01-01",
        admissionDate: "2026-09-01",
        guardian: { fullName: "Parent", phone: "0240000000", relationship: "Father" },
        admitNow: true,
        classId,
      }),
    )
  ).id;
}

const invoice = (ctx: Ctx, studentId: string, cedis: string, issueDate: string, dueDate: string) =>
  must(
    createInvoice(db, ctx, {
      studentId,
      feeStructureId: "",
      title: `Fees ${cedis}`,
      lines: [{ feeCategoryId: "", description: "Tuition", amount: cedis }],
      discount: { type: "none" },
      issueDate,
      dueDate,
    }),
  );

const pay = (ctx: Ctx, studentId: string, invoiceId: string, cedis: string, paidOn: string, method = "CASH") =>
  must(
    recordPayment(db, ctx, {
      studentId,
      amount: cedis,
      method,
      transactionRef: method === "CASH" ? "" : `REF${randomUUID().slice(0, 8)}`,
      payerName: "",
      note: "",
      paidOn,
      idempotencyKey: randomUUID(),
      allocations: [{ invoiceId, amount: cedis }],
    }),
  );

beforeAll(async () => {
  A = await createSchoolWithStaff(db);
  B = await createSchoolWithStaff(db);
  acc = contextFor(A, "ACCOUNTANT");
  accB = contextFor(B, "ACCOUNTANT");
  const adminA = contextFor(A, "SCHOOL_ADMIN");
  const year = await must(createAcademicYear(db, adminA, { name: "2026/2027", startDate: "2026-09-01", endDate: "2027-07-31" }));
  await setCurrentAcademicYear(db, adminA, year.id);
  const term = await must(createAcademicTerm(db, adminA, year.id, { name: "Term 1", sequence: 1, startDate: "2026-09-07", endDate: "2026-12-18" }));
  await setCurrentAcademicTerm(db, adminA, term.id);
  const classA = (await must(createClass(db, adminA, { academicYearId: year.id, name: "Basic 4" }))).id;

  // School A, September to November 2026:
  //   Sep: invoice 1000 (paid 600 cash in Sep, 400 mobile money in Oct), invoice 500 voided
  //   Oct: invoice 800 (paid 300 cash in Oct, a 200 payment in Oct that was reversed)
  //   Nov: invoice 700, nothing paid, due 2026-11-15 (overdue)
  const s1 = await admit(A, classA);
  const s2 = await admit(A, classA);
  const i1 = await invoice(acc, s1, "1000", "2026-09-10", "2026-10-10");
  await pay(acc, s1, i1.id, "600", "2026-09-20");
  await pay(acc, s1, i1.id, "400", "2026-10-05", "MOBILE_MONEY");
  const iv = await invoice(acc, s2, "500", "2026-09-12", "2026-10-12");
  await must(voidInvoice(db, acc, iv.id, { reason: "Raised by mistake" }));
  const i2 = await invoice(acc, s2, "800", "2026-10-02", "2027-07-31");
  await pay(acc, s2, i2.id, "300", "2026-10-15");
  const wrong = await pay(acc, s2, i2.id, "200", "2026-10-16");
  await must(reversePayment(db, acc, wrong.id, { reason: "Recorded twice" }));
  await invoice(acc, s1, "700", "2026-11-01", "2026-11-15");

  // School B has its own money, which must never appear in A's report.
  const adminB = contextFor(B, "SCHOOL_ADMIN");
  const yB = await must(createAcademicYear(db, adminB, { name: "2026/2027", startDate: "2026-09-01", endDate: "2027-07-31" }));
  const classB = (await must(createClass(db, adminB, { academicYearId: yB.id, name: "Basic 4" }))).id;
  const sb = await admit(B, classB);
  const ib = await invoice(accB, sb, "9999", "2026-10-01", "2026-10-31");
  await pay(accB, sb, ib.id, "5000", "2026-10-02");
});
afterAll(async () => {
  await db.$disconnect();
});

describe("finance report figures", () => {
  it("adds up invoices and payments in a custom period, leaving out voided and reversed", async () => {
    const r = await getFinanceReport(db, acc, { preset: "custom", from: "2026-09-01", to: "2026-11-30" });
    expect(r.range).toEqual({ preset: "custom", from: "2026-09-01", to: "2026-11-30", error: null });
    expect(r.invoiced).toEqual({ count: 3, total: 250000, paid: 130000, balance: 120000, voidedCount: 1 });
    expect(r.received).toEqual({ count: 3, total: 130000, reversedCount: 1, reversedTotal: 20000 });
    expect(r.byMethod).toEqual([
      { method: "CASH", count: 2, total: 90000 },
      { method: "MOBILE_MONEY", count: 1, total: 40000 },
    ]);
    expect(r.byMonth).toEqual([
      { month: "2026-09", invoiced: 100000, received: 60000, payments: 1 },
      { month: "2026-10", invoiced: 80000, received: 70000, payments: 2 },
      { month: "2026-11", invoiced: 70000, received: 0, payments: 0 },
    ]);
  });

  it("only counts records inside the period", async () => {
    const r = await getFinanceReport(db, acc, { preset: "custom", from: "2026-10-01", to: "2026-10-31" });
    expect(r.invoiced).toMatchObject({ count: 1, total: 80000, paid: 30000, balance: 50000, voidedCount: 0 });
    expect(r.received).toMatchObject({ count: 2, total: 70000, reversedCount: 1 });
    expect(r.byMonth.map((x) => x.month)).toEqual(["2026-10"]);
  });

  it("shows what is still owed today, whatever the period", async () => {
    const r = await getFinanceReport(db, acc, { preset: "custom", from: "2026-01-01", to: "2026-01-31" });
    expect(r.invoiced.count).toBe(0);
    // 800 - 300 on the October invoice, plus the unpaid 700 (overdue since 15 Nov).
    expect(r.owedNow).toEqual({ total: 120000, invoices: 2, overdue: 70000, overdueInvoices: 1 });
  });

  it("uses the current term and year when asked", async () => {
    const term = await getFinanceReport(db, acc, { preset: "term" });
    expect(term.range).toMatchObject({ preset: "term", from: "2026-09-07", to: "2026-12-18", error: null });
    expect(term.current.term?.name).toBe("Term 1");
    const year = await getFinanceReport(db, acc, { preset: "year" });
    expect(year.range).toMatchObject({ from: "2026-09-01", to: "2027-07-31" });
    expect(year.byMonth).toHaveLength(11);
  });

  it("falls back to this month, with a reason, when School B has no current term", async () => {
    const r = await getFinanceReport(db, accB, { preset: "term" });
    expect(r.range.preset).toBe("month");
    expect(r.range.error).toMatch(/No current term/);
  });
});

describe("who can see the report", () => {
  it("lets school admins and accountants in", async () => {
    await expect(getFinanceReport(db, contextFor(A, "SCHOOL_ADMIN"), {})).resolves.toBeTruthy();
    await expect(getFinanceReport(db, acc, {})).resolves.toBeTruthy();
  });

  it("refuses teachers and parents", async () => {
    await expect(getFinanceReport(db, contextFor(A, "TEACHER"), {})).rejects.toThrow(ForbiddenError);
    await expect(getFinanceReport(db, contextFor(A, "PARENT"), {})).rejects.toThrow(ForbiddenError);
  });

  it("never mixes in another school's money", async () => {
    const b = await getFinanceReport(db, accB, { preset: "custom", from: "2026-09-01", to: "2026-11-30" });
    expect(b.invoiced).toMatchObject({ count: 1, total: 999900 });
    expect(b.received).toMatchObject({ count: 1, total: 500000 });
    const a = await getFinanceReport(db, acc, { preset: "custom", from: "2026-09-01", to: "2026-11-30" });
    expect(a.invoiced.total).toBe(250000);
  });
});

describe("report period rules", () => {
  const term = { name: "Term 1", startDate: "2026-09-07", endDate: "2026-12-18" };
  const year = { name: "2026/2027", startDate: "2026-09-01", endDate: "2027-07-31" };

  it("works out this month and last month, across a new year", () => {
    expect(resolveReportRange({}, "2026-12-06", term, year)).toEqual({ preset: "month", from: "2026-12-01", to: "2026-12-31", error: null });
    expect(resolveReportRange({ preset: "last-month" }, "2027-01-15", term, year)).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
    expect(resolveReportRange({ preset: "last-month" }, "2027-03-31", term, year)).toMatchObject({ from: "2027-02-01", to: "2027-02-28" });
  });

  it("refuses bad custom periods with a plain reason", () => {
    const bad = (from: string, to: string) => resolveReportRange({ preset: "custom", from, to }, "2026-12-06", term, year);
    expect(bad("", "").error).toMatch(/start and an end/);
    expect(bad("2026-02-30", "2026-03-01").error).toMatch(/start and an end/);
    expect(bad("2026-12-01", "2026-11-01").error).toMatch(/on or before/);
    expect(bad("2020-01-01", "2026-01-01").error).toMatch(/3 years/);
    expect(bad("2026-12-01", "2026-12-01")).toMatchObject({ preset: "custom", error: null });
  });

  it("ignores an unknown period name", () => {
    expect(resolveReportRange({ preset: "<script>" }, "2026-12-06", null, null)).toMatchObject({ preset: "month", error: null });
  });

  it("lists every month a period touches", () => {
    expect(monthsIn("2026-11-20", "2027-02-03")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(monthsIn("2026-12-01", "2026-12-31")).toEqual(["2026-12"]);
  });
});
