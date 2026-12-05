import { ArrowLeft, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { DuplicateStructureButton, InvoiceClassButton, StructureStatusButtons } from "@/features/fees/components/structure-buttons";
import { STRUCTURE_STATUS } from "@/features/invoices/labels";
import { formatMoney } from "@/lib/money";
import { loadFeeStructure, loadInvoiceFormOptions, loadMoneyDisplay } from "@/server/data/fees";
import { NotFoundError } from "@/server/errors";
import { can } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Fee structure" };

export default function FeeStructurePage({ params }: PageProps<"/fees/[structureId]">) {
  return <GuardedPage page="/fees">{async (ctx) => <Structure ctx={ctx} structureId={(await params).structureId} />}</GuardedPage>;
}

async function Structure({ ctx, structureId }: { ctx: TenantContext; structureId: string }) {
  let s: Awaited<ReturnType<typeof loadFeeStructure>>;
  try {
    s = await loadFeeStructure(ctx, structureId);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const { currency } = await loadMoneyDisplay(ctx);
  const canInvoice = s.status === "ACTIVE" && can(ctx, "invoices.manage");
  const invoiceOptions = canInvoice ? await loadInvoiceFormOptions(ctx) : null;
  const classes =
    invoiceOptions?.classes.filter((c) => c.academicYearId === s.academicYear.id && (!s.class || c.id === s.class.id)) ?? [];

  return (
    <div className="space-y-6">
      <Link href="/fees" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-700">
        <ArrowLeft aria-hidden className="size-4" /> Fee structures
      </Link>
      <PageHeader
        title={s.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>{[s.academicYear.name, s.term?.name ?? "Any term", s.class?.name ?? "Any class"].join(" · ")}</span>
            <Badge tone={STRUCTURE_STATUS[s.status].tone}>{STRUCTURE_STATUS[s.status].label}</Badge>
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {invoiceOptions && (
              <InvoiceClassButton
                structureId={s.id}
                structureName={s.name}
                total={s.total}
                currency={currency}
                classes={classes}
                today={invoiceOptions.today}
              />
            )}
            {s.canManage && (
              <>
                {s.editable && (
                  <Link href={`/fees/${s.id}/edit`} className={buttonClasses({ variant: "secondary" })}>
                    <Pencil aria-hidden className="size-4" /> Edit
                  </Link>
                )}
                <StructureStatusButtons structureId={s.id} status={s.status} invoiceCount={s.invoiceCount} />
                <DuplicateStructureButton structureId={s.id} />
              </>
            )}
          </div>
        }
      />

      {s.status === "DRAFT" && s.canManage && (
        <Alert tone="info" title="This is a draft">
          Check the fees, then press Activate. Invoices can only be issued from active fee structures.
        </Alert>
      )}
      {s.canManage && !s.editable && s.status !== "ARCHIVED" && s.invoiceCount > 0 && (
        <Alert tone="info">
          {s.invoiceCount} {s.invoiceCount === 1 ? "invoice was" : "invoices were"} issued from this fee structure, so its fees are locked. To change
          fees for next time, use Duplicate.
        </Alert>
      )}

      <Card>
        <CardHeader title="Fees" description={`${s.itemCount} ${s.itemCount === 1 ? "fee" : "fees"}`} />
        <div className="overflow-x-auto">
          <Table>
            <THead>
              <TR>
                <TH>Category</TH>
                <TH>Description</TH>
                <TH className="text-right">Amount</TH>
              </TR>
            </THead>
            <TBody>
              {s.items.map((i) => (
                <TR key={i.id}>
                  <TD className="text-sm text-slate-600">{i.categoryName}</TD>
                  <TD className="text-sm text-slate-900">{i.description}</TD>
                  <TD className="text-right text-sm tabular-nums text-slate-900">{formatMoney(i.amount, currency)}</TD>
                </TR>
              ))}
              <TR>
                <TD colSpan={2} className="text-right text-sm font-semibold text-slate-900">
                  Total
                </TD>
                <TD className="text-right text-sm font-semibold tabular-nums text-slate-900">{formatMoney(s.total, currency)}</TD>
              </TR>
            </TBody>
          </Table>
        </div>
      </Card>

      {s.invoiceCount > 0 && can(ctx, "invoices.view") && (
        <p className="text-sm text-slate-600">
          <Link href="/invoices?filter=all" className="font-medium text-brand-700 hover:underline">
            See invoices
          </Link>{" "}
          ({s.invoiceCount} issued from this fee structure).
        </p>
      )}
    </div>
  );
}
