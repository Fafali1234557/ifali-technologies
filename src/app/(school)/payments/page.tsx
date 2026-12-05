import { Plus, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GuardedPage } from "@/components/layout/guarded-page";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { SearchInput } from "@/components/ui/search-input";
import { PaymentTable } from "@/features/payments/components/payment-table";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { parsePageParams, parseSearchQuery } from "@/lib/pagination";
import { loadMoneyDisplay } from "@/server/data/fees";
import { loadPayments } from "@/server/data/payments";
import { can } from "@/server/permissions/guard";
import { PAYMENT_PERIODS, type PaymentPeriod } from "@/server/services/payments";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Payments" };

type SearchParams = Record<string, string | string[] | undefined>;

export default function PaymentsPage({ searchParams }: PageProps<"/payments">) {
  return <GuardedPage page="/payments">{async (ctx) => <Payments ctx={ctx} searchParams={await searchParams} />}</GuardedPage>;
}

const PERIOD_LABELS: Record<PaymentPeriod, string> = { today: "Today", month: "This month", all: "All time" };
const first = (v: SearchParams[string]) => (Array.isArray(v) ? v[0] : v);

async function Payments({ ctx, searchParams }: { ctx: TenantContext; searchParams: SearchParams }) {
  const { page, pageSize } = parsePageParams(searchParams);
  const q = parseSearchQuery(searchParams.q) ?? "";
  const rawPeriod = first(searchParams.period) ?? "";
  const period: PaymentPeriod = (PAYMENT_PERIODS as readonly string[]).includes(rawPeriod) ? (rawPeriod as PaymentPeriod) : "month";
  const includeReversed = first(searchParams.reversed) === "1";
  const [{ payments, total, collected }, { currency, dateFormat }] = await Promise.all([
    loadPayments(ctx, { page, pageSize, q, period, includeReversed }),
    loadMoneyDisplay(ctx),
  ]);
  const canRecord = can(ctx, "payments.record");

  const href = (next: { period?: PaymentPeriod; reversed?: boolean }) => {
    const p = new URLSearchParams();
    const per = next.period ?? period;
    const rev = next.reversed ?? includeReversed;
    if (per !== "month") p.set("period", per);
    if (rev) p.set("reversed", "1");
    if (q) p.set("q", q);
    const s = p.toString();
    return s ? `/payments?${s}` : "/payments";
  };
  const pill = (active: boolean) =>
    cn(
      "rounded-full border px-3 py-1 text-xs font-medium",
      active ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-200 text-slate-600 hover:bg-slate-50",
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payments"
        description={`${PERIOD_LABELS[period]}: ${formatMoney(collected, currency)} received${q ? " (matching your search)" : ""}`}
        actions={
          canRecord ? (
            <Link href="/payments/new" className={buttonClasses()}>
              <Plus aria-hidden className="size-4" /> Record payment
            </Link>
          ) : undefined
        }
      />
      <Card>
        <CardBody className="flex flex-wrap items-center gap-3">
          <nav aria-label="Period" className="flex flex-wrap gap-1.5">
            {PAYMENT_PERIODS.map((p) => (
              <Link key={p} href={href({ period: p })} aria-current={period === p ? "page" : undefined} className={pill(period === p)}>
                {PERIOD_LABELS[p]}
              </Link>
            ))}
          </nav>
          <Link href={href({ reversed: !includeReversed })} aria-pressed={includeReversed} className={pill(includeReversed)}>
            {includeReversed ? "Showing reversed" : "Show reversed"}
          </Link>
          <div className="w-full sm:ml-auto sm:w-72">
            <SearchInput placeholder="Receipt, reference or student" label="Search payments" />
          </div>
        </CardBody>
        {payments.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={Wallet}
              title={q ? "No matching payments" : "No payments in this period"}
              description={q ? "Try a different search or period." : canRecord ? "Use Record payment when a parent pays." : undefined}
            />
          </div>
        ) : (
          <>
            <PaymentTable payments={payments} dateFormat={dateFormat} />
            <div className="border-t border-slate-100 px-5 py-3">
              <Pagination pathname="/payments" searchParams={searchParams} page={page} pageSize={pageSize} total={total} />
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
