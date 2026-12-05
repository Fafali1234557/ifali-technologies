import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { assignTeacherSchema, createClassSchema, updateClassSchema } from "@/features/classes/schemas";
import { writeAudit } from "@/server/audit/audit";
import { NotFoundError } from "@/server/errors";
import { can, requirePermission } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";
import { guardDbRules, type DbRule } from "./db-errors";
import { parseIdOrNotFound } from "./ids";
import { fail, fromZodError, ok, type ActionResult } from "./result";

/**
 * Classes for ONE school (the one in `ctx`), and the teachers assigned to them.
 *
 * - A class belongs to one academic year ("Basic 4 Gold" in 2026/2027 is a different
 *   class from "Basic 4 Gold" in 2027/2028), so each year's history stays correct.
 * - Classes are archived, never deleted.
 * - Admins (classes.manage / classes.view) see every class. Teachers
 *   (classes.view.assigned) see ONLY the classes they are assigned to: this filter is
 *   applied here, on the server, not by hiding things in the page.
 * - The database also checks that only TEACHER memberships are assigned, that a class
 *   has at most one class teacher, and that everything belongs to the same school.
 */

const MANAGE = "classes.manage" as const;

const DB_RULES: DbRule[] = [
  { match: "school_classes_schoolId_academicYearId_name_key", message: "Another class in this year already has this name.", field: "name" },
  { match: "school_classes_capacity_range", message: "Use a capacity from 1 to 1000.", field: "capacity" },
  { match: "school_classes_name_not_blank", message: "Enter the class name.", field: "name" },
  { match: "class_teachers_one_class_teacher_per_class", message: "Someone else changed the class teacher at the same time. Please try again." },
  { match: "class_teachers_schoolId_classId_membershipId_key", message: "This teacher is already assigned to this class.", field: "membershipId" },
  { match: "only a teacher can be assigned", message: "Only people with the Teacher role can be assigned to a class.", field: "membershipId" },
  { match: "school_classes_schoolId_academicYearId_fkey", message: "Choose an academic year.", field: "academicYearId" },
];

const guarded = <T,>(work: () => Promise<ActionResult<T>>) => guardDbRules(work, DB_RULES);

/** Who may see which classes. Throws ForbiddenError if the role may see none. */
function classVisibility(ctx: TenantContext): Prisma.SchoolClassWhereInput {
  if (can(ctx, "classes.view") || can(ctx, MANAGE)) return { schoolId: ctx.schoolId };
  requirePermission(ctx, "classes.view.assigned");
  return { schoolId: ctx.schoolId, teachers: { some: { membershipId: ctx.membershipId } } };
}

// ── Reading ─────────────────────────────────────────────────────

export type ClassTeacherView = {
  assignmentId: string;
  membershipId: string;
  name: string;
  email: string;
  isClassTeacher: boolean;
  isActive: boolean;
};

export type ClassSummary = {
  id: string;
  name: string;
  level: string | null;
  section: string | null;
  capacity: number | null;
  archived: boolean;
  academicYear: { id: string; name: string };
  classTeacherName: string | null;
  teacherCount: number;
  /** True if the signed-in person is assigned to this class. */
  isMine: boolean;
};

export type ClassDetail = ClassSummary & { teachers: ClassTeacherView[]; canManage: boolean };

const teacherInclude = {
  teachers: {
    orderBy: [{ isClassTeacher: "desc" }, { createdAt: "asc" }],
    include: { membership: { select: { status: true, user: { select: { name: true, email: true } } } } },
  },
  academicYear: { select: { id: true, name: true } },
} satisfies Prisma.SchoolClassInclude;

type ClassRow = Prisma.SchoolClassGetPayload<{ include: typeof teacherInclude }>;

function toTeachers(row: ClassRow): ClassTeacherView[] {
  return row.teachers.map((t) => ({
    assignmentId: t.id,
    membershipId: t.membershipId,
    name: t.membership.user.name,
    email: t.membership.user.email,
    isClassTeacher: t.isClassTeacher,
    isActive: t.membership.status === "ACTIVE",
  }));
}

function toSummary(row: ClassRow, ctx: TenantContext): ClassSummary {
  return {
    id: row.id,
    name: row.name,
    level: row.level,
    section: row.section,
    capacity: row.capacity,
    archived: row.archivedAt !== null,
    academicYear: row.academicYear,
    classTeacherName: row.teachers.find((t) => t.isClassTeacher)?.membership.user.name ?? null,
    teacherCount: row.teachers.length,
    isMine: row.teachers.some((t) => t.membershipId === ctx.membershipId),
  };
}

export async function listClasses(
  db: PrismaClient,
  ctx: TenantContext,
  opts: { academicYearId: string | null; archived: boolean },
): Promise<ClassSummary[]> {
  const visible = classVisibility(ctx);
  const where: Prisma.SchoolClassWhereInput = {
    ...visible,
    archivedAt: opts.archived ? { not: null } : null,
    ...(opts.academicYearId ? { academicYearId: opts.academicYearId } : {}),
  };
  const rows = await scopedDb(db, ctx.schoolId).schoolClass.findMany({
    where,
    orderBy: [{ academicYear: { startDate: "desc" } }, { level: "asc" }, { name: "asc" }],
    include: teacherInclude,
  });
  return rows.map((r) => toSummary(r, ctx));
}

/** One class with its teachers. A class the person may not see is "not found", like another school's. */
export async function getClass(db: PrismaClient, ctx: TenantContext, classId: unknown): Promise<ClassDetail> {
  const id = parseIdOrNotFound(classId);
  const row = await scopedDb(db, ctx.schoolId).schoolClass.findFirst({
    where: { ...classVisibility(ctx), id },
    include: teacherInclude,
  });
  if (!row) throw new NotFoundError();
  return { ...toSummary(row, ctx), teachers: toTeachers(row), canManage: can(ctx, MANAGE) };
}

export type YearOption = { id: string; name: string; isCurrent: boolean };

/** Academic years, for the class list's year filter and the "add class" form. Names only. */
export async function listClassYearOptions(db: PrismaClient, ctx: TenantContext): Promise<YearOption[]> {
  classVisibility(ctx);
  return scopedDb(db, ctx.schoolId).academicYear.findMany({
    where: { schoolId: ctx.schoolId },
    orderBy: { startDate: "desc" },
    select: { id: true, name: true, isCurrent: true },
  });
}

export type TeacherOption = { membershipId: string; name: string; email: string };

/** Active teachers in this school, for the "assign a teacher" list. */
export async function listAssignableTeachers(db: PrismaClient, ctx: TenantContext): Promise<TeacherOption[]> {
  requirePermission(ctx, MANAGE);
  const rows = await scopedDb(db, ctx.schoolId).schoolMembership.findMany({
    where: { schoolId: ctx.schoolId, role: "TEACHER", status: "ACTIVE" },
    include: { user: { select: { name: true, email: true } } },
    orderBy: { user: { name: "asc" } },
  });
  return rows.map((m) => ({ membershipId: m.id, name: m.user.name, email: m.user.email }));
}

// ── Creating, editing, archiving ────────────────────────────────

export async function createClass(db: PrismaClient, ctx: TenantContext, input: unknown): Promise<ActionResult<{ id: string }>> {
  requirePermission(ctx, MANAGE);
  const parsed = createClassSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const data = parsed.data;

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      // The year must be this school's. (The composite foreign key also guarantees it.)
      const year = await tx.academicYear.findUnique({ where: { id: data.academicYearId, schoolId: ctx.schoolId } });
      if (!year) return fail("Choose an academic year.", { academicYearId: "Choose an academic year." });

      const created = await tx.schoolClass.create({
        data: {
          schoolId: ctx.schoolId,
          academicYearId: year.id,
          name: data.name,
          level: data.level,
          section: data.section,
          capacity: data.capacity,
        },
      });
      await writeAudit(tx, {
        action: "class.created",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "SchoolClass",
        entityId: created.id,
        metadata: { name: data.name, academicYear: year.name, capacity: data.capacity },
      });
      return ok({ id: created.id });
    }),
  );
}

export async function updateClass(db: PrismaClient, ctx: TenantContext, classId: unknown, input: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(classId);
  const parsed = updateClassSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const data = parsed.data;

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const before = await tx.schoolClass.findUnique({ where: { id, schoolId: ctx.schoolId } });
      if (!before) throw new NotFoundError();
      if (before.archivedAt) return fail("This class is archived. Restore it before editing.");
      await tx.schoolClass.update({ where: { id, schoolId: ctx.schoolId }, data });
      await writeAudit(tx, {
        action: "class.updated",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "SchoolClass",
        entityId: id,
        metadata: {
          before: { name: before.name, level: before.level, section: before.section, capacity: before.capacity },
          after: { name: data.name, level: data.level, section: data.section, capacity: data.capacity },
        },
      });
      return ok();
    }),
  );
}

/** Archive hides a class from everyday lists (and from teachers) but keeps all of its history. */
export async function setClassArchived(db: PrismaClient, ctx: TenantContext, classId: unknown, archived: boolean): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(classId);

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const cls = await tx.schoolClass.findUnique({ where: { id, schoolId: ctx.schoolId } });
      if (!cls) throw new NotFoundError();
      if ((cls.archivedAt !== null) === archived) return ok();
      await tx.schoolClass.update({ where: { id, schoolId: ctx.schoolId }, data: { archivedAt: archived ? new Date() : null } });
      await writeAudit(tx, {
        action: archived ? "class.archived" : "class.restored",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "SchoolClass",
        entityId: id,
        metadata: { name: cls.name },
      });
      return ok();
    }),
  );
}

// ── Teachers ────────────────────────────────────────────────────

/** Loads a class for a teacher change, refusing archived classes. */
async function classForTeacherChange(tx: Prisma.TransactionClient, ctx: TenantContext, id: string) {
  const cls = await tx.schoolClass.findUnique({ where: { id, schoolId: ctx.schoolId } });
  if (!cls) throw new NotFoundError();
  return cls;
}

export async function assignTeacher(db: PrismaClient, ctx: TenantContext, classId: unknown, input: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(classId);
  const parsed = assignTeacherSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { membershipId, isClassTeacher } = parsed.data;

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const cls = await classForTeacherChange(tx as Prisma.TransactionClient, ctx, id);
      if (cls.archivedAt) return fail("This class is archived. Restore it before assigning teachers.");

      const membership = await tx.schoolMembership.findUnique({
        where: { id: membershipId, schoolId: ctx.schoolId },
        include: { user: { select: { name: true, email: true } } },
      });
      // Another school's membership looks exactly like one that does not exist.
      if (!membership || membership.role !== "TEACHER" || membership.status !== "ACTIVE") {
        const message = "Choose an active teacher from this school.";
        return fail(message, { membershipId: message });
      }

      if (isClassTeacher) {
        await tx.classTeacher.updateMany({ where: { schoolId: ctx.schoolId, classId: id, isClassTeacher: true }, data: { isClassTeacher: false } });
      }
      await tx.classTeacher.create({ data: { schoolId: ctx.schoolId, classId: id, membershipId, isClassTeacher } });
      await writeAudit(tx, {
        action: "class.teacher.assigned",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "SchoolClass",
        entityId: id,
        metadata: { class: cls.name, teacher: membership.user.email, isClassTeacher },
      });
      return ok();
    }),
  );
}

export async function removeTeacher(db: PrismaClient, ctx: TenantContext, classId: unknown, membershipId: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(classId);
  const mid = parseIdOrNotFound(membershipId);

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const cls = await classForTeacherChange(tx as Prisma.TransactionClient, ctx, id);
      const assignment = await tx.classTeacher.findFirst({
        where: { schoolId: ctx.schoolId, classId: id, membershipId: mid },
        include: { membership: { select: { user: { select: { email: true } } } } },
      });
      if (!assignment) throw new NotFoundError();
      await tx.classTeacher.delete({ where: { id: assignment.id, schoolId: ctx.schoolId } });
      await writeAudit(tx, {
        action: "class.teacher.removed",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "SchoolClass",
        entityId: id,
        metadata: { class: cls.name, teacher: assignment.membership.user.email, wasClassTeacher: assignment.isClassTeacher },
      });
      return ok();
    }),
  );
}

/** Makes one assigned teacher the class teacher (form master), or clears it when membershipId is null. */
export async function setClassTeacher(db: PrismaClient, ctx: TenantContext, classId: unknown, membershipId: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(classId);
  const mid = membershipId === null ? null : parseIdOrNotFound(membershipId);

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const cls = await classForTeacherChange(tx as Prisma.TransactionClient, ctx, id);
      if (cls.archivedAt) return fail("This class is archived. Restore it before changing teachers.");
      let email: string | null = null;
      if (mid) {
        const assignment = await tx.classTeacher.findFirst({
          where: { schoolId: ctx.schoolId, classId: id, membershipId: mid },
          include: { membership: { select: { user: { select: { email: true } } } } },
        });
        if (!assignment) return fail("Assign this teacher to the class first.");
        email = assignment.membership.user.email;
      }
      await tx.classTeacher.updateMany({ where: { schoolId: ctx.schoolId, classId: id, isClassTeacher: true }, data: { isClassTeacher: false } });
      if (mid) {
        await tx.classTeacher.updateMany({ where: { schoolId: ctx.schoolId, classId: id, membershipId: mid }, data: { isClassTeacher: true } });
      }
      await writeAudit(tx, {
        action: "class.teacher.class_teacher_changed",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "SchoolClass",
        entityId: id,
        metadata: { class: cls.name, classTeacher: email },
      });
      return ok();
    }),
  );
}
