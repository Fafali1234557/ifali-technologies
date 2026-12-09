import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Alert } from "@/components/ui/alert";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { PAYMENT_METHOD_LABELS } from "@/features/payments/labels";
import { cn } from "@/lib/cn";
import { formatCalendarDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { loadMoneyDisplay } from "@/server/data/fees";
import { loadFinanceReport } from "@/server/data/reports";
import type { FinanceReport, ReportPreset } from "@/server/services/reports";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Reports" };

type SearchParams = Record<string, string | string[] | undefined>;
const first = (v: SearchParams[string]) => (Array.isArray(v) ? v[0] : v);

export default function ReportsPage({ searchParams }: PageProps<"/reports">) {
  return <GuardedPage page="/reports">{async (ctx) => <Reports ctx={ctx} searchParams={await searchParams} />}</GuardedPage>;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

async function Reports({ ctx, searchParams }: { ctx: TenantContext; searchParams: SearchParams }) {
  const [r, { dateFormat }] = await Promise.all([
    loadFinanceReport(ctx, { preset: first(searchParams.period), from: first(searchParams.from), to: first(searchParams.to) }),
    loadMoneyDisplay(ctx),
  ]);
  const m = (n: number) => formatMoney(n, r.currency);
  const date = (iso: string) => formatCalendarDate(iso, dateFormat);

  return (
    <div className="space-y-6">
      <PageHeader title="Reports" description={`Money invoiced and received from ${date(r.range.from)} to ${date(r.range.to)}.`} />
      <PeriodPicker r={r} />
      {r.range.error && <Alert tone="warning">{r.range.error}</Alert>}

      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Invoiced" value={m(r.invoiced.total)} note={`${count(r.invoiced.count, "invoice")} issued in this period`} />
        <Stat
          label="Received"
          value={m(r.received.total)}
          note={`${count(r.received.count, "payment")} in this period`}
        />
        <Stat
          label="Still owed on these invoices"
          value={m(r.invoiced.balance)}
          note={`${m(r.invoiced.paid)} of it paid so far`}
          tone={r.invoiced.balance > 0 ? "warning" : undefined}
        />
        <Stat
          label="Still owed today, all invoices"
          value={m(r.owedNow.total)}
          note={`${count(r.owedNow.invoices, "unpaid invoice")}${r.owedNow.overdueInvoices > 0 ? `, ${m(r.owedNow.overdue)} overdue` : ""}`}
          href="/invoices"
        />
      </dl>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Received by payment method" description="Payments in this period." />
          {r.byMethod.length === 0 ? (
            <CardBody>
              <p className="text-sm text-slate-600">No payments in this period.</p>
            </CardBody>
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Method</TH>
                  <TH className="text-right">Payments</TH>
                  <TH className="text-right">Amount</TH>
                  <TH className="text-right">Share</TH>
                </TR>
              </THead>
              <TBody>
                {r.byMethod.map((x) => (
                  <TR key={x.method}>
                    <TD>{PAYMENT_METHOD_LABELS[x.method]}</TD>
                    <TD className="text-right tabular-nums">{x.count}</TD>
                    <TD className="text-right tabular-nums">{m(x.total)}</TD>
                    <TD className="text-right tabular-nums">{r.received.total > 0 ? `${Math.round((x.total / r.received.total) * 100)}%` : "—"}</TD>
                  </TR>
                ))}
                <TR>
                  <TD className="font-semibold">Total</TD>
                  <TD className="text-right font-semibold tabular-nums">{r.received.count}</TD>
                  <TD className="text-right font-semibold tabular-nums">{m(r.received.total)}</TD>
                  <TD />
                </TR>
              </TBody>
            </Table>
          )}
        </Card>

        <Card>
          <CardHeader title="Month by month" description="Invoiced by issue date, received by payment date." />
          <Table>
            <THead>
              <TR>
                <TH>Month</TH>
                <TH className="text-right">Invoiced</TH>
                <TH className="text-right">Received</TH>
                <TH className="text-right">Payments</TH>
              </TR>
            </THead>
            <TBody>
              {r.byMonth.map((row) => (
                <TR key={row.month}>
                  <TD>{monthLabel(row.month)}</TD>
                  <TD className="text-right tabular-nums">{m(row.invoiced)}</TD>
                  <TD className="text-right tabular-nums">{m(row.received)}</TD>
                  <TD className="text-right tabular-nums">{row.payments}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      </div>

      <ul className="list-disc space-y-1 pl-5 text-xs text-slate-500">
        <li>Voided invoices and reversed payments are not counted.</li>
        {r.invoiced.voidedCount > 0 && <li>{count(r.invoiced.voidedCount, "invoice")} issued in this period {r.invoiced.voidedCount === 1 ? "was" : "were"} voided.</li>}
        {r.received.reversedCount > 0 && (
          <li>
            {count(r.received.reversedCount, "payment")} ({m(r.received.reversedTotal)}) in this period {r.received.reversedCount === 1 ? "was" : "were"} reversed.
          </li>
        )}
        <li>&quot;Still owed today&quot; covers every unpaid invoice as of {date(r.today)}, whatever period you choose.</li>
      </ul>
    </div>
  );
}

function Stat({ label, value, note, href, tone }: { label: string; value: ReactNode; note?: ReactNode; href?: string; tone?: "warning" }) {
  const body = (
    <Card className={cn("h-full p-5", href && "transition hover:border-brand-300")}>
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className={cn("mt-1 font-display text-2xl font-bold tabular-nums", tone === "warning" ? "text-red-700" : "text-slate-900")}>{value}</dd>
      {note && <dd className="mt-1 text-xs text-slate-500">{note}</dd>}
    </Card>
  );
  return <div>{href ? <Link href={href}>{body}</Link> : body}</div>;
}

function PeriodPicker({ r }: { r: FinanceReport }) {
  const presets: { key: Exclude<ReportPreset, "custom">; label: string; show: boolean }[] = [
    { key: "month", label: "This month", show: true },
    { key: "last-month", label: "Last month", show: true },
    { key: "term", label: r.current.term ? `This term (${r.current.term.name})` : "This term", show: r.current.term !== null },
    { key: "year", label: r.current.year ? `This year (${r.current.year.name})` : "This year", show: r.current.year !== null },
  ];
  const active = r.range.error ? "month" : r.range.preset;
  const pill = (on: boolean) =>
    cn("rounded-full border px-3 py-1 text-xs font-medium", on ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-200 text-slate-600 hover:bg-slate-50");

  return (
    <Card>
      <CardBody className="flex flex-wrap items-end gap-4">
        <nav aria-label="Report period" className="flex flex-wrap gap-1.5">
          {presets
            .filter((p) => p.show)
            .map((p) => (
              <Link key={p.key} href={p.key === "month" ? "/reports" : `/reports?period=${p.key}`} aria-current={active === p.key ? "page" : undefined} className={pill(active === p.key)}>
                {p.label}
              </Link>
            ))}
        </nav>
        {/* A plain GET form: works without JavaScript and keeps the period in the URL. */}
        <form action="/reports" method="get" className="flex flex-wrap items-end gap-2 sm:ml-auto">
          <input type="hidden" name="period" value="custom" />
          <label className="space-y-1 text-xs font-medium text-slate-700">
            <span className="block">From</span>
            <Input type="date" name="from" defaultValue={r.range.from} required className="h-9 w-40" />
          </label>
          <label className="space-y-1 text-xs font-medium text-slate-700">
            <span className="block">To</span>
            <Input type="date" name="to" defaultValue={r.range.to} required className="h-9 w-40" />
          </label>
          <button type="submit" className={buttonClasses({ variant: "secondary", size: "sm" })}>
            Show
          </button>
        </form>
      </CardBody>
    </Card>
  );
}
