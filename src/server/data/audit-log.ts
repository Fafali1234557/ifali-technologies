import "server-only";
import { db } from "@/server/db";
import { listAuditLog, listAuditPeople, type AuditFilter } from "@/server/services/audit-log";
import type { TenantContext } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";

/** Read-only loaders for the audit log page (pages may not import the db). */

export const loadAuditLog = (ctx: TenantContext, f: AuditFilter) => listAuditLog(db, ctx, f);
export const loadAuditPeople = (ctx: TenantContext) => listAuditPeople(db, ctx);

export const loadSchoolClock = (ctx: TenantContext) =>
  scopedDb(db, ctx.schoolId).school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timeZone: true, dateFormat: true } });
