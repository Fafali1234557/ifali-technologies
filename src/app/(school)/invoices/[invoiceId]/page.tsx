import { ArrowLeft, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Alert } from "@/components/ui/alert";
import { buttonClasses } from "@/components/ui/button";
import { PrintButton, VoidInvoiceButton } from "@/features/invoices/components/invoice-buttons";
import { InvoiceDocument } from "@/features/invoices/components/invoice-document";
import { formatCalendarDate } from "@/lib/dates";
import { loadInvoice, loadMoneyDisplay } from "@/server/data/fees";
import { loadInvoicePayments } from "@/server/data/payments";
import { NotFoundError } from "@/server/errors";
import { can } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Invoice" };

export default function InvoicePage({ params }: PageProps<"/invoices/[invoiceId]">) {
  return <GuardedPage page="/invoices">{async (ctx) => <Invoice ctx={ctx} invoiceId={(await params).invoiceId} />}</GuardedPage>;
}

async function Invoice({ ctx, invoiceId }: { ctx: TenantContext; invoiceId: string }) {
  let inv: Awaited<ReturnType<typeof loadInvoice>>;
  try {
    inv = await loadInvoice(ctx, invoiceId);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const [{ dateFormat }, payments] = await Promise.all([loadMoneyDisplay(ctx), loadInvoicePayments(ctx, inv.id)]);
  const canPay = can(ctx, "payments.record") && (inv.status === "ISSUED" || inv.status === "PARTIALLY_PAID");
  const date = (iso: string) => formatCalendarDate(iso, dateFormat);
  const isVoid = inv.status === "VOID";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/invoices" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-700">
          <ArrowLeft aria-hidden className="size-4" /> Invoices
        </Link>
        <div className="flex gap-2">
          {canPay && (
            <Link href={`/payments/new?student=${inv.student.id}`} className={buttonClasses()}>
              <Wallet aria-hidden className="size-4" /> Record payment
            </Link>
          )}
          <PrintButton />
          {inv.canManage && !isVoid && inv.amountPaid === 0 && <VoidInvoiceButton invoiceId={inv.id} invoiceNumber={inv.invoiceNumber} />}
        </div>
      </div>

      {inv.voided && (
        <Alert tone="warning" title="This invoice is void">
          {inv.voided.reason}
          {inv.voided.by ? ` — ${inv.voided.by}` : ""}, {date(inv.voided.at.slice(0, 10))}.
        </Alert>
      )}

      <InvoiceDocument inv={inv} dateFormat={dateFormat} payments={payments} receiptHref={(id) => `/payments/${id}`} />
    </div>
  );
}
