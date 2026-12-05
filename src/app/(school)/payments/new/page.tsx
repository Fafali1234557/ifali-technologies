import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GuardedPage } from "@/components/layout/guarded-page";
import { PageHeader } from "@/components/ui/page-header";
import { PaymentForm } from "@/features/payments/components/payment-form";
import { loadMoneyDisplay } from "@/server/data/fees";
import { loadPaymentForm } from "@/server/data/payments";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Record payment" };

export default function NewPaymentPage({ searchParams }: PageProps<"/payments/new">) {
  return (
    <GuardedPage page={["payments.record"]}>
      {async (ctx) => {
        const student = (await searchParams).student;
        return <NewPayment ctx={ctx} studentId={typeof student === "string" ? student : null} />;
      }}
    </GuardedPage>
  );
}

async function NewPayment({ ctx, studentId }: { ctx: TenantContext; studentId: string | null }) {
  const [{ today, currency, preset }, { dateFormat }] = await Promise.all([loadPaymentForm(ctx, studentId), loadMoneyDisplay(ctx)]);
  return (
    <div className="space-y-6">
      <Link href="/payments" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-700">
        <ArrowLeft aria-hidden className="size-4" /> Payments
      </Link>
      <PageHeader title="Record payment" description="Record money as soon as it is received. A receipt number is given automatically." />
      <PaymentForm preset={preset} today={today} currency={currency} dateFormat={dateFormat} />
    </div>
  );
}
