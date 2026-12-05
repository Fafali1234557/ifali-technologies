import { ArrowLeft, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { PrintButton, VoidInvoiceButton } from "@/features/invoices/components/invoice-buttons";
import { INVOICE_STATUS } from "@/features/invoices/labels";
import { PAYMENT_METHOD_LABELS } from "@/features/payments/labels";
import { formatCalendarDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { loadInvoice, loadMoneyDisplay } from "@/server/data/fees";
import { loadInvoicePayments } from "@/server/data/payments";
import { NotFoundError } from "@/server/errors";
import { can } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Invoice" };

export default function InvoicePage({ params }: PageProps<"/invoices/[invoiceId]">) {
  return <GuardedPage page="/invoices">{async (ctx) => <Invoice ctx={ctx} invoiceId={(await params).invoiceId} />}</GuardedPage>;
}

async function Invoice({ ctx, invoiceId }: { ctx: TenantContext; invoiceId: string }) {
  let inv: Awaited<ReturnType<typeof loadInvoice>>;
  try {
    inv = await loadInvoice(ctx, invoiceId);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const [{ dateFormat }, payments] = await Promise.all([loadMoneyDisplay(ctx), loadInvoicePayments(ctx, inv.id)]);
  const canPay = can(ctx, "payments.record") && (inv.status === "ISSUED" || inv.status === "PARTIALLY_PAID");
  const money = (n: number) => formatMoney(n, inv.currency);
  const date = (iso: string) => formatCalendarDate(iso, dateFormat);
  const isVoid = inv.status === "VOID";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/invoices" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-700">
          <ArrowLeft aria-hidden className="size-4" /> Invoices
        </Link>
        <div className="flex gap-2">
          {canPay && (
            <Link href={`/payments/new?student=${inv.student.id}`} className={buttonClasses()}>
              <Wallet aria-hidden className="size-4" /> Record payment
            </Link>
          )}
          <PrintButton />
          {inv.canManage && !isVoid && inv.amountPaid === 0 && <VoidInvoiceButton invoiceId={inv.id} invoiceNumber={inv.invoiceNumber} />}
        </div>
      </div>

      {inv.voided && (
        <Alert tone="warning" title="This invoice is void">
          {inv.voided.reason}
          {inv.voided.by ? ` — ${inv.voided.by}` : ""}, {date(inv.voided.at.slice(0, 10))}.
        </Alert>
      )}

      <article className="relative mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-10 print:max-w-none print:border-0 print:p-0 print:shadow-none">
        {isVoid && (
          <p aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center text-8xl font-black tracking-widest text-red-500/15 select-none">
            VOID
          </p>
        )}
        <header className="flex flex-wrap justify-between gap-6 border-b border-slate-200 pb-6">
          <div>
            <p className="text-lg font-bold text-slate-900">{inv.school.name}</p>
            {inv.school.address && <p className="text-sm whitespace-pre-line text-slate-600">{inv.school.address}</p>}
            <p className="text-sm text-slate-600">{[inv.school.phone, inv.school.email].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="text-right">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">INVOICE</h1>
            <p className="font-mono text-sm text-slate-700">{inv.invoiceNumber}</p>
            <p className="mt-1 flex justify-end gap-1 print:hidden">
              <Badge tone={INVOICE_STATUS[inv.status].tone}>{INVOICE_STATUS[inv.status].label}</Badge>
              {inv.overdue && <Badge tone="danger">Overdue</Badge>}
            </p>
          </div>
        </header>

        <section className="grid gap-6 border-b border-slate-200 py-6 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Billed to</p>
            <p className="font-medium text-slate-900">{inv.student.name}</p>
            <p className="text-sm text-slate-600">
              {inv.student.admissionNumber}
              {inv.className ? ` · ${inv.className}` : ""}
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:text-right">
            <dt className="text-slate-500">Issued</dt>
            <dd className="text-slate-900">{date(inv.issueDate)}</dd>
            <dt className="text-slate-500">Due</dt>
            <dd className="text-slate-900">{date(inv.dueDate)}</dd>
            {inv.term && (
              <>
                <dt className="text-slate-500">Term</dt>
                <dd className="text-slate-900">{inv.term}</dd>
              </>
            )}
          </dl>
        </section>

        <section className="py-6">
          <h2 className="mb-3 font-semibold text-slate-900">{inv.title}</h2>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500 uppercase">
                <th className="py-2 font-semibold">Description</th>
                <th className="py-2 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {inv.items.map((i) => (
                <tr key={i.id}>
                  <td className="py-2 text-slate-800">
                    {i.kind === "DISCOUNT" ? `Discount: ${i.description}` : i.description}
                    {i.category && i.kind === "CHARGE" && <span className="ml-2 text-xs text-slate-500">({i.category})</span>}
                  </td>
                  <td className="py-2 text-right tabular-nums text-slate-900">{i.kind === "DISCOUNT" ? `− ${money(i.amount)}` : money(i.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="mt-4 ml-auto max-w-xs space-y-1 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-600">Subtotal</dt>
              <dd className="tabular-nums">{money(inv.subtotal)}</dd>
            </div>
            {inv.discountTotal > 0 && (
              <div className="flex justify-between">
                <dt className="text-slate-600">Discount</dt>
                <dd className="tabular-nums">− {money(inv.discountTotal)}</dd>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold text-slate-900">
              <dt>Total</dt>
              <dd className="tabular-nums">{money(inv.total)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Paid</dt>
              <dd className="tabular-nums">{money(inv.amountPaid)}</dd>
            </div>
            <div className="flex justify-between text-base font-bold text-slate-900">
              <dt>Balance due</dt>
              <dd className="tabular-nums">{isVoid ? "—" : money(inv.balance)}</dd>
            </div>
          </dl>
        </section>

        {payments && payments.length > 0 && (
          <section className="border-t border-slate-200 py-6">
            <h2 className="mb-3 font-semibold text-slate-900">Payments</h2>
            <ul className="divide-y divide-slate-100 text-sm">
              {payments.map((p) => (
                <li key={p.paymentId} className="flex flex-wrap justify-between gap-3 py-2">
                  <span>
                    <Link href={`/payments/${p.paymentId}`} className="font-mono text-xs text-slate-900 hover:underline print:no-underline">
                      {p.receiptNumber}
                    </Link>{" "}
                    <span className="text-slate-600">
                      {date(p.paidOn)} · {PAYMENT_METHOD_LABELS[p.method]}
                    </span>
                    {p.status === "REVERSED" && (
                      <span className="ml-2">
                        <Badge tone="neutral">Reversed</Badge>
                      </span>
                    )}
                  </span>
                  <span className={`tabular-nums ${p.status === "REVERSED" ? "text-slate-400 line-through" : "text-slate-900"}`}>{money(p.amount)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="border-t border-slate-200 pt-4 text-xs text-slate-500">
          Issued by {inv.createdBy}. Please quote {inv.invoiceNumber} when paying.
        </footer>
      </article>
    </div>
  );
}
