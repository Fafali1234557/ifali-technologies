import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { createAcademicYear } from "@/server/services/academic-calendar";
import {
  assignTeacher,
  createClass,
  getClass,
  listAssignableTeachers,
  listClasses,
  removeTeacher,
  setClassArchived,
  setClassTeacher,
  updateClass,
} from "@/server/services/classes";
import { setMembershipStatus } from "@/server/services/members";
import { contextFor, createMembership, createSchoolWithStaff, createUser } from "../support/factories";

type Staff = Awaited<ReturnType<typeof createSchoolWithStaff>>;
let A: Staff;
let B: Staff;
let yearA: string;
let yearA2: string;
let yearB: string;

async function mustYear(staff: Staff, name: string, start: string, end: string) {
  const r = await createAcademicYear(db, contextFor(staff, "SCHOOL_ADMIN"), { name, startDate: start, endDate: end });
  if (!r.ok) throw new Error(r.error);
  return r.data.id;
}

async function mustClass(staff: Staff, academicYearId: string, name: string, extra: Record<string, unknown> = {}) {
  const r = await createClass(db, contextFor(staff, "SCHOOL_ADMIN"), { academicYearId, name, ...extra });
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.fieldErrors)}`);
  return r.data.id;
}

beforeAll(async () => {
  A = await createSchoolWithStaff(db);
  B = await createSchoolWithStaff(db);
  yearA = await mustYear(A, "2026/2027", "2026-09-01", "2027-07-31");
  yearA2 = await mustYear(A, "2027/2028", "2027-09-01", "2028-07-31");
  yearB = await mustYear(B, "2026/2027", "2026-09-01", "2027-07-31");
});
afterAll(async () => {
  await db.$disconnect();
});

describe("creating and editing classes", () => {
  it("creates a class in a year, with an audit entry", async () => {
    const id = await mustClass(A, yearA, "Basic 4 Gold", { level: "Basic 4", section: "Gold", capacity: "40" });
    const cls = await getClass(db, contextFor(A, "SCHOOL_ADMIN"), id);
    expect(cls).toMatchObject({ name: "Basic 4 Gold", level: "Basic 4", section: "Gold", capacity: 40, archived: false, canManage: true });
    expect(cls.academicYear.id).toBe(yearA);
    expect(await db.auditLog.findFirst({ where: { action: "class.created", entityId: id } })).not.toBeNull();
  });

  it("names are unique per year, but the same name may be reused next year", async () => {
    await mustClass(A, yearA, "JHS 1A");
    const dup = await createClass(db, contextFor(A, "SCHOOL_ADMIN"), { academicYearId: yearA, name: "JHS 1A" });
    expect(dup).toMatchObject({ ok: false, fieldErrors: { name: "Another class in this year already has this name." } });
    await mustClass(A, yearA2, "JHS 1A");
  });

  it("refuses another school's academic year (as if it did not exist)", async () => {
    const r = await createClass(db, contextFor(A, "SCHOOL_ADMIN"), { academicYearId: yearB, name: "Sneaky" });
    expect(r).toMatchObject({ ok: false, fieldErrors: { academicYearId: "Choose an academic year." } });
    expect(await db.schoolClass.count({ where: { name: "Sneaky" } })).toBe(0);
  });

  it("the database itself refuses a bad capacity, even if the app's check were skipped", async () => {
    await expect(
      db.schoolClass.create({ data: { schoolId: A.school.id, academicYearId: yearA, name: "Huge", capacity: 0 } }),
    ).rejects.toThrow();
  });

  it("edits a class and records before/after", async () => {
    const id = await mustClass(A, yearA, "Basic 5");
    const r = await updateClass(db, contextFor(A, "SCHOOL_ADMIN"), id, { name: "Basic 5 Blue", level: "Basic 5", section: "Blue", capacity: 30 });
    expect(r.ok).toBe(true);
    expect(await db.schoolClass.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: "Basic 5 Blue", capacity: 30, academicYearId: yearA });
    const audit = await db.auditLog.findFirst({ where: { action: "class.updated", entityId: id } });
    expect(audit?.metadata).toMatchObject({ before: { name: "Basic 5" }, after: { name: "Basic 5 Blue" } });
  });

  it("only admins can create or edit; teachers and accountants cannot", async () => {
    for (const role of ["TEACHER", "ACCOUNTANT", "PARENT"] as const) {
      await expect(createClass(db, contextFor(A, role), { academicYearId: yearA, name: `By ${role}` })).rejects.toThrow(ForbiddenError);
    }
  });

  it("School A's admin cannot edit, archive or view School B's class", async () => {
    const bClass = await mustClass(B, yearB, "B Only");
    const adminA = contextFor(A, "SCHOOL_ADMIN");
    await expect(updateClass(db, adminA, bClass, { name: "Hacked" })).rejects.toThrow(NotFoundError);
    await expect(setClassArchived(db, adminA, bClass, true)).rejects.toThrow(NotFoundError);
    await expect(getClass(db, adminA, bClass)).rejects.toThrow(NotFoundError);
    expect((await listClasses(db, adminA, { academicYearId: null, archived: false })).some((c) => c.id === bClass)).toBe(false);
    expect(await db.schoolClass.findUniqueOrThrow({ where: { id: bClass } })).toMatchObject({ name: "B Only", archivedAt: null });
  });
});

describe("archiving", () => {
  it("archives and restores; archived classes leave the everyday list and cannot be edited", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const id = await mustClass(A, yearA, "Old Class");
    expect((await setClassArchived(db, admin, id, true)).ok).toBe(true);
    expect((await listClasses(db, admin, { academicYearId: yearA, archived: false })).some((c) => c.id === id)).toBe(false);
    expect((await listClasses(db, admin, { academicYearId: yearA, archived: true })).some((c) => c.id === id)).toBe(true);
    expect(await updateClass(db, admin, id, { name: "Renamed" })).toMatchObject({ ok: false });

    expect((await setClassArchived(db, admin, id, false)).ok).toBe(true);
    expect((await getClass(db, admin, id)).archived).toBe(false);
    expect(await db.auditLog.count({ where: { entityId: id, action: { in: ["class.archived", "class.restored"] } } })).toBe(2);
  });
});

describe("teachers", () => {
  it("assigns teachers; one class teacher per class; removing works; all audited", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const id = await mustClass(A, yearA, "Basic 6");
    const t1 = A.members.TEACHER.membership.id;
    const t2User = await createUser(db);
    const t2 = (await createMembership(db, { schoolId: A.school.id, userId: t2User.id, role: "TEACHER" })).id;

    expect((await assignTeacher(db, admin, id, { membershipId: t1, isClassTeacher: true })).ok).toBe(true);
    expect((await assignTeacher(db, admin, id, { membershipId: t2, isClassTeacher: true })).ok).toBe(true);
    let cls = await getClass(db, admin, id);
    expect(cls.teachers.filter((t) => t.isClassTeacher).map((t) => t.membershipId)).toEqual([t2]);
    expect(cls.classTeacherName).toBe(t2User.name);

    const again = await assignTeacher(db, admin, id, { membershipId: t1 });
    expect(again).toMatchObject({ ok: false, fieldErrors: { membershipId: "This teacher is already assigned to this class." } });

    expect((await setClassTeacher(db, admin, id, t1)).ok).toBe(true);
    cls = await getClass(db, admin, id);
    expect(cls.teachers.find((t) => t.isClassTeacher)?.membershipId).toBe(t1);
    expect((await setClassTeacher(db, admin, id, null)).ok).toBe(true);
    expect((await getClass(db, admin, id)).classTeacherName).toBeNull();

    expect((await removeTeacher(db, admin, id, t2)).ok).toBe(true);
    expect((await getClass(db, admin, id)).teachers.map((t) => t.membershipId)).toEqual([t1]);
    expect(await db.auditLog.count({ where: { entityId: id, action: { startsWith: "class.teacher." } } })).toBe(5);
  });

  it("only active teachers of this school can be assigned", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const id = await mustClass(A, yearA, "Basic 1");
    const msg = { ok: false, fieldErrors: { membershipId: "Choose an active teacher from this school." } };
    expect(await assignTeacher(db, admin, id, { membershipId: A.members.ACCOUNTANT.membership.id })).toMatchObject(msg);
    expect(await assignTeacher(db, admin, id, { membershipId: B.members.TEACHER.membership.id })).toMatchObject(msg);

    const sUser = await createUser(db);
    const suspended = await createMembership(db, { schoolId: A.school.id, userId: sUser.id, role: "TEACHER" });
    await setMembershipStatus(db, admin, suspended.id, "SUSPENDED");
    expect(await assignTeacher(db, admin, id, { membershipId: suspended.id })).toMatchObject(msg);
    expect((await listAssignableTeachers(db, admin)).some((t) => t.membershipId === suspended.id)).toBe(false);
  });

  it("the database refuses a non-teacher or another school's teacher, even if the app's check were skipped", async () => {
    const id = await mustClass(A, yearA, "Basic 2");
    await expect(
      db.classTeacher.create({ data: { schoolId: A.school.id, classId: id, membershipId: A.members.PARENT.membership.id } }),
    ).rejects.toThrow(/only a teacher can be assigned/);
    await expect(
      db.classTeacher.create({ data: { schoolId: A.school.id, classId: id, membershipId: B.members.TEACHER.membership.id } }),
    ).rejects.toThrow();
  });

  it("cannot assign teachers to an archived class", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const id = await mustClass(A, yearA, "Basic 3");
    await setClassArchived(db, admin, id, true);
    expect(await assignTeacher(db, admin, id, { membershipId: A.members.TEACHER.membership.id })).toMatchObject({ ok: false });
  });

  it("only admins can assign", async () => {
    const id = await mustClass(A, yearA, "KG 1");
    await expect(assignTeacher(db, contextFor(A, "TEACHER"), id, { membershipId: A.members.TEACHER.membership.id })).rejects.toThrow(ForbiddenError);
  });
});

describe("who sees which classes", () => {
  it("a teacher sees only the classes they are assigned to, and only while not archived", async () => {
    const S = await createSchoolWithStaff(db);
    const year = await mustYear(S, "2026/2027", "2026-09-01", "2027-07-31");
    const admin = contextFor(S, "SCHOOL_ADMIN");
    const teacher = contextFor(S, "TEACHER");
    const mine = await mustClass(S, year, "Mine");
    const other = await mustClass(S, year, "Not mine");
    await assignTeacher(db, admin, mine, { membershipId: teacher.membershipId });

    const list = await listClasses(db, teacher, { academicYearId: null, archived: false });
    expect(list.map((c) => c.name)).toEqual(["Mine"]);
    expect(list[0]?.isMine).toBe(true);
    expect((await getClass(db, teacher, mine)).canManage).toBe(false);
    await expect(getClass(db, teacher, other)).rejects.toThrow(NotFoundError);

    // The accountant (classes.view) sees all classes but cannot manage them.
    expect((await listClasses(db, contextFor(S, "ACCOUNTANT"), { academicYearId: null, archived: false })).length).toBe(2);
    // A parent sees no classes at all.
    await expect(listClasses(db, contextFor(S, "PARENT"), { academicYearId: null, archived: false })).rejects.toThrow(ForbiddenError);

    // Removing the teacher removes their access at once.
    await removeTeacher(db, admin, mine, teacher.membershipId);
    await expect(getClass(db, teacher, mine)).rejects.toThrow(NotFoundError);
  });

  it("a teacher at School A cannot reach School B's classes even when assigned there by id", async () => {
    const bClass = await mustClass(B, yearB, "B Class For Teacher");
    await assignTeacher(db, contextFor(B, "SCHOOL_ADMIN"), bClass, { membershipId: B.members.TEACHER.membership.id });
    await expect(getClass(db, contextFor(A, "TEACHER"), bClass)).rejects.toThrow(NotFoundError);
  });

  it("filters by year", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const nextYear = await listClasses(db, admin, { academicYearId: yearA2, archived: false });
    expect(nextYear.every((c) => c.academicYear.id === yearA2)).toBe(true);
    expect(nextYear.map((c) => c.name)).toContain("JHS 1A");
  });

  it("a membership's role cannot change while it is assigned to a class (database rule)", async () => {
    await expect(
      db.schoolMembership.update({ where: { id: A.members.TEACHER.membership.id }, data: { role: "ACCOUNTANT" } }),
    ).rejects.toThrow(/before changing the role/);
  });

  it("malformed ids are simply not found", async () => {
    await expect(getClass(db, contextFor(A, "SCHOOL_ADMIN"), "../../etc")).rejects.toThrow(NotFoundError);
  });
});
