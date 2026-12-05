import "server-only";
import { db } from "@/server/db";
import { getAdminDashboard, getFinanceDashboard, getTeacherDashboard } from "@/server/services/dashboards";
import { listMyChildren } from "@/server/services/parent-portal";
import type { TenantContext } from "@/server/tenant/resolve";

/** Read-only loaders for the dashboard (pages may not import the db). */
export const loadAdminDashboard = (ctx: TenantContext) => getAdminDashboard(db, ctx);
export const loadFinanceDashboard = (ctx: TenantContext) => getFinanceDashboard(db, ctx);
export const loadTeacherDashboard = (ctx: TenantContext) => getTeacherDashboard(db, ctx);
export const loadParentDashboard = (ctx: TenantContext) => listMyChildren(db, ctx);
