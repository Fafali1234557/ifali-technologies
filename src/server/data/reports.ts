import "server-only";
import { db } from "@/server/db";
import { getFinanceReport } from "@/server/services/reports";
import type { TenantContext } from "@/server/tenant/resolve";

/** Read-only loaders for the Reports page (pages may not import the db). */
export const loadFinanceReport = (ctx: TenantContext, input: { preset?: string; from?: string; to?: string }) => getFinanceReport(db, ctx, input);
