import "server-only";
import { db } from "@/server/db";
import { NotFoundError } from "@/server/errors";
import { can } from "@/server/permissions/guard";
import { getPayment, listInvoicePayments, listOpenInvoices, listPayments, listStudentPayments, type PaymentPeriod } from "@/server/services/payments";
import { todayIn } from "@/server/services/sequences";
import type { TenantContext } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";

/** Read-only loaders for the payment pages (pages may not import the db). */

const seesPayments = (ctx: TenantContext) => can(ctx, "payments.view") || can(ctx, "payments.record");

export const loadPayments = (ctx: TenantContext, opts: { page: number; pageSize: number; q: string; period: PaymentPeriod; includeReversed: boolean }) =>
  listPayments(db, ctx, opts);

export const loadPayment = (ctx: TenantContext, id: unknown) => getPayment(db, ctx, id);

/** A student's payments, or null if this person may not see payments. */
export const loadStudentPayments = (ctx: TenantContext, studentId: string) =>
  seesPayments(ctx) ? listStudentPayments(db, ctx, studentId) : Promise.resolve(null);

/** Payments towards one invoice, or null if this person may not see payments. */
export const loadInvoicePayments = (ctx: TenantContext, invoiceId: string) =>
  seesPayments(ctx) ? listInvoicePayments(db, ctx, invoiceId) : Promise.resolve(null);

/** The payment form's starting point: today, and optionally a student with their open invoices. */
export async function loadPaymentForm(ctx: TenantContext, studentId: string | null) {
  const school = await scopedDb(db, ctx.schoolId).school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timeZone: true, currency: true } });
  let preset = null;
  if (studentId && /^[0-9a-f-]{36}$/i.test(studentId)) {
    try {
      preset = await listOpenInvoices(db, ctx, studentId);
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
    }
  }
  return { today: todayIn(school.timeZone), currency: school.currency, preset };
}
