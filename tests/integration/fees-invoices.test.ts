import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { createAcademicTerm, createAcademicYear } from "@/server/services/academic-calendar";
import { createClass } from "@/server/services/classes";
import {
  createFeeCategory,
  createFeeStructure,
  duplicateFeeStructure,
  getFeeStructure,
  listFeeStructures,
  setFeeCategoryArchived,
  setFeeStructureStatus,
  updateFeeStructure,
} from "@/server/services/fees";
import {
  createInvoice,
  getInvoice,
  getStudentAccount,
  issueClassInvoices,
  listInvoices,
  searchInvoiceStudents,
  voidInvoice,
} from "@/server/services/invoices";
import { createAdmission } from "@/server/services/students";
import { contextFor, createSchoolWithStaff } from "../support/factories";

type Staff = Awaited<ReturnType<typeof createSchoolWithStaff>>;
type Ctx = ReturnType<typeof contextFor>;

let A: Staff;
let B: Staff;
let accA: Ctx;
let adminA: Ctx;
let yearA: string;
let termA: string;
let classA: string;
let tuition: string;
let pta: string;
let structure: string;
let bStudent: string;
let bStructure: string;

const DATES = { issueDate: "2026-09-07", dueDate: "2026-10-07" };

async function must<T>(p: Promise<{ ok: true; data: T } | { ok: false; error: string; fieldErrors?: Record<string, string> }>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.fieldErrors ?? {})}`);
  return r.data;
}

async function admit(staff: Staff, classId: string | null) {
  const tag = Math.random().toString(36).slice(2, 7);
  return (
    await must(
      createAdmission(db, contextFor(staff, "SCHOOL_ADMIN"), {
        firstName: `Kojo${tag}`,
        lastName: "Boateng",
        dateOfBirth: "2017-01-01",
        admissionDate: "2026-09-01",
        guardian: { fullName: "Parent", phone: "0240000000", relationship: "Father" },
        admitNow: true,
        classId: classId ?? "",
      }),
    )
  ).id;
}

async function setUpSchool(staff: Staff) {
  const admin = contextFor(staff, "SCHOOL_ADMIN");
  const year = (await must(createAcademicYear(db, admin, { name: "2026/2027", startDate: "2026-09-01", endDate: "2027-07-31" }))).id;
  const term = (await must(createAcademicTerm(db, admin, year, { name: "Term 1", sequence: 1, startDate: "2026-09-07", endDate: "2026-12-11" }))).id;
  const cls = (await must(createClass(db, admin, { academicYearId: year, name: "Basic 4" }))).id;
  const t = (await must(createFeeCategory(db, admin, { name: "Tuition" }))).id;
  const p = (await must(createFeeCategory(db, admin, { name: "PTA dues" }))).id;
  return { year, term, cls, t, p };
}

beforeAll(async () => {
  A = await createSchoolWithStaff(db);
  B = await createSchoolWithStaff(db);
  accA = contextFor(A, "ACCOUNTANT");
  adminA = contextFor(A, "SCHOOL_ADMIN");
  ({ year: yearA, term: termA, cls: classA, t: tuition, p: pta } = await setUpSchool(A));
  structure = (
    await must(
      createFeeStructure(db, adminA, {
        name: "Basic 4 – Term 1",
        academicYearId: yearA,
        academicTermId: termA,
        classId: classA,
        items: [
          { feeCategoryId: tuition, description: "Tuition", amount: "1,500.00" },
          { feeCategoryId: pta, description: "PTA dues", amount: "50.5" },
        ],
      }),
    )
  ).id;
  const b = await setUpSchool(B);
  bStudent = await admit(B, b.cls);
  bStructure = (
    await must(
      createFeeStructure(db, contextFor(B, "SCHOOL_ADMIN"), {
        name: "B fees",
        academicYearId: b.year,
        academicTermId: "",
        classId: "",
        items: [{ feeCategoryId: b.t, description: "Tuition", amount: "100" }],
      }),
    )
  ).id;
  await must(setFeeStructureStatus(db, contextFor(B, "SCHOOL_ADMIN"), bStructure, "ACTIVE"));
});
afterAll(async () => {
  await db.$disconnect();
});

describe("fee structures", () => {
  it("stores amounts as whole pesewas and totals them", async () => {
    const s = await getFeeStructure(db, accA, structure);
    expect(s.items.map((i) => i.amount)).toEqual([150000, 5050]);
    expect(s.total).toBe(155050);
    expect(s.status).toBe("DRAFT");
    expect(s.editable).toBe(true);
  });

  it("refuses a term or class from another year, and another school's category", async () => {
    const other = (await must(createAcademicYear(db, adminA, { name: "2030/2031", startDate: "2030-09-01", endDate: "2031-07-31" }))).id;
    const bad = await createFeeStructure(db, adminA, {
      name: "Mixed",
      academicYearId: other,
      academicTermId: termA,
      classId: "",
      items: [{ feeCategoryId: tuition, description: "x", amount: "1" }],
    });
    expect(bad).toMatchObject({ ok: false, fieldErrors: { academicTermId: expect.any(String) } });

    const bCategory = (await db.feeCategory.findFirstOrThrow({ where: { schoolId: B.school.id } })).id;
    const cross = await createFeeStructure(db, adminA, {
      name: "Cross",
      academicYearId: yearA,
      academicTermId: "",
      classId: "",
      items: [{ feeCategoryId: bCategory, description: "x", amount: "1" }],
    });
    expect(cross).toMatchObject({ ok: false });
  });

  it("refuses bad amounts", async () => {
    for (const amount of ["0", "-5", "1.234", "abc", "100000.01", 0.5]) {
      const r = await createFeeStructure(db, adminA, {
        name: `Bad ${String(amount)}`,
        academicYearId: yearA,
        academicTermId: "",
        classId: "",
        items: [{ feeCategoryId: tuition, description: "x", amount }],
      });
      expect(r.ok).toBe(false);
    }
  });

  it("archived categories can't be used for new fees", async () => {
    const old = (await must(createFeeCategory(db, adminA, { name: "Old levy" }))).id;
    await must(setFeeCategoryArchived(db, adminA, old, true));
    const r = await createFeeStructure(db, adminA, {
      name: "Uses old",
      academicYearId: yearA,
      academicTermId: "",
      classId: "",
      items: [{ feeCategoryId: old, description: "x", amount: "1" }],
    });
    expect(r).toMatchObject({ ok: false });
  });

  it("teachers and parents can't see fees; only fee managers can change them", async () => {
    await expect(listFeeStructures(db, contextFor(A, "TEACHER"), { academicYearId: null, statuses: ["ACTIVE"] })).rejects.toThrow(ForbiddenError);
    await expect(createFeeCategory(db, contextFor(A, "PARENT"), { name: "Sneaky" })).rejects.toThrow(ForbiddenError);
  });

  it("another school's structure is not found", async () => {
    await expect(getFeeStructure(db, accA, bStructure)).rejects.toThrow(NotFoundError);
    await expect(setFeeStructureStatus(db, adminA, bStructure, "ARCHIVED")).rejects.toThrow(NotFoundError);
  });
});

describe("issuing invoices", () => {
  it("only ACTIVE structures can be invoiced", async () => {
    const student = await admit(A, classA);
    const r = await createInvoice(db, accA, { studentId: student, feeStructureId: structure, title: "T1", lines: [], discount: { type: "none" }, ...DATES });
    expect(r).toMatchObject({ ok: false, fieldErrors: { feeStructureId: "Choose an active fee structure." } });
    await must(setFeeStructureStatus(db, adminA, structure, "ACTIVE"));
  });

  it("copies the structure's lines, applies a percentage discount (rounded down) and numbers the invoice", async () => {
    const student = await admit(A, classA);
    const { id, invoiceNumber } = await must(
      createInvoice(db, accA, {
        studentId: student,
        feeStructureId: structure,
        title: "Term 1 fees",
        lines: [{ feeCategoryId: "", description: "Exercise books", amount: "25" }],
        discount: { type: "percent", percent: "10", reason: "Sibling discount" },
        ...DATES,
      }),
    );
    expect(invoiceNumber).toMatch(/^INV-2026-\d{6}$/);
    const inv = await getInvoice(db, accA, id);
    expect(inv.subtotal).toBe(155050 + 2500);
    expect(inv.discountTotal).toBe(15755); // 10% of 157550 = 15755
    expect(inv.total).toBe(157550 - 15755);
    expect(inv.balance).toBe(inv.total);
    expect(inv.status).toBe("ISSUED");
    expect(inv.items.map((i) => i.kind)).toEqual(["CHARGE", "CHARGE", "CHARGE", "DISCOUNT"]);
    expect(inv.items.at(-1)?.description).toBe("Sibling discount (10%)");
    expect(inv.term).toBe("Term 1");
    expect(await db.auditLog.findFirst({ where: { action: "invoice.issued", entityId: id } })).not.toBeNull();
  });

  it("one invoice per student per structure; voiding frees the slot", async () => {
    const student = await admit(A, classA);
    const input = { studentId: student, feeStructureId: structure, title: "T1", lines: [], discount: { type: "none" }, ...DATES };
    const first = await must(createInvoice(db, accA, input));
    expect(await createInvoice(db, accA, input)).toMatchObject({ ok: false, fieldErrors: { feeStructureId: expect.stringMatching(/already has an invoice/) } });
    await must(voidInvoice(db, accA, first.id, { reason: "Wrong discount" }));
    await must(createInvoice(db, accA, input));
    const account = await getStudentAccount(db, accA, student);
    expect(account.invoices).toHaveLength(2);
    expect(account.billed).toBe(155050);
    expect(account.balance).toBe(155050);
  });

  it("a discount can't exceed the charges; a 100% discount is settled at once", async () => {
    const student = await admit(A, classA);
    const base = { studentId: student, feeStructureId: "", title: "Uniform", lines: [{ feeCategoryId: "", description: "Uniform", amount: "100" }], ...DATES };
    expect(await createInvoice(db, accA, { ...base, discount: { type: "amount", amount: "100.01", reason: "Too much" } })).toMatchObject({ ok: false });
    const full = await must(createInvoice(db, accA, { ...base, discount: { type: "percent", percent: 100, reason: "Scholarship" } }));
    expect((await getInvoice(db, accA, full.id)).status).toBe("PAID");
  });

  it("refuses pending students and other schools' students and structures", async () => {
    const pending = (
      await must(
        createAdmission(db, adminA, {
          firstName: "Pending",
          lastName: "Kid",
          dateOfBirth: "2017-01-01",
          admissionDate: "2026-09-01",
          guardian: { fullName: "P", phone: "0240000000", relationship: "Mother" },
        }),
      )
    ).id;
    const base = { feeStructureId: "", title: "X", lines: [{ feeCategoryId: "", description: "X", amount: "1" }], discount: { type: "none" }, ...DATES };
    expect(await createInvoice(db, accA, { ...base, studentId: pending })).toMatchObject({ ok: false, fieldErrors: { studentId: expect.any(String) } });
    expect(await createInvoice(db, accA, { ...base, studentId: bStudent })).toMatchObject({ ok: false, fieldErrors: { studentId: expect.any(String) } });
    const mine = await admit(A, classA);
    expect(await createInvoice(db, accA, { ...base, studentId: mine, feeStructureId: bStructure, lines: [] })).toMatchObject({
      ok: false,
      fieldErrors: { feeStructureId: expect.any(String) },
    });
  });

  it("only the accountant (invoices.manage) can issue or void; admins can view", async () => {
    const student = await admit(A, classA);
    const input = { studentId: student, feeStructureId: "", title: "X", lines: [{ feeCategoryId: "", description: "X", amount: "1" }], discount: { type: "none" }, ...DATES };
    await expect(createInvoice(db, adminA, input)).rejects.toThrow(ForbiddenError);
    await expect(createInvoice(db, contextFor(A, "TEACHER"), input)).rejects.toThrow(ForbiddenError);
    const { id } = await must(createInvoice(db, accA, input));
    expect((await getInvoice(db, adminA, id)).canManage).toBe(false);
    await expect(voidInvoice(db, adminA, id, { reason: "Not allowed" })).rejects.toThrow(ForbiddenError);
    await expect(getInvoice(db, contextFor(A, "TEACHER"), id)).rejects.toThrow(ForbiddenError);
  });

  it("School A can't see or void School B's invoices", async () => {
    const bInv = await must(
      createInvoice(db, contextFor(B, "ACCOUNTANT"), { studentId: bStudent, feeStructureId: bStructure, title: "B", lines: [], discount: { type: "none" }, ...DATES }),
    );
    await expect(getInvoice(db, accA, bInv.id)).rejects.toThrow(NotFoundError);
    await expect(voidInvoice(db, accA, bInv.id, { reason: "Cross school" })).rejects.toThrow(NotFoundError);
    await expect(getStudentAccount(db, accA, bStudent)).rejects.toThrow(NotFoundError);
    // Numbers are per school (A may have its own INV-2026-000001), so check B's invoice itself never shows.
    const listed = await listInvoices(db, accA, { page: 1, pageSize: 100, q: bInv.invoiceNumber, filter: "all" });
    expect(listed.invoices.some((i) => i.id === bInv.id)).toBe(false);
    expect((await searchInvoiceStudents(db, accA, "Kojo")).some((s) => s.id === bStudent)).toBe(false);
  });
});

describe("invoicing a whole class", () => {
  it("invoices every current student once; running again only picks up new students", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const cls = (await must(createClass(db, admin, { academicYearId: yearA, name: `Class ${Math.random()}` }))).id;
    const s = (
      await must(
        createFeeStructure(db, admin, {
          name: `Whole class ${Math.random()}`,
          academicYearId: yearA,
          academicTermId: termA,
          classId: cls,
          items: [{ feeCategoryId: tuition, description: "Tuition", amount: "1000" }],
        }),
      )
    ).id;
    await must(setFeeStructureStatus(db, admin, s, "ACTIVE"));
    await Promise.all([admit(A, cls), admit(A, cls), admit(A, cls)]);

    const first = await must(issueClassInvoices(db, accA, { feeStructureId: s, classId: cls, ...DATES }));
    expect(first).toEqual({ created: 3, skipped: 0, totalBilled: 300000 });

    await admit(A, cls);
    const second = await must(issueClassInvoices(db, accA, { feeStructureId: s, classId: cls, ...DATES }));
    expect(second).toEqual({ created: 1, skipped: 3, totalBilled: 100000 });

    // The structure now has invoices: it can't be edited or go back to draft, but can be duplicated.
    const edit = await updateFeeStructure(db, admin, s, {
      name: "Changed",
      academicYearId: yearA,
      academicTermId: "",
      classId: "",
      items: [{ feeCategoryId: tuition, description: "Tuition", amount: "2000" }],
    });
    expect(edit).toMatchObject({ ok: false });
    expect(await setFeeStructureStatus(db, admin, s, "DRAFT")).toMatchObject({ ok: false });
    const copy = await must(duplicateFeeStructure(db, admin, s));
    const c = await getFeeStructure(db, admin, copy.id);
    expect(c).toMatchObject({ status: "DRAFT", total: 100000, invoiceCount: 0, editable: true });
    expect(c.name).toMatch(/\(copy\)$/);
  });

  it("refuses a class that doesn't match the structure", async () => {
    const other = (await must(createClass(db, adminA, { academicYearId: yearA, name: `Other ${Math.random()}` }))).id;
    expect(await issueClassInvoices(db, accA, { feeStructureId: structure, classId: other, ...DATES })).toMatchObject({
      ok: false,
      fieldErrors: { classId: "This fee structure is for a different class." },
    });
  });
});

describe("the database protects invoices even if the app had a bug", () => {
  async function anInvoice() {
    const student = await admit(A, classA);
    return must(
      createInvoice(db, accA, {
        studentId: student,
        feeStructureId: "",
        title: "Protected",
        lines: [{ feeCategoryId: "", description: "Fee", amount: "10" }],
        discount: { type: "none" },
        ...DATES,
      }),
    );
  }

  it("amounts can't be changed, lines can't be added later, and invoices can't be deleted", async () => {
    const { id } = await anInvoice();
    await expect(db.studentInvoice.update({ where: { id }, data: { total: 1, subtotal: 1 } })).rejects.toThrow(/cannot be edited/);
    await expect(
      db.invoiceItem.create({ data: { schoolId: A.school.id, invoiceId: id, description: "Sneaky", kind: "CHARGE", amount: 100 } }),
    ).rejects.toThrow(/only be added when the invoice is created/);
    await expect(db.invoiceItem.deleteMany({ where: { invoiceId: id } })).rejects.toThrow(/cannot be changed or deleted/);
    await expect(db.studentInvoice.delete({ where: { id } })).rejects.toThrow(/cannot be deleted/);
  });

  it("amountPaid can never exceed the total, and a void invoice is final", async () => {
    const { id } = await anInvoice();
    await expect(db.studentInvoice.update({ where: { id }, data: { amountPaid: 1001, status: "PAID" } })).rejects.toThrow();
    await must(voidInvoice(db, accA, id, { reason: "Testing void" }));
    await expect(db.studentInvoice.update({ where: { id }, data: { voidReason: "changed" } })).rejects.toThrow(/void invoice cannot be changed/);
  });

  it("totals must match the lines", async () => {
    const student = await admit(A, classA);
    await expect(
      db.$transaction(async (tx) => {
        const inv = await tx.studentInvoice.create({
          data: {
            schoolId: A.school.id,
            invoiceNumber: `TEST-${Math.random()}`,
            studentId: student,
            title: "Bad maths",
            issueDate: new Date("2026-09-07"),
            dueDate: new Date("2026-10-07"),
            subtotal: 5000,
            total: 5000,
            createdById: A.members.ACCOUNTANT.user.id,
          },
        });
        await tx.invoiceItem.create({ data: { schoolId: A.school.id, invoiceId: inv.id, description: "Only 10", kind: "CHARGE", amount: 1000 } });
      }),
    ).rejects.toThrow(/totals do not match/);
  });
});

describe("listing", () => {
  it("filters outstanding / overdue / void and sums what is owed", async () => {
    const student = await admit(A, classA);
    const past = await must(
      createInvoice(db, accA, {
        studentId: student,
        feeStructureId: "",
        title: `Overdue ${Math.random()}`,
        lines: [{ feeCategoryId: "", description: "Old fee", amount: "20" }],
        discount: { type: "none" },
        issueDate: "2026-01-05",
        dueDate: "2026-01-31",
      }),
    );
    const overdue = await listInvoices(db, accA, { page: 1, pageSize: 100, q: past.invoiceNumber, filter: "overdue" });
    expect(overdue.invoices.map((i) => i.id)).toEqual([past.id]);
    expect(overdue.invoices[0]?.overdue).toBe(true);
    expect(overdue.outstanding).toBe(2000);
    expect((await listInvoices(db, accA, { page: 1, pageSize: 100, q: past.invoiceNumber, filter: "void" })).total).toBe(0);
  });
});
