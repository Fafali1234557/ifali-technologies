import { Plus, Receipt } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { CategoryManager } from "@/features/fees/components/category-manager";
import { STRUCTURE_STATUS } from "@/features/invoices/labels";
import type { FeeStructureStatus } from "@/generated/prisma/enums";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { loadFeeCategories, loadFeeStructures, loadMoneyDisplay } from "@/server/data/fees";
import { can } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Fee structures" };

type SearchParams = Record<string, string | string[] | undefined>;

export default function FeeStructuresPage({ searchParams }: PageProps<"/fees">) {
  return <GuardedPage page="/fees">{async (ctx) => <Fees ctx={ctx} searchParams={await searchParams} />}</GuardedPage>;
}

const VIEWS: Record<string, { label: string; statuses: FeeStructureStatus[] }> = {
  current: { label: "Active and drafts", statuses: ["ACTIVE", "DRAFT"] },
  archived: { label: "Archived", statuses: ["ARCHIVED"] },
  all: { label: "All", statuses: ["DRAFT", "ACTIVE", "ARCHIVED"] },
};

const first = (v: SearchParams[string]) => (Array.isArray(v) ? v[0] : v);

async function Fees({ ctx, searchParams }: { ctx: TenantContext; searchParams: SearchParams }) {
  const canManage = can(ctx, "fees.manage");
  const rawView = first(searchParams.view) ?? "";
  const view = Object.hasOwn(VIEWS, rawView) ? rawView : "current";

  const [all, categories, { currency }] = await Promise.all([
    loadFeeStructures(ctx, { academicYearId: null, statuses: ["DRAFT", "ACTIVE", "ARCHIVED"] }),
    loadFeeCategories(ctx, canManage),
    loadMoneyDisplay(ctx),
  ]);
  // Year choices come from the structures themselves; an unknown ?year= is ignored.
  const years = [...new Map(all.map((s) => [s.academicYear.id, s.academicYear.name])).entries()];
  const yearParam = first(searchParams.year);
  const yearId = years.some(([id]) => id === yearParam) ? yearParam! : null;
  const statuses = VIEWS[view]!.statuses;
  const structures = all.filter((s) => statuses.includes(s.status) && (!yearId || s.academicYear.id === yearId));

  const href = (next: { view?: string; year?: string | null }) => {
    const p = new URLSearchParams();
    const v = next.view ?? view;
    const y = next.year === undefined ? yearId : next.year;
    if (v !== "current") p.set("view", v);
    if (y) p.set("year", y);
    const s = p.toString();
    return s ? `/fees?${s}` : "/fees";
  };
  const pill = (active: boolean) =>
    cn(
      "rounded-full border px-3 py-1 text-xs font-medium",
      active ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-200 text-slate-600 hover:bg-slate-50",
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fee structures"
        description="What each class pays, per academic year and term. Invoices are issued from active fee structures."
        actions={
          canManage && categories.some((c) => !c.archived) ? (
            <Link href="/fees/new" className={buttonClasses()}>
              <Plus aria-hidden className="size-4" /> New fee structure
            </Link>
          ) : undefined
        }
      />

      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Receipt aria-hidden className="size-4 text-brand-500" /> Fee structures
            </span>
          }
        />
        <CardBody className="flex flex-wrap items-center gap-3 border-b border-slate-100">
          <nav aria-label="Which fee structures" className="flex flex-wrap gap-1.5">
            {Object.entries(VIEWS).map(([v, { label }]) => (
              <Link key={v} href={href({ view: v })} aria-current={view === v ? "page" : undefined} className={pill(view === v)}>
                {label}
              </Link>
            ))}
          </nav>
          {years.length > 1 && (
            <nav aria-label="Academic year" className="flex flex-wrap gap-1.5 sm:ml-auto">
              <Link href={href({ year: null })} aria-current={!yearId ? "page" : undefined} className={pill(!yearId)}>
                All years
              </Link>
              {years.map(([id, name]) => (
                <Link key={id} href={href({ year: id })} aria-current={yearId === id ? "page" : undefined} className={pill(yearId === id)}>
                  {name}
                </Link>
              ))}
            </nav>
          )}
        </CardBody>
        {structures.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={Receipt}
              title={all.length === 0 ? "No fee structures yet" : "No fee structures here"}
              description={
                all.length > 0
                  ? "Try another filter."
                  : canManage
                    ? categories.length === 0
                      ? "Add a fee category below (for example Tuition), then create your first fee structure."
                      : "Create one for each class and term, e.g. “Basic 4 – Term 1 fees”."
                    : "The school hasn't set up its fees yet."
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Name</TH>
                  <TH>For</TH>
                  <TH>Status</TH>
                  <TH className="text-right">Total</TH>
                  <TH className="text-right">Invoices</TH>
                </TR>
              </THead>
              <TBody>
                {structures.map((s) => (
                  <TR key={s.id}>
                    <TD>
                      <Link href={`/fees/${s.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                        {s.name}
                      </Link>
                      <p className="text-xs text-slate-500">
                        {s.itemCount} {s.itemCount === 1 ? "fee" : "fees"}
                      </p>
                    </TD>
                    <TD className="text-sm text-slate-600">
                      {[s.academicYear.name, s.term?.name ?? "Any term", s.class?.name ?? "Any class"].join(" · ")}
                    </TD>
                    <TD>
                      <Badge tone={STRUCTURE_STATUS[s.status].tone}>{STRUCTURE_STATUS[s.status].label}</Badge>
                    </TD>
                    <TD className="text-right text-sm font-medium tabular-nums text-slate-900">{formatMoney(s.total, currency)}</TD>
                    <TD className="text-right text-sm tabular-nums text-slate-600">{s.invoiceCount}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        )}
      </Card>

      <CategoryManager categories={categories} canManage={canManage} />
    </div>
  );
}
