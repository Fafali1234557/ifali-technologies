import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { createAcademicYear } from "@/server/services/academic-calendar";
import { createClass } from "@/server/services/classes";
import { createInvoice, getInvoice, voidInvoice } from "@/server/services/invoices";
import {
  getPayment,
  listOpenInvoices,
  listPayments,
  recordPayment,
  reversePayment,
  searchPaymentStudents,
} from "@/server/services/payments";
import { createAdmission } from "@/server/services/students";
import { contextFor, createSchoolWithStaff } from "../support/factories";

type Staff = Awaited<ReturnType<typeof createSchoolWithStaff>>;
type Ctx = ReturnType<typeof contextFor>;

let A: Staff;
let B: Staff;
let acc: Ctx;
let accB: Ctx;
let classA: string;
let classB: string;

const PAID_ON = "2026-11-20";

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
        firstName: `Ama${tag}`,
        lastName: "Mensah",
        dateOfBirth: "2017-01-01",
        admissionDate: "2026-09-01",
        guardian: { fullName: "Parent", phone: "0240000000", relationship: "Mother" },
        admitNow: true,
        classId,
      }),
    )
  ).id;
}

/** An invoice of `cedis` for the student, due on `dueDate`. */
async function invoice(ctx: Ctx, studentId: string, cedis: string, dueDate = "2026-10-07") {
  return must(
    createInvoice(db, ctx, {
      studentId,
      feeStructureId: "",
      title: `Fees ${cedis}`,
      lines: [{ feeCategoryId: "", description: "Tuition", amount: cedis }],
      discount: { type: "none" },
      issueDate: "2026-09-07",
      dueDate,
    }),
  );
}

function pay(ctx: Ctx, studentId: string, amount: string, allocations: { invoiceId: string; amount: string }[], extra: Record<string, unknown> = {}) {
  return recordPayment(db, ctx, {
    studentId,
    amount,
    method: "CASH",
    transactionRef: "",
    payerName: "",
    note: "",
    paidOn: PAID_ON,
    idempotencyKey: randomUUID(),
    allocations,
    ...extra,
  });
}

beforeAll(async () => {
  A = await createSchoolWithStaff(db);
  B = await createSchoolWithStaff(db);
  acc = contextFor(A, "ACCOUNTANT");
  accB = contextFor(B, "ACCOUNTANT");
  const yA = (await must(createAcademicYear(db, contextFor(A, "SCHOOL_ADMIN"), { name: "2026/2027", startDate: "2026-09-01", endDate: "2027-07-31" }))).id;
  classA = (await must(createClass(db, contextFor(A, "SCHOOL_ADMIN"), { academicYearId: yA, name: "Basic 5" }))).id;
  const yB = (await must(createAcademicYear(db, contextFor(B, "SCHOOL_ADMIN"), { name: "2026/2027", startDate: "2026-09-01", endDate: "2027-07-31" }))).id;
  classB = (await must(createClass(db, contextFor(B, "SCHOOL_ADMIN"), { academicYearId: yB, name: "Basic 5" }))).id;
});
afterAll(async () => {
  await db.$disconnect();
});

describe("recording payments", () => {
  it("records a part payment, numbers the receipt and updates the invoice", async () => {
    const s = await admit(A, classA);
    const inv = await invoice(acc, s, "1000");
    const r = await must(pay(acc, s, "400", [{ invoiceId: inv.id, amount: "400" }]));
    expect(r.receiptNumber).toMatch(/^RCT-2026-\d{6}$/);
    expect(r.duplicate).toBe(false);

    const i = await getInvoice(db, acc, inv.id);
    expect(i).toMatchObject({ status: "PARTIALLY_PAID", amountPaid: 40000, balance: 60000 });
    const p = await getPayment(db, acc, r.id);
    expect(p).toMatchObject({ amount: 40000, status: "RECORDED", studentBalance: 60000, canReverse: true });
    expect(p.allocations).toEqual([expect.objectContaining({ invoiceNumber: inv.invoiceNumber, amount: 40000, balanceNow: 60000 })]);

    const audit = await db.auditLog.findFirst({ where: { schoolId: A.school.id, action: "payment.recorded", entityId: r.id } });
    expect(audit).not.toBeNull();
  });

  it("splits one payment over several invoices and marks a settled one PAID", async () => {
    const s = await admit(A, classA);
    const older = await invoice(acc, s, "300", "2026-09-30");
    const newer = await invoice(acc, s, "500", "2026-10-30");
    const open = await listOpenInvoices(db, acc, s);
    expect(open?.invoices.map((i) => i.id)).toEqual([older.id, newer.id]); // oldest due first
    expect(open?.student.balance).toBe(80000);

    await must(pay(acc, s, "450", [{ invoiceId: older.id, amount: "300" }, { invoiceId: newer.id, amount: "150" }]));
    expect((await getInvoice(db, acc, older.id)).status).toBe("PAID");
    expect(await getInvoice(db, acc, newer.id)).toMatchObject({ status: "PARTIALLY_PAID", balance: 35000 });
    expect((await listOpenInvoices(db, acc, s))?.invoices.map((i) => i.id)).toEqual([newer.id]);
  });

  it("refuses more than is owed, amounts that don't add up, and a future date", async () => {
    const s = await admit(A, classA);
    const inv = await invoice(acc, s, "100");
    expect(await pay(acc, s, "150", [{ invoiceId: inv.id, amount: "150" }])).toMatchObject({ ok: false, error: expect.stringContaining("more than") });
    expect(await pay(acc, s, "100", [{ invoiceId: inv.id, amount: "60" }])).toMatchObject({ ok: false, fieldErrors: { allocations: expect.any(String) } });
    expect(await pay(acc, s, "50", [{ invoiceId: inv.id, amount: "50" }], { paidOn: "2099-01-01" })).toMatchObject({
      ok: false,
      fieldErrors: { paidOn: expect.any(String) },
    });
    expect((await getInvoice(db, acc, inv.id)).amountPaid).toBe(0);
  });

  it("refuses another student's invoice and a void invoice", async () => {
    const s1 = await admit(A, classA);
    const s2 = await admit(A, classA);
    const inv2 = await invoice(acc, s2, "100");
    expect(await pay(acc, s1, "50", [{ invoiceId: inv2.id, amount: "50" }])).toMatchObject({ ok: false });

    const inv1 = await invoice(acc, s1, "100");
    await must(voidInvoice(db, acc, inv1.id, { reason: "Wrong amount" }));
    expect(await pay(acc, s1, "50", [{ invoiceId: inv1.id, amount: "50" }])).toMatchObject({ ok: false });
  });

  it("needs a reference for mobile money, and refuses the same reference twice", async () => {
    const s = await admit(A, classA);
    const inv = await invoice(acc, s, "500");
    const noRef = await pay(acc, s, "100", [{ invoiceId: inv.id, amount: "100" }], { method: "MOBILE_MONEY" });
    expect(noRef).toMatchObject({ ok: false, fieldErrors: { transactionRef: expect.any(String) } });

    const first = await must(pay(acc, s, "100", [{ invoiceId: inv.id, amount: "100" }], { method: "MOBILE_MONEY", transactionRef: "mp 2611.ab-01" }));
    const stored = await db.payment.findUniqueOrThrow({ where: { id: first.id } });
    expect(stored.transactionRef).toBe("MP2611.AB-01"); // spaces removed, capitals

    const again = await pay(acc, s, "100", [{ invoiceId: inv.id, amount: "100" }], { method: "MOBILE_MONEY", transactionRef: "MP2611.ab-01" });
    expect(again).toMatchObject({ ok: false, fieldErrors: { transactionRef: expect.stringContaining(first.receiptNumber) } });
    // The same reference under a different method is a different thing (e.g. a cheque number).
    await must(pay(acc, s, "100", [{ invoiceId: inv.id, amount: "100" }], { method: "CHEQUE", transactionRef: "MP2611.AB-01" }));
  });
});

describe("double submission and concurrency", () => {
  it("a repeated idempotency key returns the same receipt instead of a second payment", async () => {
    const s = await admit(A, classA);
    const inv = await invoice(acc, s, "1000");
    const input = {
      studentId: s,
      amount: "200",
      method: "CASH",
      paidOn: PAID_ON,
      idempotencyKey: randomUUID(),
      allocations: [{ invoiceId: inv.id, amount: "200" }],
    };
    const first = await must(recordPayment(db, acc, input));
    const second = await must(recordPayment(db, acc, input));
    expect(second).toEqual({ id: first.id, receiptNumber: first.receiptNumber, duplicate: true });
    expect((await getInvoice(db, acc, inv.id)).amountPaid).toBe(20000);
  });

  it("two clicks at the same moment record ONE payment", async () => {
    const s = await admit(A, classA);
    const inv = await invoice(acc, s, "1000");
    const input = {
      studentId: s,
      amount: "300",
      method: "CASH",
      paidOn: PAID_ON,
      idempotencyKey: randomUUID(),
      allocations: [{ invoiceId: inv.id, amount: "300" }],
    };
    const results = await Promise.all([recordPayment(db, acc, input), recordPayment(db, acc, input), recordPayment(db, acc, input)]);
    expect(results.every((r) => r.ok)).toBe(true);
    const ids = new Set(results.map((r) => (r.ok ? r.data.id : null)));
    expect(ids.size).toBe(1);
    expect(await db.payment.count({ where: { studentId: s } })).toBe(1);
    expect((await getInvoice(db, acc, inv.id)).amountPaid).toBe(30000);
  });

  it("two cashiers paying off the same balance at once: only one succeeds", async () => {
    const s = await admit(A, classA);
    const inv = await invoice(acc, s, "250");
    const [r1, r2] = await Promise.all([
      pay(acc, s, "250", [{ invoiceId: inv.id, amount: "250" }]),
      pay(acc, s, "250", [{ invoiceId: inv.id, amount: "250" }]),
    ]);
    expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1);
    expect(await getInvoice(db, acc, inv.id)).toMatchObject({ status: "PAID", amountPaid: 25000 });
  });
});

describe("reversing payments", () => {
  it("puts the money back on the invoices, keeps the receipt, and allows the reference again", async () => {
    const s = await admit(A, classA);
    const inv = await invoice(acc, s, "600");
    const p = await must(pay(acc, s, "600", [{ invoiceId: inv.id, amount: "600" }], { method: "MOBILE_MONEY", transactionRef: "REV12345" }));
    expect((await getInvoice(db, acc, inv.id)).status).toBe("PAID");

    expect(await reversePayment(db, acc, p.id, { reason: "no" })).toMatchObject({ ok: false, fieldErrors: { reason: expect.any(String) } });
    await must(reversePayment(db, acc, p.id, { reason: "Recorded on the wrong student" }));
    await must(reversePayment(db, acc, p.id, { reason: "Clicked twice" })); // already reversed: no-op

    expect(await getInvoice(db, acc, inv.id)).toMatchObject({ status: "ISSUED", amountPaid: 0, balance: 60000 });
    const detail = await getPayment(db, acc, p.id);
    expect(detail).toMatchObject({ status: "REVERSED", canReverse: false, reversal: { reason: "Recorded on the wrong student" } });
    expect(await db.paymentReversal.count({ where: { paymentId: p.id } })).toBe(1);

    // The reference may now be recorded again (e.g. on the right student).
    await must(pay(acc, s, "100", [{ invoiceId: inv.id, amount: "100" }], { method: "MOBILE_MONEY", transactionRef: "REV12345" }));
  });

  it("a paid invoice can't be voided until its payments are reversed", async () => {
    const s = await admit(A, classA);
    const inv = await invoice(acc, s, "100");
    const p = await must(pay(acc, s, "40", [{ invoiceId: inv.id, amount: "40" }]));
    expect(await voidInvoice(db, acc, inv.id, { reason: "Wrong student" })).toMatchObject({ ok: false });
    await must(reversePayment(db, acc, p.id, { reason: "Wrong student" }));
    await must(voidInvoice(db, acc, inv.id, { reason: "Wrong student" }));
  });
});

describe("who can do what", () => {
  it("only accountants record and reverse; admins can look; teachers and parents can't", async () => {
    const s = await admit(A, classA);
    const inv = await invoice(acc, s, "100");
    const admin = contextFor(A, "SCHOOL_ADMIN");
    await expect(pay(admin, s, "10", [{ invoiceId: inv.id, amount: "10" }])).rejects.toThrow(ForbiddenError);
    const p = await must(pay(acc, s, "10", [{ invoiceId: inv.id, amount: "10" }]));
    await expect(reversePayment(db, admin, p.id, { reason: "Not allowed" })).rejects.toThrow(ForbiddenError);
    expect((await getPayment(db, admin, p.id)).canReverse).toBe(false);
    await expect(listPayments(db, contextFor(A, "TEACHER"), { page: 1, pageSize: 10, q: "", period: "all", includeReversed: true })).rejects.toThrow(ForbiddenError);
    await expect(getPayment(db, contextFor(A, "PARENT"), p.id)).rejects.toThrow(ForbiddenError);
    await expect(searchPaymentStudents(db, admin, "Ama")).rejects.toThrow(ForbiddenError);
  });

  it("keeps schools apart", async () => {
    const sA = await admit(A, classA);
    const sB = await admit(B, classB);
    const invB = await invoice(accB, sB, "100");
    const pB = await must(pay(accB, sB, "100", [{ invoiceId: invB.id, amount: "100" }]));

    await expect(getPayment(db, acc, pB.id)).rejects.toThrow(NotFoundError);
    await expect(reversePayment(db, acc, pB.id, { reason: "Cross-school attempt" })).rejects.toThrow(NotFoundError);
    // A's accountant can't pay B's invoice, nor take money "from" B's student.
    expect(await pay(acc, sA, "10", [{ invoiceId: invB.id, amount: "10" }])).toMatchObject({ ok: false });
    expect(await pay(acc, sB, "10", [{ invoiceId: invB.id, amount: "10" }])).toMatchObject({ ok: false });
    const listA = await listPayments(db, acc, { page: 1, pageSize: 100, q: "", period: "all", includeReversed: true });
    expect(listA.payments.some((p) => p.id === pB.id)).toBe(false);
    expect(await listOpenInvoices(db, acc, sB)).toBeNull();
    expect((await getInvoice(db, accB, invB.id)).status).toBe("PAID");
  });

  it("lists payments with the amount collected (reversed ones not counted)", async () => {
    const s = await admit(A, classA);
    const inv = await invoice(acc, s, "1000");
    const keep = await must(pay(acc, s, "70", [{ invoiceId: inv.id, amount: "70" }]));
    const drop = await must(pay(acc, s, "30", [{ invoiceId: inv.id, amount: "30" }]));
    await must(reversePayment(db, acc, drop.id, { reason: "Typing mistake" }));
    const admissionNumber = (await db.student.findUniqueOrThrow({ where: { id: s } })).admissionNumber;
    const all = await listPayments(db, acc, { page: 1, pageSize: 10, q: admissionNumber, period: "all", includeReversed: true });
    expect(all.payments.map((p) => p.id).sort()).toEqual([keep.id, drop.id].sort());
    expect(all.collected).toBe(7000);
    const recorded = await listPayments(db, acc, { page: 1, pageSize: 10, q: admissionNumber, period: "all", includeReversed: false });
    expect(recorded.payments.map((p) => p.id)).toEqual([keep.id]);
  });
});

describe("the database itself protects payments", () => {
  it("refuses edits, deletes, late allocations and an amountPaid that doesn't match", async () => {
    const s = await admit(A, classA);
    const inv = await invoice(acc, s, "100");
    const other = await invoice(acc, s, "100");
    const p = await must(pay(acc, s, "50", [{ invoiceId: inv.id, amount: "50" }]));

    await expect(db.payment.update({ where: { id: p.id }, data: { amount: 1 } })).rejects.toThrow(/cannot be edited/);
    await expect(db.payment.delete({ where: { id: p.id } })).rejects.toThrow(/cannot be deleted/);
    await expect(
      db.paymentAllocation.create({ data: { schoolId: A.school.id, paymentId: p.id, invoiceId: other.id, amount: 10 } }),
    ).rejects.toThrow(/only be added when the payment is recorded/);
    await expect(db.paymentAllocation.deleteMany({ where: { paymentId: p.id } })).rejects.toThrow(/cannot be changed or deleted/);
    // Marking an invoice paid without a payment behind it fails at commit.
    await expect(
      db.studentInvoice.update({ where: { id: other.id }, data: { amountPaid: 10000, status: "PAID" } }),
    ).rejects.toThrow(/does not match its payments/);
    // Reversing without a reversal record fails at commit.
    await expect(db.payment.update({ where: { id: p.id }, data: { status: "REVERSED" } })).rejects.toThrow();
    expect((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("RECORDED");
  });
});
