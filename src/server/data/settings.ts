import "server-only";
import { db } from "@/server/db";
import { getCurrentPeriod, listAcademicCalendar } from "@/server/services/academic-calendar";
import { getSchoolSettings } from "@/server/services/school-settings";
import type { TenantContext } from "@/server/tenant/resolve";

/** Read-only loaders for the settings and calendar pages (pages may not import the db). */

export function loadSchoolSettings(ctx: TenantContext) {
  return getSchoolSettings(db, ctx);
}

export async function loadAcademicCalendar(ctx: TenantContext) {
  const [years, school] = await Promise.all([
    listAcademicCalendar(db, ctx),
    db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { dateFormat: true } }),
  ]);
  return { years, dateFormat: school.dateFormat };
}

export function loadCurrentPeriod(ctx: TenantContext) {
  return getCurrentPeriod(db, ctx.schoolId);
}

/** Every time zone this server knows, for the preferences list. */
export function timeZoneOptions(): string[] {
  return Intl.supportedValuesOf("timeZone");
}
