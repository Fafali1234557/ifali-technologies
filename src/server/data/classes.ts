import "server-only";
import { db } from "@/server/db";
import { can } from "@/server/permissions/guard";
import { getClass, listAssignableTeachers, listClassYearOptions, listClasses } from "@/server/services/classes";
import type { TenantContext } from "@/server/tenant/resolve";

/** Read-only loaders for the Classes pages (pages may not import the db). */

export function loadClasses(ctx: TenantContext, opts: { academicYearId: string | null; archived: boolean }) {
  return listClasses(db, ctx, opts);
}

export function loadClassYearOptions(ctx: TenantContext) {
  return listClassYearOptions(db, ctx);
}

export async function loadClassDetail(ctx: TenantContext, classId: unknown) {
  const cls = await getClass(db, ctx, classId);
  const teacherOptions = can(ctx, "classes.manage") ? await listAssignableTeachers(db, ctx) : [];
  return { cls, teacherOptions };
}
