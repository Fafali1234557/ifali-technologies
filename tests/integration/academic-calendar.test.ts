import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import {
  createAcademicTerm,
  createAcademicYear,
  deleteAcademicTerm,
  deleteAcademicYear,
  listAcademicCalendar,
  setCurrentAcademicTerm,
  setCurrentAcademicYear,
  toDbDate,
  updateAcademicTerm,
  updateAcademicYear,
} from "@/server/services/academic-calendar";
import { contextFor, createSchoolWithStaff } from "../support/factories";

let A: Awaited<ReturnType<typeof createSchoolWithStaff>>;
let B: Awaited<ReturnType<typeof createSchoolWithStaff>>;
let adminA: ReturnType<typeof contextFor>;
let adminB: ReturnType<typeof contextFor>;

async function mustCreateYear(ctx: ReturnType<typeof contextFor>, name: string, startDate: string, endDate: string) {
  const r = await createAcademicYear(db, ctx, { name, startDate, endDate });
  if (!r.ok) throw new Error(`year not created: ${r.error}`);
  return r.data.id;
}

async function mustCreateTerm(ctx: ReturnType<typeof contextFor>, yearId: string, name: string, sequence: number, startDate: string, endDate: string) {
  const r = await createAcademicTerm(db, ctx, yearId, { name, sequence, startDate, endDate });
  if (!r.ok) throw new Error(`term not created: ${r.error}`);
  return r.data.id;
}

beforeAll(async () => {
  A = await createSchoolWithStaff(db);
  B = await createSchoolWithStaff(db);
  adminA = contextFor(A, "SCHOOL_ADMIN");
  adminB = contextFor(B, "SCHOOL_ADMIN");
});

afterAll(async () => {
  await db.$disconnect();
});

describe("academic years", () => {
  it("creates a year and audits it", async () => {
    const id = await mustCreateYear(adminA, "2024/2025", "2024-09-02", "2025-07-25");
    const audit = await db.auditLog.findFirst({ where: { schoolId: A.school.id, action: "academic.year.created", entityId: id } });
    expect(audit).not.toBeNull();
  });

  it("explains overlapping years and duplicate names", async () => {
    const overlap = await createAcademicYear(db, adminA, { name: "Overlap", startDate: "2025-07-01", endDate: "2026-06-30" });
    expect(overlap).toMatchObject({ ok: false, error: "These dates overlap another academic year." });
    const dup = await createAcademicYear(db, adminA, { name: "2024/2025", startDate: "2030-09-01", endDate: "2031-07-01" });
    expect(dup).toMatchObject({ ok: false, fieldErrors: { name: "Another academic year already has this name." } });
  });

  it("lets two schools use the same names and dates", async () => {
    await expect(mustCreateYear(adminB, "2024/2025", "2024-09-02", "2025-07-25")).resolves.toBeTypeOf("string");
  });
});

describe("terms", () => {
  let yearId: string;

  beforeAll(async () => {
    yearId = await mustCreateYear(adminA, "2026/2027", "2026-09-07", "2027-07-23");
  });

  it("supports any number of terms (here, four)", async () => {
    await mustCreateTerm(adminA, yearId, "Term 1", 1, "2026-09-07", "2026-11-20");
    await mustCreateTerm(adminA, yearId, "Term 2", 2, "2026-11-30", "2027-02-12");
    await mustCreateTerm(adminA, yearId, "Term 3", 3, "2027-02-22", "2027-05-07");
    await mustCreateTerm(adminA, yearId, "Term 4", 4, "2027-05-17", "2027-07-23");
    const year = (await listAcademicCalendar(db, adminA)).find((y) => y.id === yearId)!;
    expect(year.terms.map((t) => t.sequence)).toEqual([1, 2, 3, 4]);
  });

  it("explains each refused term", async () => {
    const outside = await createAcademicTerm(db, adminA, yearId, { name: "X", sequence: 9, startDate: "2027-07-01", endDate: "2027-08-30" });
    expect(outside).toMatchObject({ ok: false, error: "The term's dates must be inside its academic year." });
    const overlap = await createAcademicTerm(db, adminA, yearId, { name: "X", sequence: 9, startDate: "2026-11-15", endDate: "2026-11-25" });
    expect(overlap).toMatchObject({ ok: false, error: "These dates overlap another term in this year." });
    const seq = await createAcademicTerm(db, adminA, yearId, { name: "X", sequence: 2, startDate: "2026-11-21", endDate: "2026-11-25" });
    expect(seq).toMatchObject({ ok: false, fieldErrors: { sequence: "Another term in this year already has this position." } });
  });

  it("will not shrink a year so that its terms fall outside it", async () => {
    const r = await updateAcademicYear(db, adminA, yearId, { name: "2026/2027", startDate: "2026-10-01", endDate: "2027-07-23" });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("must still include all of its terms") });
  });

  it("will not delete a year that still has terms", async () => {
    expect(await deleteAcademicYear(db, adminA, yearId)).toMatchObject({ ok: false, error: "Delete this year's terms first." });
  });

  it("edits and deletes a term", async () => {
    const termId = await mustCreateTerm(adminA, yearId, "Mid-year camp", 5, "2027-02-15", "2027-02-19");
    expect((await updateAcademicTerm(db, adminA, termId, { name: "Camp", sequence: 5, startDate: "2027-02-15", endDate: "2027-02-20" })).ok).toBe(true);
    expect((await deleteAcademicTerm(db, adminA, termId)).ok).toBe(true);
    expect(await db.academicTerm.findUnique({ where: { id: termId } })).toBeNull();
  });
});

describe("current year and term", () => {
  it("making a term current also makes its year current, and there is only one of each", async () => {
    const y1 = await mustCreateYear(adminB, "2027/2028", "2027-09-06", "2028-07-21");
    const y2 = await mustCreateYear(adminB, "2028/2029", "2028-09-04", "2029-07-20");
    const t1 = await mustCreateTerm(adminB, y1, "Term 1", 1, "2027-09-06", "2027-12-10");
    const t2 = await mustCreateTerm(adminB, y2, "Term 1", 1, "2028-09-04", "2028-12-08");

    expect((await setCurrentAcademicTerm(db, adminB, t1)).ok).toBe(true);
    let years = await listAcademicCalendar(db, adminB);
    expect(years.filter((y) => y.isCurrent).map((y) => y.id)).toEqual([y1]);

    expect((await setCurrentAcademicTerm(db, adminB, t2)).ok).toBe(true);
    years = await listAcademicCalendar(db, adminB);
    expect(years.filter((y) => y.isCurrent).map((y) => y.id)).toEqual([y2]);
    expect(years.flatMap((y) => y.terms).filter((t) => t.isCurrent).map((t) => t.id)).toEqual([t2]);

    // Moving the current YEAR back clears the term that belonged to the other year.
    expect((await setCurrentAcademicYear(db, adminB, y1)).ok).toBe(true);
    years = await listAcademicCalendar(db, adminB);
    expect(years.filter((y) => y.isCurrent).map((y) => y.id)).toEqual([y1]);
    expect(years.flatMap((y) => y.terms).some((t) => t.isCurrent)).toBe(false);
  });

  it("the database refuses a current term outside the current year, even without the app", async () => {
    const y = await mustCreateYear(adminA, "2031/2032", "2031-09-01", "2032-07-01");
    const t = await mustCreateTerm(adminA, y, "Term 1", 1, "2031-09-01", "2031-12-01");
    await expect(db.academicTerm.update({ where: { id: t }, data: { isCurrent: true } })).rejects.toThrow(
      /current term must belong to the current academic year/,
    );
  });
});

describe("tenant isolation for the calendar", () => {
  let yearOfB: string;
  let termOfB: string;

  beforeAll(async () => {
    yearOfB = await mustCreateYear(adminB, "B private year", "2035-09-01", "2036-07-01");
    termOfB = await mustCreateTerm(adminB, yearOfB, "B term", 1, "2035-09-01", "2035-12-01");
  });

  it("School A's admin cannot see, change, delete or use School B's years and terms", async () => {
    expect((await listAcademicCalendar(db, adminA)).some((y) => y.id === yearOfB)).toBe(false);

    const yearInput = { name: "Taken over", startDate: "2035-09-01", endDate: "2036-07-01" };
    await expect(updateAcademicYear(db, adminA, yearOfB, yearInput)).rejects.toThrow(NotFoundError);
    await expect(deleteAcademicYear(db, adminA, yearOfB)).rejects.toThrow(NotFoundError);
    await expect(setCurrentAcademicYear(db, adminA, yearOfB)).rejects.toThrow(NotFoundError);
    await expect(
      createAcademicTerm(db, adminA, yearOfB, { name: "Injected", sequence: 2, startDate: "2036-01-05", endDate: "2036-03-01" }),
    ).rejects.toThrow(NotFoundError);

    const termInput = { name: "Taken over", sequence: 1, startDate: "2035-09-01", endDate: "2035-12-01" };
    await expect(updateAcademicTerm(db, adminA, termOfB, termInput)).rejects.toThrow(NotFoundError);
    await expect(deleteAcademicTerm(db, adminA, termOfB)).rejects.toThrow(NotFoundError);
    await expect(setCurrentAcademicTerm(db, adminA, termOfB)).rejects.toThrow(NotFoundError);

    const year = await db.academicYear.findUniqueOrThrow({ where: { id: yearOfB }, include: { terms: true } });
    expect(year.name).toBe("B private year");
    expect(year.isCurrent).toBe(false);
    expect(year.terms.map((t) => t.name)).toEqual(["B term"]);
  });

  it("the database refuses a term that links School A to School B's year", async () => {
    await expect(
      db.academicTerm.create({
        data: { schoolId: A.school.id, academicYearId: yearOfB, name: "Cross", sequence: 7, startDate: toDbDate("2035-10-01"), endDate: toDbDate("2035-10-10") },
      }),
    ).rejects.toThrow();
  });

  it("treats malformed ids as not found", async () => {
    await expect(deleteAcademicYear(db, adminA, "'; DROP TABLE academic_years; --")).rejects.toThrow(NotFoundError);
    await expect(setCurrentAcademicTerm(db, adminA, 42)).rejects.toThrow(NotFoundError);
  });
});

describe("permissions", () => {
  it("teachers and accountants can view the calendar but not change it", async () => {
    for (const role of ["TEACHER", "ACCOUNTANT"] as const) {
      const ctx = contextFor(A, role);
      await expect(listAcademicCalendar(db, ctx)).resolves.toBeInstanceOf(Array);
      await expect(createAcademicYear(db, ctx, { name: "Nope", startDate: "2040-09-01", endDate: "2041-07-01" })).rejects.toThrow(ForbiddenError);
    }
  });

  it("parents cannot view the calendar management data", async () => {
    await expect(listAcademicCalendar(db, contextFor(A, "PARENT"))).rejects.toThrow(ForbiddenError);
  });
});
