import { FileText, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GuardedPage } from "@/components/layout/guarded-page";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { SearchInput } from "@/components/ui/search-input";
import { InvoiceTable } from "@/features/invoices/components/invoice-table";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { parsePageParams, parseSearchQuery } from "@/lib/pagination";
import { loadInvoices, loadMoneyDisplay } from "@/server/data/fees";
import { can } from "@/server/permissions/guard";
import { INVOICE_FILTERS, type InvoiceFilter } from "@/server/services/invoices";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Invoices" };

type SearchParams = Record<string, string | string[] | undefined>;

export default function InvoicesPage({ searchParams }: PageProps<"/invoices">) {
  return <GuardedPage page="/invoices">{async (ctx) => <Invoices ctx={ctx} searchParams={await searchParams} />}</GuardedPage>;
}

const FILTER_LABELS: Record<InvoiceFilter, string> = {
  outstanding: "Not fully paid",
  overdue: "Overdue",
  paid: "Paid",
  void: "Void",
  all: "All",
};

const first = (v: SearchParams[string]) => (Array.isArray(v) ? v[0] : v);

async function Invoices({ ctx, searchParams }: { ctx: TenantContext; searchParams: SearchParams }) {
  const { page, pageSize } = parsePageParams(searchParams);
  const q = parseSearchQuery(searchParams.q) ?? "";
  const raw = first(searchParams.filter) ?? "";
  const filter: InvoiceFilter = (INVOICE_FILTERS as readonly string[]).includes(raw) ? (raw as InvoiceFilter) : "outstanding";
  const [{ invoices, total, outstanding }, { currency, dateFormat }] = await Promise.all([
    loadInvoices(ctx, { page, pageSize, q, filter }),
    loadMoneyDisplay(ctx),
  ]);
  const canManage = can(ctx, "invoices.manage");

  const filterHref = (f: InvoiceFilter) => {
    const p = new URLSearchParams();
    if (f !== "outstanding") p.set("filter", f);
    if (q) p.set("q", q);
    const s = p.toString();
    return s ? `/invoices?${s}` : "/invoices";
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Invoices"
        description={
          filter === "paid" || filter === "void"
            ? `${total} ${total === 1 ? "invoice" : "invoices"}`
            : `${total} ${total === 1 ? "invoice" : "invoices"} · ${formatMoney(outstanding, currency)} still to be paid`
        }
        actions={
          canManage ? (
            <Link href="/invoices/new" className={buttonClasses()}>
              <Plus aria-hidden className="size-4" /> New invoice
            </Link>
          ) : undefined
        }
      />
      <Card>
        <CardBody className="flex flex-wrap items-center gap-3">
          <nav aria-label="Which invoices" className="flex flex-wrap gap-1.5">
            {INVOICE_FILTERS.map((f) => (
              <Link
                key={f}
                href={filterHref(f)}
                aria-current={filter === f ? "page" : undefined}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium",
                  filter === f ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-200 text-slate-600 hover:bg-slate-50",
                )}
              >
                {FILTER_LABELS[f]}
              </Link>
            ))}
          </nav>
          <div className="w-full sm:ml-auto sm:w-72">
            <SearchInput placeholder="Invoice no., student or admission no." label="Search invoices" />
          </div>
        </CardBody>
        {invoices.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={FileText}
              title={q ? "No matching invoices" : filter === "outstanding" ? "Nothing outstanding" : "No invoices here"}
              description={
                q
                  ? "Try a different search."
                  : canManage
                    ? "Issue invoices from an active fee structure (Invoice a class), or one at a time with New invoice."
                    : undefined
              }
            />
          </div>
        ) : (
          <>
            <InvoiceTable invoices={invoices} dateFormat={dateFormat} />
            <div className="border-t border-slate-100 px-5 py-3">
              <Pagination pathname="/invoices" searchParams={searchParams} page={page} pageSize={pageSize} total={total} />
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
