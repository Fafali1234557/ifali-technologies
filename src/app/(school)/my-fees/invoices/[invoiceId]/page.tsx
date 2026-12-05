import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GuardedPage } from "@/components/layout/guarded-page";
import { PrintButton } from "@/features/invoices/components/invoice-buttons";
import { InvoiceDocument } from "@/features/invoices/components/invoice-document";
import { loadMoneyDisplay } from "@/server/data/fees";
import { loadMyInvoice, loadMyInvoicePayments } from "@/server/data/parent-portal";
import { NotFoundError } from "@/server/errors";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Invoice" };

export default function MyInvoicePage({ params }: PageProps<"/my-fees/invoices/[invoiceId]">) {
  return <GuardedPage page={["invoices.view.linked"]}>{async (ctx) => <MyInvoice ctx={ctx} invoiceId={(await params).invoiceId} />}</GuardedPage>;
}

async function MyInvoice({ ctx, invoiceId }: { ctx: TenantContext; invoiceId: string }) {
  let inv: Awaited<ReturnType<typeof loadMyInvoice>>;
  try {
    // Only an invoice of one of this parent's own children; anything else is "not found".
    inv = await loadMyInvoice(ctx, invoiceId);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const [{ dateFormat }, payments] = await Promise.all([loadMoneyDisplay(ctx), loadMyInvoicePayments(ctx, inv.id)]);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/my-fees" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-700">
          <ArrowLeft aria-hidden className="size-4" /> Fees & payments
        </Link>
        <PrintButton />
      </div>
      <InvoiceDocument inv={inv} dateFormat={dateFormat} payments={payments} receiptHref={(id) => `/my-fees/receipts/${id}`} />
    </div>
  );
}
