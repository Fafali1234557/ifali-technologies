import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Alert } from "@/components/ui/alert";
import { PrintButton } from "@/features/invoices/components/invoice-buttons";
import { ReceiptDocument } from "@/features/payments/components/receipt-document";
import { ReversePaymentButton } from "@/features/payments/components/reverse-payment-button";
import { formatCalendarDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { loadMoneyDisplay } from "@/server/data/fees";
import { loadPayment } from "@/server/data/payments";
import { NotFoundError } from "@/server/errors";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Receipt" };

export default function ReceiptPage({ params }: PageProps<"/payments/[paymentId]">) {
  return <GuardedPage page="/payments">{async (ctx) => <Receipt ctx={ctx} paymentId={(await params).paymentId} />}</GuardedPage>;
}

async function Receipt({ ctx, paymentId }: { ctx: TenantContext; paymentId: string }) {
  let p: Awaited<ReturnType<typeof loadPayment>>;
  try {
    p = await loadPayment(ctx, paymentId);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const { dateFormat } = await loadMoneyDisplay(ctx);
  const money = (n: number) => formatMoney(n, p.currency);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/payments" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-700">
          <ArrowLeft aria-hidden className="size-4" /> Payments
        </Link>
        <div className="flex gap-2">
          <PrintButton />
          {p.canReverse && <ReversePaymentButton paymentId={p.id} receiptNumber={p.receiptNumber} amountLabel={money(p.amount)} />}
        </div>
      </div>

      {p.reversal && (
        <Alert tone="warning" title="This payment was reversed">
          {p.reversal.reason} — {p.reversal.by}, {formatCalendarDate(p.reversal.at.slice(0, 10), dateFormat)}. The money is shown as owed again on the
          invoices.
        </Alert>
      )}

      <ReceiptDocument p={p} dateFormat={dateFormat} invoiceHref={(id) => `/invoices/${id}`} />
    </div>
  );
}
