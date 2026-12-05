import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { createAcademicYear, setCurrentAcademicYear } from "@/server/services/academic-calendar";
import { assignTeacher, createClass } from "@/server/services/classes";
import { getAdminDashboard, getFinanceDashboard, getTeacherDashboard } from "@/server/services/dashboards";
import { createInvoice, getInvoice, voidInvoice } from "@/server/services/invoices";
import {
  getMyFees,
  getMyInvoice,
  getMyReceipt,
  listMyChildren,
  listMyInvoicePayments,
  listParentAccounts,
  setGuardianPortalAccess,
} from "@/server/services/parent-portal";
import { recordPayment, reversePayment } from "@/server/services/payments";
import { createAdmission, getStudent } from "@/server/services/students";
import { contextFor, createMembership, createSchoolWithStaff, createUser } from "../support/factories";

type Staff = Awaited<ReturnType<typeof createSchoolWithStaff>>;
type Ctx = ReturnType<typeof contextFor>;

let A: Staff;
let B: Staff;
let admin: Ctx;
let acc: Ctx;
let parent: Ctx; // the first family's account
let otherParent: Ctx; // a second family in the same school
let classA: string;
let mine: { student: string; guardian: string; invoice: string; voided: string; payment: string; reversed: string };
let theirs: { student: string; guardian: string; invoice: string; payment: string };

async function must<T>(p: Promise<{ ok: true; data: T } | { ok: false; error: string; fieldErrors?: Record<string, string> }>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.fieldErrors ?? {})}`);
  return r.data;
}

async function admit(staff: Staff, classId: string, firstName: string) {
  const id = (
    await must(
      createAdmission(db, contextFor(staff, "SCHOOL_ADMIN"), {
        firstName,
        lastName: "Asante",
        dateOfBirth: "2017-01-01",
        admissionDate: "2026-09-01",
        guardian: { fullName: `${firstName}'s mother`, phone: "0240000000", relationship: "Mother" },
        admitNow: true,
        classId,
      }),
    )
  ).id;
  const guardian = (await getStudent(db, contextFor(staff, "SCHOOL_ADMIN"), id)).guardians[0]!.guardianId;
  return { id, guardian };
}

const invoice = (ctx: Ctx, studentId: string, cedis: string) =>
  must(
    createInvoice(db, ctx, {
      studentId,
      feeStructureId: "",
      title: `Fees ${cedis}`,
      lines: [{ feeCategoryId: "", description: "Tuition", amount: cedis }],
      discount: { type: "none" },
      issueDate: "2026-09-07",
      dueDate: "2026-10-07",
    }),
  );

const pay = (ctx: Ctx, studentId: string, invoiceId: string, cedis: string) =>
  must(
    recordPayment(db, ctx, {
      studentId,
      amount: cedis,
      method: "CASH",
      paidOn: "2026-11-20",
      idempotencyKey: randomUUID(),
      allocations: [{ invoiceId, amount: cedis }],
    }),
  );

beforeAll(async () => {
  A = await createSchoolWithStaff(db);
  B = await createSchoolWithStaff(db);
  admin = contextFor(A, "SCHOOL_ADMIN");
  acc = contextFor(A, "ACCOUNTANT");
  parent = contextFor(A, "PARENT");
  const u = await createUser(db);
  const m = await createMembership(db, { schoolId: A.school.id, userId: u.id, role: "PARENT" });
  otherParent = { ...parent, userId: u.id, membershipId: m.id };

  const year = (await must(createAcademicYear(db, admin, { name: "2026/2027", startDate: "2026-09-01", endDate: "2027-07-31" }))).id;
  await must(setCurrentAcademicYear(db, admin, year));
  classA = (await must(createClass(db, admin, { academicYearId: year, name: "Basic 3" }))).id;
  await must(assignTeacher(db, admin, classA, { membershipId: A.members.TEACHER.membership.id, isClassTeacher: true }));

  const kofi = await admit(A, classA, "Kofi");
  const inv = await invoice(acc, kofi.id, "1000");
  const voided = await invoice(acc, kofi.id, "50");
  await must(voidInvoice(db, acc, voided.id, { reason: "Staff-only reason" }));
  const p = await pay(acc, kofi.id, inv.id, "300");
  const r = await pay(acc, kofi.id, inv.id, "100");
  await must(reversePayment(db, acc, r.id, { reason: "Staff-only reversal note" }));
  mine = { student: kofi.id, guardian: kofi.guardian, invoice: inv.id, voided: voided.id, payment: p.id, reversed: r.id };

  const efua = await admit(A, classA, "Efua");
  const inv2 = await invoice(acc, efua.id, "800");
  const p2 = await pay(acc, efua.id, inv2.id, "200");
  theirs = { student: efua.id, guardian: efua.guardian, invoice: inv2.id, payment: p2.id };
});
afterAll(async () => {
  await db.$disconnect();
});

describe("linking a parent account to a guardian", () => {
  it("only admins link, only to active parent accounts of this school", async () => {
    expect((await listParentAccounts(db, admin)).map((a) => a.membershipId)).toEqual(
      expect.arrayContaining([parent.membershipId, otherParent.membershipId]),
    );
    await expect(setGuardianPortalAccess(db, acc, mine.guardian, parent.membershipId)).rejects.toThrow(ForbiddenError);
    expect(await setGuardianPortalAccess(db, admin, mine.guardian, A.members.TEACHER.membership.id)).toMatchObject({ ok: false });
    expect(await setGuardianPortalAccess(db, admin, mine.guardian, B.members.PARENT.membership.id)).toMatchObject({ ok: false });
    await expect(setGuardianPortalAccess(db, contextFor(B, "SCHOOL_ADMIN"), mine.guardian, B.members.PARENT.membership.id)).rejects.toThrow(NotFoundError);

    await must(setGuardianPortalAccess(db, admin, mine.guardian, parent.membershipId));
    await must(setGuardianPortalAccess(db, admin, theirs.guardian, otherParent.membershipId));
    const audit = await db.auditLog.findFirst({ where: { schoolId: A.school.id, action: "guardian.portal_linked", entityId: mine.guardian } });
    expect(audit).not.toBeNull();
    const shown = (await getStudent(db, admin, mine.student)).guardians[0]!;
    expect(shown.portalAccount).toMatchObject({ email: A.members.PARENT.user.email, active: true });
  });

  it("the database refuses a non-parent link and a role change while linked", async () => {
    await expect(db.guardian.update({ where: { id: mine.guardian }, data: { membershipId: A.members.ACCOUNTANT.membership.id } })).rejects.toThrow(
      /only a parent account/,
    );
    await expect(db.schoolMembership.update({ where: { id: parent.membershipId }, data: { role: "TEACHER" } })).rejects.toThrow(/unlink this parent/);
  });
});

describe("what a parent sees", () => {
  it("lists only their own children, with class, class teacher and balance", async () => {
    const { children } = await listMyChildren(db, parent);
    expect(children.map((c) => c.id)).toEqual([mine.student]);
    expect(children[0]).toMatchObject({ className: "Basic 3", classTeacher: A.members.TEACHER.user.name, balance: 70000, overdue: expect.any(Number) });
    expect((await listMyChildren(db, otherParent)).children.map((c) => c.id)).toEqual([theirs.student]);
    expect((await listMyChildren(db, contextFor(B, "PARENT"))).children).toEqual([]);
  });

  it("shows invoices (not void ones) and receipts (reversed ones marked)", async () => {
    const { children } = await getMyFees(db, parent);
    expect(children).toHaveLength(1);
    expect(children[0]!.invoices.map((i) => i.id)).toEqual([mine.invoice]);
    expect(children[0]!.balance).toBe(70000);
    expect(children[0]!.payments?.map((p) => [p.id, p.reversed]).sort()).toEqual(
      [
        [mine.payment, false],
        [mine.reversed, true],
      ].sort(),
    );
  });

  it("opens their own invoice and receipt, without staff notes", async () => {
    const inv = await getMyInvoice(db, parent, mine.invoice);
    expect(inv).toMatchObject({ invoiceNumber: expect.stringMatching(/^INV-/), canManage: false, voided: null, balance: 70000 });
    const r = await getMyReceipt(db, parent, mine.reversed);
    expect(r.reversal).toMatchObject({ reason: "", by: "" });
    expect(r.canReverse).toBe(false);
    expect((await listMyInvoicePayments(db, parent, mine.invoice)).length).toBe(2);
  });

  it("can't open another family's (or a void) invoice or receipt", async () => {
    await expect(getMyInvoice(db, parent, theirs.invoice)).rejects.toThrow(NotFoundError);
    await expect(getMyReceipt(db, parent, theirs.payment)).rejects.toThrow(NotFoundError);
    await expect(getMyInvoice(db, parent, mine.voided)).rejects.toThrow(NotFoundError);
    expect(await listMyInvoicePayments(db, parent, theirs.invoice)).toEqual([]);
    await expect(getMyInvoice(db, contextFor(B, "PARENT"), mine.invoice)).rejects.toThrow(NotFoundError);
  });

  it("parents can't use staff pages, and staff can't use the parent portal", async () => {
    await expect(getInvoice(db, parent, mine.invoice)).rejects.toThrow(ForbiddenError);
    await expect(listMyChildren(db, admin)).rejects.toThrow(ForbiddenError);
    await expect(getMyFees(db, acc)).rejects.toThrow(ForbiddenError);
    await expect(getAdminDashboard(db, parent)).rejects.toThrow(ForbiddenError);
    await expect(getFinanceDashboard(db, admin)).rejects.toThrow(ForbiddenError);
  });

  it("removing portal access takes the children away", async () => {
    await must(setGuardianPortalAccess(db, admin, theirs.guardian, null));
    expect((await listMyChildren(db, otherParent)).children).toEqual([]);
    await expect(getMyInvoice(db, otherParent, theirs.invoice)).rejects.toThrow(NotFoundError);
  });
});

describe("dashboards use real records", () => {
  it("admin: students, classes and money", async () => {
    const d = await getAdminDashboard(db, admin);
    expect(d.period).toMatchObject({ yearName: "2026/2027" });
    expect(d.students).toEqual({ admitted: 2, pending: 0, unplaced: 0 });
    expect(d.classes).toEqual({ current: 1, withoutClassTeacher: 0 });
    expect(d.staff).toMatchObject({ teachers: 1, accountants: 1, parents: 2, admins: 1 });
    // Owed: 1000 - 300 (Kofi) + 800 - 200 (Efua); all due 2026-10-07, so overdue now.
    expect(d.money).toMatchObject({ outstanding: 130000, openInvoices: 2, overdue: 130000, overdueInvoices: 2 });
    expect(d.money?.collectedThisMonth).toBeTypeOf("number");
  });

  it("accountant: collections and the most overdue invoices", async () => {
    const d = await getFinanceDashboard(db, acc);
    expect(d.money.outstanding).toBe(130000);
    expect(d.mostOverdue.map((i) => i.id).sort()).toEqual([mine.invoice, theirs.invoice].sort());
    expect(d.recentPayments.map((p) => p.id)).toEqual(expect.arrayContaining([mine.payment, theirs.payment]));
    expect(d.recentPayments.map((p) => p.id)).not.toContain(mine.reversed);
  });

  it("teacher: only their own classes", async () => {
    const d = await getTeacherDashboard(db, contextFor(A, "TEACHER"));
    expect(d.classes).toEqual([expect.objectContaining({ id: classA, students: 2, isClassTeacher: true })]);
    expect((await getTeacherDashboard(db, contextFor(B, "TEACHER"))).classes).toEqual([]);
  });
});
