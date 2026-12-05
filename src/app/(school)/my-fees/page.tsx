import { Receipt } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { INVOICE_STATUS } from "@/features/invoices/labels";
import { PAYMENT_METHOD_LABELS } from "@/features/payments/labels";
import type { PaymentMethod } from "@/generated/prisma/enums";
import { formatCalendarDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { loadMoneyDisplay } from "@/server/data/fees";
import { loadMyFees } from "@/server/data/parent-portal";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Fees & payments" };

export default function MyFeesPage() {
  return <GuardedPage page="/my-fees">{(ctx) => <MyFees ctx={ctx} />}</GuardedPage>;
}

async function MyFees({ ctx }: { ctx: TenantContext }) {
  const [{ children, currency }, { dateFormat }] = await Promise.all([loadMyFees(ctx), loadMoneyDisplay(ctx)]);
  const money = (n: number) => formatMoney(n, currency);
  const date = (iso: string) => formatCalendarDate(iso, dateFormat);
  const total = children.reduce((s, c) => s + c.balance, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fees & payments"
        description={children.length > 0 ? (total > 0 ? `${money(total)} still to pay in total` : "Nothing owed. Thank you!") : undefined}
      />
      {children.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={Receipt}
              title="No children linked yet"
              description="Ask the school office to link your account to your child's record."
            />
          </CardBody>
        </Card>
      ) : (
        <>
          <Alert tone="info">To pay, use the school&rsquo;s usual way (cash at the office, mobile money or bank). Quote the invoice number. Your receipt appears here once the school records it.</Alert>
          {children.map((c) => (
            <Card key={c.id}>
              <span id={`child-${c.id}`} className="block scroll-mt-20" />
              <CardHeader
                title={c.name}
                description={`${c.admissionNumber} · ${c.balance > 0 ? `${money(c.balance)} to pay` : "Nothing owed"}`}
              />
              {c.invoices.length === 0 ? (
                <CardBody>
                  <p className="text-sm text-slate-600">No invoices yet.</p>
                </CardBody>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <THead>
                      <TR>
                        <TH>Invoice</TH>
                        <TH>Due</TH>
                        <TH>Status</TH>
                        <TH className="text-right">Total</TH>
                        <TH className="text-right">To pay</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {c.invoices.map((i) => (
                        <TR key={i.id}>
                          <TD>
                            <Link href={`/my-fees/invoices/${i.id}`} className="font-mono text-xs font-medium text-slate-900 hover:text-brand-700 hover:underline">
                              {i.invoiceNumber}
                            </Link>
                            <p className="text-xs text-slate-500">{i.title}</p>
                          </TD>
                          <TD className="text-sm whitespace-nowrap text-slate-600">{date(i.dueDate)}</TD>
                          <TD>
                            <span className="flex flex-wrap gap-1">
                              <Badge tone={INVOICE_STATUS[i.status].tone}>{INVOICE_STATUS[i.status].label}</Badge>
                              {i.overdue && <Badge tone="danger">Overdue</Badge>}
                            </span>
                          </TD>
                          <TD className="text-right text-sm tabular-nums text-slate-900">{money(i.total)}</TD>
                          <TD className="text-right text-sm font-medium tabular-nums text-slate-900">{money(i.balance)}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </div>
              )}
              {c.payments && c.payments.length > 0 && (
                <div className="border-t border-slate-100 px-5 py-4">
                  <h3 className="mb-2 text-sm font-semibold text-slate-900">Receipts</h3>
                  <ul className="divide-y divide-slate-100 text-sm">
                    {c.payments.map((p) => (
                      <li key={p.id} className="flex flex-wrap justify-between gap-3 py-2">
                        <span>
                          <Link href={`/my-fees/receipts/${p.id}`} className="font-mono text-xs text-slate-900 hover:text-brand-700 hover:underline">
                            {p.receiptNumber}
                          </Link>{" "}
                          <span className="text-slate-600">
                            {date(p.paidOn)} · {PAYMENT_METHOD_LABELS[p.method as PaymentMethod]}
                          </span>
                          {p.reversed && (
                            <span className="ml-2">
                              <Badge tone="neutral">Cancelled</Badge>
                            </span>
                          )}
                        </span>
                        <span className={`tabular-nums ${p.reversed ? "text-slate-400 line-through" : "text-slate-900"}`}>{money(p.amount)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          ))}
        </>
      )}
    </div>
  );
}
