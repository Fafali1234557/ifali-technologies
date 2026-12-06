import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { AdmissionStatus, EnrollmentStatus, Gender } from "@/generated/prisma/enums";
import {
  STATUS_CHANGES,
  addGuardianSchema,
  admissionSchema,
  formatAdmissionNumber,
  guardianLinkSchema,
  guardianSchema,
  statusChangeSchema,
  studentSchema,
} from "@/features/students/schemas";
import { writeAudit } from "@/server/audit/audit";
import { NotFoundError } from "@/server/errors";
import { can, requirePermission } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";
import { fromDbDate, toDbDate } from "./academic-calendar";
import { guardDbRules, type DbRule } from "./db-errors";
import { parseIdOrNotFound } from "./ids";
import { nextSequenceValue, todayIn } from "./sequences";
import { studentLimitProblem } from "./subscription-access";
import { fail, fromZodError, ok, type ActionResult } from "./result";

/**
 * Students, admissions, guardians and class placement for ONE school (the one in `ctx`).
 *
 * - Admission numbers (ADM-2026-0001) come from a per-school, per-year counter that is
 *   increased inside the same transaction, so two registrations can never share a number.
 * - Status workflow: PENDING -> ADMITTED or REJECTED; REJECTED -> PENDING;
 *   ADMITTED -> WITHDRAWN; WITHDRAWN -> ADMITTED. Students are never deleted.
 * - Class placement keeps history: changing class closes the old enrollment and opens a new one.
 * - Who sees what is decided HERE, on the server: admins and accountants see all students;
 *   teachers see only admitted students currently in classes they are assigned to.
 * - The database double-checks the hard rules (see the students migration).
 */

const MANAGE = "students.manage" as const;

/** The school-scoped transaction client used inside `scopedDb(...).$transaction(async (tx) => ...)`. */
type ScopedClient = ReturnType<typeof scopedDb>;
type Tx = Omit<ScopedClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;
type Failure = { ok: false; error: string; fieldErrors?: Record<string, string> };

const DB_RULES: DbRule[] = [
  { match: "students_birth_before_admission", message: "The date of birth must be before the admission date.", field: "dateOfBirth" },
  { match: "students_schoolId_admissionNumber_key", message: "Another registration happened at the same moment. Please try again." },
  { match: "student_guardians_schoolId_studentId_guardianId_key", message: "This guardian is already linked to this student.", field: "guardianId" },
  { match: "student_guardians_one_primary_per_student", message: "Someone else changed the primary contact at the same time. Please try again." },
  { match: "enrollments_one_active_per_student_year", message: "Someone else changed this student's class at the same time. Please try again." },
  { match: "only an admitted student can be placed", message: "Only admitted students can be placed in a class.", field: "classId" },
  { match: "remove the student from their class", message: "Remove the student from their class before changing their status." },
  { match: "guardians_name_phone_not_blank", message: "Enter the guardian's name and phone number." },
];

/** Thrown inside a transaction to undo everything and return a friendly result instead. */
class RollbackWith extends Error {
  constructor(readonly result: Failure) {
    super(result.error);
  }
}

async function guarded<T>(work: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await guardDbRules(work, DB_RULES);
  } catch (error) {
    if (error instanceof RollbackWith) return error.result;
    throw error;
  }
}

// ── Helpers ─────────────────────────────────────────────────────

/** Today's calendar date in the school's time zone, as YYYY-MM-DD. */
async function schoolToday(tx: Tx, schoolId: string): Promise<string> {
  const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timeZone: true } });
  return todayIn(school.timeZone);
}

/** The next admission number for this school and year (see sequences.ts). */
async function nextAdmissionNumber(tx: Tx, schoolId: string, year: number): Promise<string> {
  return formatAdmissionNumber(year, await nextSequenceValue(tx, schoolId, `ADMISSION:${year}`));
}

/** Who may see which students. Throws ForbiddenError if the role may see none. */
function studentVisibility(ctx: TenantContext): Prisma.StudentWhereInput {
  if (can(ctx, "students.view") || can(ctx, MANAGE)) return { schoolId: ctx.schoolId };
  requirePermission(ctx, "students.view.assigned");
  return {
    schoolId: ctx.schoolId,
    admissionStatus: "ADMITTED",
    enrollments: {
      some: { status: "ACTIVE", class: { archivedAt: null, teachers: { some: { membershipId: ctx.membershipId } } } },
    },
  };
}

const fullName = (s: { firstName: string; middleName: string | null; lastName: string }) =>
  [s.firstName, s.middleName, s.lastName].filter(Boolean).join(" ");

const classError = (message: string): Failure => fail(message, { classId: message });

export type PlaceOutcome = { kind: "placed" | "moved" | "corrected" | "unchanged"; className: string; fromClass?: string };

/**
 * Puts an ADMITTED student in a class, keeping history.
 * - Same year, different class: the old enrollment is closed as TRANSFERRED (or corrected
 *   in place if it only started today, so a mis-click doesn't leave clutter).
 * - An open enrollment from an EARLIER year is closed as COMPLETED (the student moved up).
 * - Capacity is checked with the class row locked, so two placements can't overfill it.
 */
async function placeInClass(tx: Tx, ctx: TenantContext, studentId: string, classId: string, today: string): Promise<ActionResult<PlaceOutcome>> {
  const cls = await tx.schoolClass.findUnique({
    where: { id: classId, schoolId: ctx.schoolId },
    include: { academicYear: { select: { startDate: true } } },
  });
  if (!cls || cls.archivedAt) return classError("Choose a current class.");

  // Lock the class row: placements into this class now happen one at a time.
  await tx.$queryRaw`SELECT 1 FROM "school_classes" WHERE "id" = ${classId}::uuid AND "schoolId" = ${ctx.schoolId}::uuid FOR UPDATE`;

  const open = await tx.studentClassEnrollment.findMany({
    where: { schoolId: ctx.schoolId, studentId, status: "ACTIVE" },
    include: { class: { select: { name: true } }, academicYear: { select: { startDate: true } } },
  });
  const sameYear = open.find((e) => e.academicYearId === cls.academicYearId);
  if (sameYear?.classId === classId) return ok({ kind: "unchanged", className: cls.name });

  if (cls.capacity !== null) {
    const filled = await tx.studentClassEnrollment.count({ where: { schoolId: ctx.schoolId, classId, status: "ACTIVE" } });
    if (filled >= cls.capacity) {
      return classError(`${cls.name} is full (${filled} of ${cls.capacity} places). Increase its capacity or choose another class.`);
    }
  }

  const todayDate = toDbDate(today);
  const closeOn = (start: Date) => (start > todayDate ? start : todayDate);

  // Close open enrollments from earlier years (the student has moved up).
  for (const e of open) {
    if (e.academicYearId !== cls.academicYearId && e.academicYear.startDate < cls.academicYear.startDate) {
      await tx.studentClassEnrollment.update({
        where: { id: e.id, schoolId: ctx.schoolId },
        data: { status: "COMPLETED", endDate: closeOn(e.startDate) },
      });
    }
  }

  if (sameYear) {
    if (fromDbDate(sameYear.startDate) >= today) {
      await tx.studentClassEnrollment.update({ where: { id: sameYear.id, schoolId: ctx.schoolId }, data: { classId } });
      return ok({ kind: "corrected", className: cls.name, fromClass: sameYear.class.name });
    }
    await tx.studentClassEnrollment.update({
      where: { id: sameYear.id, schoolId: ctx.schoolId },
      data: { status: "TRANSFERRED", endDate: todayDate },
    });
  }

  await tx.studentClassEnrollment.create({
    data: { schoolId: ctx.schoolId, studentId, classId, academicYearId: cls.academicYearId, startDate: todayDate },
  });
  return ok({ kind: sameYear ? "moved" : "placed", className: cls.name, fromClass: sameYear?.class.name });
}

// ── Reading ─────────────────────────────────────────────────────

export type StudentListItem = {
  id: string;
  admissionNumber: string;
  name: string;
  gender: Gender | null;
  dateOfBirth: string;
  admissionDate: string;
  status: AdmissionStatus;
  currentClass: { id: string; name: string; yearName: string } | null;
  primaryGuardian: { name: string; phone: string } | null;
};

const listInclude = {
  enrollments: {
    where: { status: "ACTIVE" },
    orderBy: { startDate: "desc" },
    take: 1,
    include: { class: { select: { id: true, name: true } }, academicYear: { select: { name: true } } },
  },
  guardians: {
    orderBy: [{ isPrimaryContact: "desc" }, { createdAt: "asc" }],
    take: 1,
    include: { guardian: { select: { fullName: true, phone: true } } },
  },
} satisfies Prisma.StudentInclude;

function toListItem(s: Prisma.StudentGetPayload<{ include: typeof listInclude }>): StudentListItem {
  const e = s.enrollments[0];
  const g = s.guardians[0];
  return {
    id: s.id,
    admissionNumber: s.admissionNumber,
    name: fullName(s),
    gender: s.gender,
    dateOfBirth: fromDbDate(s.dateOfBirth),
    admissionDate: fromDbDate(s.admissionDate),
    status: s.admissionStatus,
    currentClass: e ? { id: e.class.id, name: e.class.name, yearName: e.academicYear.name } : null,
    primaryGuardian: g ? { name: g.guardian.fullName, phone: g.guardian.phone } : null,
  };
}

export async function listStudents(
  db: PrismaClient,
  ctx: TenantContext,
  opts: { page: number; pageSize: number; q: string; statuses: AdmissionStatus[] | null; classId: string | null },
): Promise<{ students: StudentListItem[]; total: number }> {
  const and: Prisma.StudentWhereInput[] = [studentVisibility(ctx)];
  if (opts.statuses) and.push({ admissionStatus: { in: opts.statuses } });
  if (opts.classId) and.push({ enrollments: { some: { classId: opts.classId, status: "ACTIVE" } } });
  for (const word of opts.q.split(/\s+/).filter(Boolean).slice(0, 5)) {
    and.push({
      OR: [
        { firstName: { contains: word, mode: "insensitive" } },
        { middleName: { contains: word, mode: "insensitive" } },
        { lastName: { contains: word, mode: "insensitive" } },
        { admissionNumber: { contains: word, mode: "insensitive" } },
      ],
    });
  }
  const where: Prisma.StudentWhereInput = { schoolId: ctx.schoolId, AND: and };
  const sdb = scopedDb(db, ctx.schoolId);
  const [rows, total] = await Promise.all([
    sdb.student.findMany({
      where,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { admissionNumber: "asc" }],
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
      include: listInclude,
    }),
    sdb.student.count({ where }),
  ]);
  return { students: rows.map(toListItem), total };
}

export type GuardianLinkView = {
  linkId: string;
  guardianId: string;
  fullName: string;
  phone: string;
  email: string | null;
  address: string | null;
  occupation: string | null;
  relationship: string;
  isPrimaryContact: boolean;
  isEmergencyContact: boolean;
  hasPortalAccount: boolean;
  /** The parent account linked to this guardian (only for people who see all students). */
  portalAccount: { name: string; email: string; active: boolean } | null;
  otherChildren: { id: string; name: string }[];
};

export type EnrollmentView = {
  id: string;
  classId: string;
  className: string;
  yearName: string;
  status: EnrollmentStatus;
  startDate: string;
  endDate: string | null;
};

export type StudentDetail = Omit<StudentListItem, "primaryGuardian"> & {
  firstName: string;
  middleName: string | null;
  lastName: string;
  address: string | null;
  previousSchool: string | null;
  guardians: GuardianLinkView[];
  enrollments: EnrollmentView[];
  canManage: boolean;
  allowedStatusChanges: AdmissionStatus[];
};

/** One student. A student the person may not see is "not found", exactly like another school's. */
export async function getStudent(db: PrismaClient, ctx: TenantContext, studentId: unknown): Promise<StudentDetail> {
  const id = parseIdOrNotFound(studentId);
  const sdb = scopedDb(db, ctx.schoolId);
  const s = await sdb.student.findFirst({
    where: { schoolId: ctx.schoolId, AND: [studentVisibility(ctx), { id }] },
    include: {
      enrollments: listInclude.enrollments,
      guardians: {
        orderBy: [{ isPrimaryContact: "desc" }, { createdAt: "asc" }],
        include: {
          guardian: {
            include: {
              membership: { select: { status: true, user: { select: { name: true, email: true } } } },
              students: {
                where: { studentId: { not: id } },
                include: { student: { select: { id: true, firstName: true, middleName: true, lastName: true } } },
              },
            },
          },
        },
      },
    },
  });
  if (!s) throw new NotFoundError();
  const history = await sdb.studentClassEnrollment.findMany({
    where: { schoolId: ctx.schoolId, studentId: id },
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    include: { class: { select: { name: true } }, academicYear: { select: { name: true } } },
  });
  const canManage = can(ctx, MANAGE);
  const seesAllStudents = canManage || can(ctx, "students.view");
  const e = s.enrollments[0];
  return {
    id: s.id,
    admissionNumber: s.admissionNumber,
    name: fullName(s),
    firstName: s.firstName,
    middleName: s.middleName,
    lastName: s.lastName,
    gender: s.gender,
    dateOfBirth: fromDbDate(s.dateOfBirth),
    admissionDate: fromDbDate(s.admissionDate),
    address: s.address,
    previousSchool: s.previousSchool,
    status: s.admissionStatus,
    currentClass: e ? { id: e.class.id, name: e.class.name, yearName: e.academicYear.name } : null,
    guardians: s.guardians.map((l) => ({
      linkId: l.id,
      guardianId: l.guardianId,
      fullName: l.guardian.fullName,
      phone: l.guardian.phone,
      email: l.guardian.email,
      address: l.guardian.address,
      occupation: l.guardian.occupation,
      relationship: l.relationship,
      isPrimaryContact: l.isPrimaryContact,
      isEmergencyContact: l.isEmergencyContact,
      hasPortalAccount: l.guardian.membershipId !== null,
      portalAccount:
        seesAllStudents && l.guardian.membership
          ? { name: l.guardian.membership.user.name, email: l.guardian.membership.user.email, active: l.guardian.membership.status === "ACTIVE" }
          : null,
      // Siblings are shown only to people who can see every student (not to a teacher of one child).
      otherChildren: seesAllStudents ? l.guardian.students.map((o) => ({ id: o.student.id, name: fullName(o.student) })) : [],
    })),
    enrollments: history.map((h) => ({
      id: h.id,
      classId: h.classId,
      className: h.class.name,
      yearName: h.academicYear.name,
      status: h.status,
      startDate: fromDbDate(h.startDate),
      endDate: h.endDate ? fromDbDate(h.endDate) : null,
    })),
    canManage,
    allowedStatusChanges: canManage ? [...STATUS_CHANGES[s.admissionStatus]] : [],
  };
}

export type RosterEntry = { studentId: string; admissionNumber: string; name: string; gender: Gender | null; since: string };

/**
 * The students currently in a class. The caller must already have checked that the
 * person may see this class (getClass does that); this adds the student permission.
 */
export async function listClassRoster(db: PrismaClient, ctx: TenantContext, classId: string): Promise<RosterEntry[]> {
  if (!can(ctx, "students.view") && !can(ctx, MANAGE)) requirePermission(ctx, "students.view.assigned");
  const rows = await scopedDb(db, ctx.schoolId).studentClassEnrollment.findMany({
    where: { schoolId: ctx.schoolId, classId, status: "ACTIVE" },
    include: { student: { select: { id: true, admissionNumber: true, firstName: true, middleName: true, lastName: true, gender: true } } },
    orderBy: [{ student: { lastName: "asc" } }, { student: { firstName: "asc" } }],
  });
  return rows.map((r) => ({
    studentId: r.student.id,
    admissionNumber: r.student.admissionNumber,
    name: fullName(r.student),
    gender: r.student.gender,
    since: fromDbDate(r.startDate),
  }));
}

export type PlacementClass = { id: string; name: string; yearName: string; isCurrentYear: boolean; capacity: number | null; filled: number };

/** Classes a student can be placed in (not archived), newest year first, with how full they are. */
export async function listPlacementClasses(db: PrismaClient, ctx: TenantContext): Promise<PlacementClass[]> {
  requirePermission(ctx, MANAGE);
  const rows = await scopedDb(db, ctx.schoolId).schoolClass.findMany({
    where: { schoolId: ctx.schoolId, archivedAt: null },
    orderBy: [{ academicYear: { startDate: "desc" } }, { level: "asc" }, { name: "asc" }],
    include: {
      academicYear: { select: { name: true, isCurrent: true } },
      _count: { select: { enrollments: { where: { status: "ACTIVE" } } } },
    },
  });
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    yearName: c.academicYear.name,
    isCurrentYear: c.academicYear.isCurrent,
    capacity: c.capacity,
    filled: c._count.enrollments,
  }));
}

export type GuardianSearchResult = { id: string; fullName: string; phone: string; children: string[] };

/** Find guardians already on file (e.g. a sibling's parent) by name or phone. */
export async function searchGuardians(db: PrismaClient, ctx: TenantContext, q: unknown): Promise<GuardianSearchResult[]> {
  requirePermission(ctx, MANAGE);
  const term = typeof q === "string" ? q.trim().slice(0, 60) : "";
  if (term.length < 2) return [];
  const digits = term.replace(/\D/g, "");
  const rows = await scopedDb(db, ctx.schoolId).guardian.findMany({
    where: {
      schoolId: ctx.schoolId,
      OR: [
        { fullName: { contains: term, mode: "insensitive" } },
        // Compare the last 9 digits, so 024 123 4567 and +233 24 123 4567 match the same number.
        ...(digits.length >= 3 ? [{ phone: { contains: digits.length > 9 ? digits.slice(-9) : digits.replace(/^0/, "") } }] : []),
      ],
    },
    take: 10,
    orderBy: { fullName: "asc" },
    include: { students: { include: { student: { select: { firstName: true, middleName: true, lastName: true } } } } },
  });
  return rows.map((g) => ({ id: g.id, fullName: g.fullName, phone: g.phone, children: g.students.map((l) => fullName(l.student)) }));
}

// ── Admissions and student records ──────────────────────────────

/** Registers a new student with their first guardian: PENDING, or ADMITTED straight away. */
export async function createAdmission(
  db: PrismaClient,
  ctx: TenantContext,
  input: unknown,
): Promise<ActionResult<{ id: string; admissionNumber: string }>> {
  requirePermission(ctx, MANAGE);
  const parsed = admissionSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { guardian, admitNow, classId, ...student } = parsed.data;

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      if (admitNow) {
        // Applications are always welcome; only admitting counts towards the plan's limit.
        const overLimit = await studentLimitProblem(tx, ctx.schoolId);
        if (overLimit) return fail(overLimit);
      }
      const today = await schoolToday(tx, ctx.schoolId);
      const admissionNumber = await nextAdmissionNumber(tx, ctx.schoolId, Number(student.admissionDate.slice(0, 4)));
      const created = await tx.student.create({
        data: {
          schoolId: ctx.schoolId,
          admissionNumber,
          firstName: student.firstName,
          middleName: student.middleName,
          lastName: student.lastName,
          dateOfBirth: toDbDate(student.dateOfBirth),
          gender: student.gender,
          address: student.address,
          previousSchool: student.previousSchool,
          admissionDate: toDbDate(student.admissionDate),
          admissionStatus: admitNow ? "ADMITTED" : "PENDING",
          statusChangedAt: admitNow ? new Date() : null,
          createdById: ctx.userId,
        },
      });
      const { relationship, ...guardianData } = guardian;
      const g = await tx.guardian.create({ data: { schoolId: ctx.schoolId, ...guardianData } });
      await tx.studentGuardian.create({
        data: { schoolId: ctx.schoolId, studentId: created.id, guardianId: g.id, relationship, isPrimaryContact: true, isEmergencyContact: true },
      });

      let placedIn: string | null = null;
      if (admitNow && classId) {
        const placed = await placeInClass(tx, ctx, created.id, classId, today);
        if (!placed.ok) throw new RollbackWith(placed);
        placedIn = placed.data.className;
      }

      await writeAudit(tx, {
        action: "student.registered",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "Student",
        entityId: created.id,
        metadata: { admissionNumber, status: created.admissionStatus, class: placedIn },
      });
      return ok({ id: created.id, admissionNumber });
    }),
  );
}

export async function updateStudent(db: PrismaClient, ctx: TenantContext, studentId: unknown, input: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(studentId);
  const parsed = studentSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const before = await tx.student.findUnique({ where: { id, schoolId: ctx.schoolId } });
      if (!before) throw new NotFoundError();
      const data = {
        firstName: v.firstName,
        middleName: v.middleName,
        lastName: v.lastName,
        dateOfBirth: toDbDate(v.dateOfBirth),
        gender: v.gender,
        address: v.address,
        previousSchool: v.previousSchool,
        admissionDate: toDbDate(v.admissionDate),
      };
      await tx.student.update({ where: { id, schoolId: ctx.schoolId }, data });
      // Record WHICH fields changed, not the personal values themselves.
      const changed = (Object.keys(data) as (keyof typeof data)[]).filter((k) => {
        const old = before[k];
        const neu = data[k];
        return old instanceof Date && neu instanceof Date ? old.getTime() !== neu.getTime() : old !== neu;
      });
      await writeAudit(tx, {
        action: "student.updated",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "Student",
        entityId: id,
        metadata: { admissionNumber: before.admissionNumber, changed },
      });
      return ok();
    }),
  );
}

/** Moves a student through the admission workflow. Leaving ADMITTED closes their class placement. */
export async function changeAdmissionStatus(db: PrismaClient, ctx: TenantContext, studentId: unknown, input: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(studentId);
  const parsed = statusChangeSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { status, classId } = parsed.data;

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const student = await tx.student.findUnique({ where: { id, schoolId: ctx.schoolId } });
      if (!student) throw new NotFoundError();
      if (student.admissionStatus === status) return ok();
      if (!STATUS_CHANGES[student.admissionStatus].includes(status)) {
        return fail("This status change isn't allowed. Refresh the page and try again.");
      }
      if (classId && status !== "ADMITTED") return classError("Only admitted students can be placed in a class.");
      if (status === "ADMITTED") {
        const overLimit = await studentLimitProblem(tx, ctx.schoolId);
        if (overLimit) return fail(overLimit);
      }

      const today = await schoolToday(tx, ctx.schoolId);
      if (student.admissionStatus === "ADMITTED") {
        // Leaving: close every open class placement first (the history is kept).
        const open = await tx.studentClassEnrollment.findMany({ where: { schoolId: ctx.schoolId, studentId: id, status: "ACTIVE" } });
        const todayDate = toDbDate(today);
        for (const e of open) {
          await tx.studentClassEnrollment.update({
            where: { id: e.id, schoolId: ctx.schoolId },
            data: { status: "WITHDRAWN", endDate: e.startDate > todayDate ? e.startDate : todayDate },
          });
        }
      }
      await tx.student.update({ where: { id, schoolId: ctx.schoolId }, data: { admissionStatus: status, statusChangedAt: new Date() } });

      let placedIn: string | null = null;
      if (status === "ADMITTED" && classId) {
        const placed = await placeInClass(tx, ctx, id, classId, today);
        if (!placed.ok) throw new RollbackWith(placed);
        placedIn = placed.data.className;
      }
      await writeAudit(tx, {
        action: "student.status_changed",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "Student",
        entityId: id,
        metadata: { admissionNumber: student.admissionNumber, from: student.admissionStatus, to: status, class: placedIn },
      });
      return ok();
    }),
  );
}

/** Places (or moves) an admitted student into a class. */
export async function placeStudent(db: PrismaClient, ctx: TenantContext, studentId: unknown, classId: unknown): Promise<ActionResult<PlaceOutcome>> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(studentId);
  const cid = parseIdOrNotFound(classId);

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const student = await tx.student.findUnique({ where: { id, schoolId: ctx.schoolId } });
      if (!student) throw new NotFoundError();
      if (student.admissionStatus !== "ADMITTED") return classError("Only admitted students can be placed in a class.");
      const today = await schoolToday(tx, ctx.schoolId);
      const placed = await placeInClass(tx, ctx, id, cid, today);
      if (!placed.ok || placed.data.kind === "unchanged") return placed;
      await writeAudit(tx, {
        action: "student.placed",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "Student",
        entityId: id,
        metadata: { admissionNumber: student.admissionNumber, kind: placed.data.kind, to: placed.data.className, from: placed.data.fromClass ?? null },
      });
      return placed;
    }),
  );
}

// ── Guardians ───────────────────────────────────────────────────

export async function addGuardian(db: PrismaClient, ctx: TenantContext, studentId: unknown, input: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(studentId);
  const parsed = addGuardianSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const student = await tx.student.findUnique({ where: { id, schoolId: ctx.schoolId } });
      if (!student) throw new NotFoundError();

      let guardian: { id: string; fullName: string };
      if (v.mode === "existing") {
        // Another school's guardian looks exactly like one that does not exist.
        const g = await tx.guardian.findUnique({ where: { id: v.guardianId, schoolId: ctx.schoolId } });
        if (!g) return fail("Choose a guardian.", { guardianId: "Choose a guardian." });
        guardian = g;
      } else {
        guardian = await tx.guardian.create({
          data: { schoolId: ctx.schoolId, fullName: v.fullName, phone: v.phone, email: v.email, address: v.address, occupation: v.occupation },
        });
      }
      const hasAny = (await tx.studentGuardian.count({ where: { schoolId: ctx.schoolId, studentId: id } })) > 0;
      const isPrimary = v.isPrimaryContact || !hasAny;
      if (isPrimary) {
        await tx.studentGuardian.updateMany({ where: { schoolId: ctx.schoolId, studentId: id, isPrimaryContact: true }, data: { isPrimaryContact: false } });
      }
      await tx.studentGuardian.create({
        data: {
          schoolId: ctx.schoolId,
          studentId: id,
          guardianId: guardian.id,
          relationship: v.relationship,
          isPrimaryContact: isPrimary,
          isEmergencyContact: v.isEmergencyContact,
        },
      });
      await writeAudit(tx, {
        action: "guardian.linked",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "Student",
        entityId: id,
        metadata: { admissionNumber: student.admissionNumber, guardianId: guardian.id, relationship: v.relationship, existing: v.mode === "existing" },
      });
      return ok();
    }),
  );
}

/** Edits a guardian's contact details (shared by all of their children). */
export async function updateGuardian(db: PrismaClient, ctx: TenantContext, guardianId: unknown, input: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(guardianId);
  const parsed = guardianSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const data = parsed.data;

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const before = await tx.guardian.findUnique({ where: { id, schoolId: ctx.schoolId } });
      if (!before) throw new NotFoundError();
      await tx.guardian.update({ where: { id, schoolId: ctx.schoolId }, data });
      const changed = (Object.keys(data) as (keyof typeof data)[]).filter((k) => before[k] !== data[k]);
      await writeAudit(tx, {
        action: "guardian.updated",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "Guardian",
        entityId: id,
        metadata: { changed },
      });
      return ok();
    }),
  );
}

/** Changes how a guardian is linked to one student (relationship, primary, emergency). */
export async function updateGuardianLink(db: PrismaClient, ctx: TenantContext, linkId: unknown, input: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(linkId);
  const parsed = guardianLinkSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const link = await tx.studentGuardian.findUnique({ where: { id, schoolId: ctx.schoolId } });
      if (!link) throw new NotFoundError();
      if (link.isPrimaryContact && !v.isPrimaryContact) {
        const message = "Every student needs a primary contact. Make another guardian primary instead.";
        return fail(message, { isPrimaryContact: message });
      }
      if (v.isPrimaryContact && !link.isPrimaryContact) {
        await tx.studentGuardian.updateMany({
          where: { schoolId: ctx.schoolId, studentId: link.studentId, isPrimaryContact: true },
          data: { isPrimaryContact: false },
        });
      }
      await tx.studentGuardian.update({ where: { id, schoolId: ctx.schoolId }, data: v });
      await writeAudit(tx, {
        action: "guardian.link_updated",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "Student",
        entityId: link.studentId,
        metadata: { guardianId: link.guardianId, ...v },
      });
      return ok();
    }),
  );
}

/** Unlinks a guardian from one student. The guardian's record stays (other children, history). */
export async function removeGuardianLink(db: PrismaClient, ctx: TenantContext, linkId: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(linkId);

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const link = await tx.studentGuardian.findUnique({ where: { id, schoolId: ctx.schoolId } });
      if (!link) throw new NotFoundError();
      const others = await tx.studentGuardian.findMany({
        where: { schoolId: ctx.schoolId, studentId: link.studentId, id: { not: id } },
        orderBy: { createdAt: "asc" },
      });
      const next = others[0];
      if (!next) return fail("A student must keep at least one guardian. Add another guardian first.");
      await tx.studentGuardian.delete({ where: { id, schoolId: ctx.schoolId } });
      if (link.isPrimaryContact) {
        // Someone must stay the primary contact: promote the longest-linked guardian.
        await tx.studentGuardian.update({ where: { id: next.id, schoolId: ctx.schoolId }, data: { isPrimaryContact: true } });
      }
      await writeAudit(tx, {
        action: "guardian.unlinked",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "Student",
        entityId: link.studentId,
        metadata: { guardianId: link.guardianId, relationship: link.relationship },
      });
      return ok();
    }),
  );
}
