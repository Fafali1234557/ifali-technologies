import "server-only";
import { db } from "@/server/db";
import { can } from "@/server/permissions/guard";
import { getMyFees, getMyInvoice, getMyReceipt, listMyChildren, listMyInvoicePayments } from "@/server/services/parent-portal";
import type { TenantContext } from "@/server/tenant/resolve";

/** Read-only loaders for the parent portal pages. Every one is limited to the parent's own children. */
export const loadMyChildren = (ctx: TenantContext) => listMyChildren(db, ctx);
export const loadMyFees = (ctx: TenantContext) => getMyFees(db, ctx);
export const loadMyInvoice = (ctx: TenantContext, id: unknown) => getMyInvoice(db, ctx, id);
export const loadMyReceipt = (ctx: TenantContext, id: unknown) => getMyReceipt(db, ctx, id);
export const loadMyInvoicePayments = (ctx: TenantContext, invoiceId: string) =>
  can(ctx, "payments.view.linked") ? listMyInvoicePayments(db, ctx, invoiceId) : Promise.resolve(null);
