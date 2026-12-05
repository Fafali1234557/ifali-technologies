import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { createAcademicYear } from "@/server/services/academic-calendar";
import { assignTeacher, createClass } from "@/server/services/classes";
import {
  addGuardian,
  changeAdmissionStatus,
  createAdmission,
  getStudent,
  listClassRoster,
  listStudents,
  placeStudent,
  removeGuardianLink,
  searchGuardians,
  updateGuardianLink,
  updateStudent,
} from "@/server/services/students";
import { contextFor, createSchoolWithStaff } from "../support/factories";

type Staff = Awaited<ReturnType<typeof createSchoolWithStaff>>;
let A: Staff;
let B: Staff;
let yearA: string;
let yearA2: string;
let classA: string;
let classA2: string;
let smallClass: string;
let nextYearClass: string;
let classB: string;

const all = { page: 1, pageSize: 100, q: "", statuses: null, classId: null };

function admission(overrides: Record<string, unknown> = {}) {
  const tag = Math.random().toString(36).slice(2, 8);
  return {
    firstName: `Ama${tag}`,
    middleName: "",
    lastName: "Mensah",
    dateOfBirth: "2018-03-14",
    gender: "FEMALE",
    address: "",
    previousSchool: "",
    admissionDate: "2026-09-01",
    guardian: { fullName: `Akosua ${tag}`, phone: "+233 24 123 4567", email: "", address: "", occupation: "", relationship: "Mother" },
    admitNow: false,
    classId: "",
    ...overrides,
  };
}

async function mustAdmit(staff: Staff, overrides: Record<string, unknown> = {}) {
  const r = await createAdmission(db, contextFor(staff, "SCHOOL_ADMIN"), admission(overrides));
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.fieldErrors)}`);
  return r.data;
}

async function mustYear(staff: Staff, name: string, start: string, end: string) {
  const r = await createAcademicYear(db, contextFor(staff, "SCHOOL_ADMIN"), { name, startDate: start, endDate: end });
  if (!r.ok) throw new Error(r.error);
  return r.data.id;
}

async function mustClass(staff: Staff, yearId: string, name: string, capacity: number | null = null) {
  const r = await createClass(db, contextFor(staff, "SCHOOL_ADMIN"), { academicYearId: yearId, name, capacity });
  if (!r.ok) throw new Error(r.error);
  return r.data.id;
}

beforeAll(async () => {
  A = await createSchoolWithStaff(db);
  B = await createSchoolWithStaff(db);
  yearA = await mustYear(A, "2025/2026", "2025-09-01", "2026-07-31");
  yearA2 = await mustYear(A, "2099/2100", "2099-09-01", "2100-07-31");
  classA = await mustClass(A, yearA, "Basic 4 Gold");
  classA2 = await mustClass(A, yearA, "Basic 4 Blue");
  smallClass = await mustClass(A, yearA, "Tiny", 1);
  nextYearClass = await mustClass(A, yearA2, "Basic 5 Gold");
  const yearB = await mustYear(B, "2025/2026", "2025-09-01", "2026-07-31");
  classB = await mustClass(B, yearB, "B Class");
});
afterAll(async () => {
  await db.$disconnect();
});

describe("registering students", () => {
  it("gives unique, sequential admission numbers per school and year, even when registering at once", async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => mustAdmit(A, { admissionDate: "2031-01-10" })));
    const numbers = results.map((r) => r.admissionNumber).sort();
    expect(new Set(numbers).size).toBe(6);
    expect(numbers).toEqual(["ADM-2031-0001", "ADM-2031-0002", "ADM-2031-0003", "ADM-2031-0004", "ADM-2031-0005", "ADM-2031-0006"]);
    // Another school's numbering is separate.
    expect((await mustAdmit(B, { admissionDate: "2031-01-10" })).admissionNumber).toBe("ADM-2031-0001");
  });

  it("creates a PENDING student with a primary guardian, and audits", async () => {
    const { id } = await mustAdmit(A);
    const s = await getStudent(db, contextFor(A, "SCHOOL_ADMIN"), id);
    expect(s.status).toBe("PENDING");
    expect(s.guardians).toHaveLength(1);
    expect(s.guardians[0]).toMatchObject({ relationship: "Mother", isPrimaryContact: true, isEmergencyContact: true });
    expect(s.allowedStatusChanges).toEqual(["ADMITTED", "REJECTED"]);
    const audit = await db.auditLog.findFirst({ where: { action: "student.registered", entityId: id } });
    expect(audit?.metadata).toMatchObject({ status: "PENDING" });
  });

  it("can admit straight away into a class", async () => {
    const { id } = await mustAdmit(A, { admitNow: true, classId: classA });
    const s = await getStudent(db, contextFor(A, "SCHOOL_ADMIN"), id);
    expect(s.status).toBe("ADMITTED");
    expect(s.currentClass?.id).toBe(classA);
  });

  it("a full class undoes the whole registration (nothing half-saved)", async () => {
    const tiny = await mustClass(A, yearA, `Full ${Math.random()}`, 1);
    await mustAdmit(A, { admitNow: true, classId: tiny });
    const before = await db.student.count({ where: { schoolId: A.school.id } });
    const r = await createAdmission(db, contextFor(A, "SCHOOL_ADMIN"), admission({ admitNow: true, classId: tiny }));
    expect(r).toMatchObject({ ok: false });
    expect(r.ok === false && r.fieldErrors?.classId).toMatch(/is full/);
    expect(await db.student.count({ where: { schoolId: A.school.id } })).toBe(before);
  });

  it("refuses another school's class", async () => {
    const r = await createAdmission(db, contextFor(A, "SCHOOL_ADMIN"), admission({ admitNow: true, classId: classB }));
    expect(r).toMatchObject({ ok: false, fieldErrors: { classId: "Choose a current class." } });
  });

  it("only admins can register; teachers and accountants cannot", async () => {
    for (const role of ["TEACHER", "ACCOUNTANT", "PARENT"] as const) {
      await expect(createAdmission(db, contextFor(A, role), admission())).rejects.toThrow(ForbiddenError);
    }
  });

  it("edits details, auditing which fields changed but not the values", async () => {
    const { id } = await mustAdmit(A);
    const r = await updateStudent(db, contextFor(A, "SCHOOL_ADMIN"), id, { ...admission(), firstName: "Abena", address: "Accra" });
    expect(r.ok).toBe(true);
    const audit = await db.auditLog.findFirst({ where: { action: "student.updated", entityId: id } });
    expect(audit?.metadata).toMatchObject({ changed: expect.arrayContaining(["firstName", "address"]) });
    expect(JSON.stringify(audit?.metadata)).not.toContain("Accra");
  });
});

describe("admission status", () => {
  it("follows the workflow; withdrawing closes the class placement but keeps history", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const { id } = await mustAdmit(A);
    expect(await changeAdmissionStatus(db, admin, id, { status: "WITHDRAWN" })).toMatchObject({ ok: false });
    expect((await changeAdmissionStatus(db, admin, id, { status: "ADMITTED", classId: classA })).ok).toBe(true);
    expect((await getStudent(db, admin, id)).currentClass?.id).toBe(classA);

    expect((await changeAdmissionStatus(db, admin, id, { status: "WITHDRAWN" })).ok).toBe(true);
    const s = await getStudent(db, admin, id);
    expect(s.status).toBe("WITHDRAWN");
    expect(s.currentClass).toBeNull();
    expect(s.enrollments).toHaveLength(1);
    expect(s.enrollments[0]).toMatchObject({ status: "WITHDRAWN", className: "Basic 4 Gold" });
    expect(s.enrollments[0]?.endDate).not.toBeNull();
    expect(await db.auditLog.count({ where: { action: "student.status_changed", entityId: id } })).toBe(2);
  });

  it("decline and reconsider", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const { id } = await mustAdmit(A);
    expect((await changeAdmissionStatus(db, admin, id, { status: "REJECTED" })).ok).toBe(true);
    expect(await changeAdmissionStatus(db, admin, id, { status: "ADMITTED" })).toMatchObject({ ok: false });
    expect((await changeAdmissionStatus(db, admin, id, { status: "PENDING" })).ok).toBe(true);
  });

  it("the database refuses a class placement for a student who isn't admitted", async () => {
    const { id } = await mustAdmit(A);
    await expect(
      db.studentClassEnrollment.create({
        data: { schoolId: A.school.id, studentId: id, classId: classA, academicYearId: yearA, startDate: new Date("2026-01-01") },
      }),
    ).rejects.toThrow(/only an admitted student/);
  });

  it("the database refuses an enrollment whose class is in a different year", async () => {
    const { id } = await mustAdmit(A, { admitNow: true });
    await expect(
      db.studentClassEnrollment.create({
        data: { schoolId: A.school.id, studentId: id, classId: nextYearClass, academicYearId: yearA, startDate: new Date("2026-01-01") },
      }),
    ).rejects.toThrow();
  });
});

describe("class placement", () => {
  it("moving class on a later day keeps history; a same-day change just corrects it", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const { id } = await mustAdmit(A, { admitNow: true, classId: classA });
    // Same day: corrected in place, no clutter.
    const r1 = await placeStudent(db, admin, id, classA2);
    expect(r1).toMatchObject({ ok: true, data: { kind: "corrected" } });
    expect((await getStudent(db, admin, id)).enrollments).toHaveLength(1);

    // Pretend that placement started last month, then move again: the old row is kept.
    await db.studentClassEnrollment.updateMany({ where: { studentId: id }, data: { startDate: new Date("2025-10-01") } });
    const r2 = await placeStudent(db, admin, id, classA);
    expect(r2).toMatchObject({ ok: true, data: { kind: "moved", fromClass: "Basic 4 Blue", className: "Basic 4 Gold" } });
    const s = await getStudent(db, admin, id);
    expect(s.currentClass?.id).toBe(classA);
    expect(s.enrollments.map((e) => e.status).sort()).toEqual(["ACTIVE", "TRANSFERRED"]);

    // Moving up to next year's class completes this year's placement.
    expect((await placeStudent(db, admin, id, nextYearClass)).ok).toBe(true);
    const after = await getStudent(db, admin, id);
    expect(after.enrollments.find((e) => e.classId === classA)?.status).toBe("COMPLETED");
    expect(after.enrollments.find((e) => e.classId === nextYearClass)?.status).toBe("ACTIVE");
  });

  it("enforces capacity", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const one = await mustAdmit(A, { admitNow: true });
    const two = await mustAdmit(A, { admitNow: true });
    expect((await placeStudent(db, admin, one.id, smallClass)).ok).toBe(true);
    const r = await placeStudent(db, admin, two.id, smallClass);
    expect(r.ok === false && r.fieldErrors?.classId).toMatch(/Tiny is full \(1 of 1/);
  });

  it("concurrent placements cannot overfill a class", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const cap2 = await mustClass(A, yearA, `Cap2 ${Math.random()}`, 2);
    const kids = await Promise.all(Array.from({ length: 5 }, () => mustAdmit(A, { admitNow: true })));
    const results = await Promise.all(kids.map((k) => placeStudent(db, admin, k.id, cap2)));
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(await db.studentClassEnrollment.count({ where: { classId: cap2, status: "ACTIVE" } })).toBe(2);
  });

  it("only admitted students can be placed, and only in this school's classes", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const pending = await mustAdmit(A);
    expect(await placeStudent(db, admin, pending.id, classA)).toMatchObject({ ok: false });
    const admitted = await mustAdmit(A, { admitNow: true });
    expect(await placeStudent(db, admin, admitted.id, classB)).toMatchObject({ ok: false, fieldErrors: { classId: "Choose a current class." } });
  });
});

describe("guardians", () => {
  it("links an existing guardian to a sibling, and shows siblings", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    // A phone number no other test guardian has, so the search results are unambiguous.
    const local = `0${20 + Math.floor(Math.random() * 30)}${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
    const intl = `+233${local.slice(1)}`;
    const first = await mustAdmit(A, {
      guardian: { fullName: "Akua Sibling-Mum", phone: `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`, email: "", address: "", occupation: "", relationship: "Mother" },
    });
    const second = await mustAdmit(A);
    const mum = (await getStudent(db, admin, first.id)).guardians[0]!;

    const found = await searchGuardians(db, admin, mum.fullName.slice(0, 10));
    expect(found.map((g) => g.id)).toContain(mum.guardianId);
    // Stored without spaces: found by local or international format, with or without spaces.
    expect(mum.phone).toBe(local);
    for (const q of [local, intl, `${intl.slice(0, 4)} ${intl.slice(4, 6)} ${intl.slice(6)}`, local.slice(-7)]) {
      expect((await searchGuardians(db, admin, q)).map((g) => g.id)).toContain(mum.guardianId);
    }

    const r = await addGuardian(db, admin, second.id, { mode: "existing", guardianId: mum.guardianId, relationship: "Mother", isPrimaryContact: true });
    expect(r.ok).toBe(true);
    const s2 = await getStudent(db, admin, second.id);
    expect(s2.guardians).toHaveLength(2);
    expect(s2.guardians.filter((g) => g.isPrimaryContact).map((g) => g.guardianId)).toEqual([mum.guardianId]);
    expect(s2.guardians.find((g) => g.guardianId === mum.guardianId)?.otherChildren.map((c) => c.id)).toEqual([first.id]);

    expect(await addGuardian(db, admin, second.id, { mode: "existing", guardianId: mum.guardianId, relationship: "Mother" })).toMatchObject({ ok: false });
  });

  it("cannot link another school's guardian; search never shows them", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const bStudent = await mustAdmit(B);
    const bGuardian = (await getStudent(db, contextFor(B, "SCHOOL_ADMIN"), bStudent.id)).guardians[0]!;
    const a = await mustAdmit(A);
    expect(await addGuardian(db, admin, a.id, { mode: "existing", guardianId: bGuardian.guardianId, relationship: "Aunt" })).toMatchObject({
      ok: false,
      fieldErrors: { guardianId: "Choose a guardian." },
    });
    expect((await searchGuardians(db, admin, bGuardian.fullName)).map((g) => g.id)).not.toContain(bGuardian.guardianId);
  });

  it("keeps exactly one primary contact and at least one guardian", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const { id } = await mustAdmit(A);
    const only = (await getStudent(db, admin, id)).guardians[0]!;
    expect(await removeGuardianLink(db, admin, only.linkId)).toMatchObject({ ok: false });
    expect(await updateGuardianLink(db, admin, only.linkId, { relationship: "Mother", isPrimaryContact: false })).toMatchObject({ ok: false });

    await addGuardian(db, admin, id, { mode: "new", fullName: "Kwesi Mensah", phone: "0244000000", relationship: "Father" });
    expect((await removeGuardianLink(db, admin, only.linkId)).ok).toBe(true);
    const s = await getStudent(db, admin, id);
    expect(s.guardians).toHaveLength(1);
    expect(s.guardians[0]).toMatchObject({ fullName: "Kwesi Mensah", isPrimaryContact: true });
  });
});

describe("who sees which students", () => {
  it("a teacher sees only admitted students in their own classes", async () => {
    const S = await createSchoolWithStaff(db);
    const year = await mustYear(S, "2025/2026", "2025-09-01", "2026-07-31");
    const admin = contextFor(S, "SCHOOL_ADMIN");
    const teacher = contextFor(S, "TEACHER");
    const mine = await mustClass(S, year, "Mine");
    const other = await mustClass(S, year, "Other");
    await assignTeacher(db, admin, mine, { membershipId: teacher.membershipId });

    const inMine = await mustAdmit(S, { admitNow: true, classId: mine });
    const inOther = await mustAdmit(S, { admitNow: true, classId: other });
    const pending = await mustAdmit(S);

    const list = await listStudents(db, teacher, all);
    expect(list.students.map((s) => s.id)).toEqual([inMine.id]);
    const detail = await getStudent(db, teacher, inMine.id);
    expect(detail.canManage).toBe(false);
    expect(detail.allowedStatusChanges).toEqual([]);
    await expect(getStudent(db, teacher, inOther.id)).rejects.toThrow(NotFoundError);
    await expect(getStudent(db, teacher, pending.id)).rejects.toThrow(NotFoundError);
    expect((await listClassRoster(db, teacher, mine)).map((r) => r.studentId)).toEqual([inMine.id]);

    // Accountant sees everyone (needed for fees), but cannot change anything.
    expect((await listStudents(db, contextFor(S, "ACCOUNTANT"), all)).total).toBe(3);
    await expect(placeStudent(db, contextFor(S, "ACCOUNTANT"), inOther.id, mine)).rejects.toThrow(ForbiddenError);
    // Parents have no access to the student list.
    await expect(listStudents(db, contextFor(S, "PARENT"), all)).rejects.toThrow(ForbiddenError);

    // Withdrawn students drop out of the teacher's view at once.
    await changeAdmissionStatus(db, admin, inMine.id, { status: "WITHDRAWN" });
    await expect(getStudent(db, teacher, inMine.id)).rejects.toThrow(NotFoundError);
  });

  it("School A cannot see or change School B's students", async () => {
    const b = await mustAdmit(B);
    const adminA = contextFor(A, "SCHOOL_ADMIN");
    await expect(getStudent(db, adminA, b.id)).rejects.toThrow(NotFoundError);
    await expect(updateStudent(db, adminA, b.id, admission())).rejects.toThrow(NotFoundError);
    await expect(changeAdmissionStatus(db, adminA, b.id, { status: "REJECTED" })).rejects.toThrow(NotFoundError);
    await expect(placeStudent(db, adminA, b.id, classA)).rejects.toThrow(NotFoundError);
    expect((await listStudents(db, adminA, { ...all, q: b.admissionNumber })).students.some((s) => s.id === b.id)).toBe(false);
    expect((await db.student.findUniqueOrThrow({ where: { id: b.id } })).admissionStatus).toBe("PENDING");
  });

  it("search finds by name words and admission number; status filter works", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const s = await mustAdmit(A, { firstName: "Yaa", lastName: "Asantewaa" });
    expect((await listStudents(db, admin, { ...all, q: "yaa asante" })).students.map((x) => x.id)).toContain(s.id);
    expect((await listStudents(db, admin, { ...all, q: s.admissionNumber })).students.map((x) => x.id)).toEqual([s.id]);
    expect((await listStudents(db, admin, { ...all, q: "yaa", statuses: ["ADMITTED"] })).students.map((x) => x.id)).not.toContain(s.id);
  });
});
