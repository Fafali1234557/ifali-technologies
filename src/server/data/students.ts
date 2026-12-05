import "server-only";
import { listParentAccounts } from "@/server/services/parent-portal";
import type { AdmissionStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { todayIn } from "@/server/services/sequences";
import { can } from "@/server/permissions/guard";
import { getStudent, listClassRoster, listPlacementClasses, listStudents } from "@/server/services/students";
import type { TenantContext } from "@/server/tenant/resolve";

/** Read-only loaders for the Students and Admissions pages (pages may not import the db). */

export function loadStudents(
  ctx: TenantContext,
  opts: { page: number; pageSize: number; q: string; statuses: AdmissionStatus[] | null; classId: string | null },
) {
  return listStudents(db, ctx, opts);
}

export async function loadStudentDetail(ctx: TenantContext, studentId: unknown) {
  const student = await getStudent(db, ctx, studentId);
  const classes = student.canManage ? await listPlacementClasses(db, ctx) : [];
  return { student, classes };
}

export function loadPlacementClasses(ctx: TenantContext) {
  return can(ctx, "students.manage") ? listPlacementClasses(db, ctx) : Promise.resolve([]);
}

export function loadClassRoster(ctx: TenantContext, classId: string) {
  return listClassRoster(db, ctx, classId);
}

/** Today's date (YYYY-MM-DD) in the school's time zone, for date box defaults. */
export async function loadSchoolToday(ctx: TenantContext): Promise<string> {
  const school = await db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timeZone: true } });
  return todayIn(school.timeZone);
}

/** The school's date format, for showing dates. */
export async function loadDateFormat(ctx: TenantContext): Promise<string> {
  const school = await db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { dateFormat: true } });
  return school.dateFormat;
}

/** Parent accounts an admin can link to a guardian (empty for anyone else). */
export function loadParentAccounts(ctx: TenantContext) {
  return can(ctx, "students.manage") ? listParentAccounts(db, ctx) : Promise.resolve([]);
}
