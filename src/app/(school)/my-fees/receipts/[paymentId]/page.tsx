import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Alert } from "@/components/ui/alert";
import { PrintButton } from "@/features/invoices/components/invoice-buttons";
import { ReceiptDocument } from "@/features/payments/components/receipt-document";
import { loadMoneyDisplay } from "@/server/data/fees";
import { loadMyReceipt } from "@/server/data/parent-portal";
import { NotFoundError } from "@/server/errors";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Receipt" };

export default function MyReceiptPage({ params }: PageProps<"/my-fees/receipts/[paymentId]">) {
  return <GuardedPage page={["payments.view.linked"]}>{async (ctx) => <MyReceipt ctx={ctx} paymentId={(await params).paymentId} />}</GuardedPage>;
}

async function MyReceipt({ ctx, paymentId }: { ctx: TenantContext; paymentId: string }) {
  let p: Awaited<ReturnType<typeof loadMyReceipt>>;
  try {
    // Only a receipt of one of this parent's own children; anything else is "not found".
    p = await loadMyReceipt(ctx, paymentId);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const { dateFormat } = await loadMoneyDisplay(ctx);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/my-fees" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-700">
          <ArrowLeft aria-hidden className="size-4" /> Fees & payments
        </Link>
        <PrintButton />
      </div>
      {p.reversal && (
        <Alert tone="warning" title="This receipt was cancelled">
          The school cancelled this payment record, so it no longer counts towards your fees. Please contact the school office if you have questions.
        </Alert>
      )}
      <ReceiptDocument p={p} dateFormat={dateFormat} invoiceHref={(id) => `/my-fees/invoices/${id}`} />
    </div>
  );
}
