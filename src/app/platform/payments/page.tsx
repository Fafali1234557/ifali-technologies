import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/layout/guarded-page";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { SubscriptionPaymentsTable } from "@/features/platform/components/subscription-payments-table";
import { formatMoney } from "@/lib/money";
import { loadPlatformPayments } from "@/server/data/platform";

export const metadata: Metadata = { title: "Payments · IFALI platform" };

export default function PaymentsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Payments />
    </Suspense>
  );
}

async function Payments() {
  const payments = await loadPlatformPayments();
  const now = new Date();
  const thisMonth = now.toISOString().slice(0, 7);
  const received = payments.filter((p) => !p.reversed);
  const monthTotal = received.filter((p) => p.paidOn.startsWith(thisMonth)).reduce((s, p) => s + p.amount, 0);
  const allTotal = received.reduce((s, p) => s + p.amount, 0);
  return (
    <div className="space-y-6">
      <PageHeader title="Subscription payments" description="Money schools have paid IFALI, newest first. Record a payment from the school's page." />
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardBody>
            <p className="text-sm text-slate-500">Received this month</p>
            <p className="text-2xl font-semibold text-slate-900">{formatMoney(monthTotal)}</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <p className="text-sm text-slate-500">Received, all payments shown</p>
            <p className="text-2xl font-semibold text-slate-900">{formatMoney(allTotal)}</p>
          </CardBody>
        </Card>
      </div>
      <Card>
        <SubscriptionPaymentsTable payments={payments} showSchool />
      </Card>
      <p className="text-xs text-slate-500">Reversed payments are shown crossed out and not counted. The latest 300 payments are shown.</p>
    </div>
  );
}
