import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS } from "@/features/payments/labels";
import { formatCalendarDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { PaymentListItem } from "@/server/services/payments";

/** A table of payments. `showStudent` is off on a student's own page. */
export function PaymentTable({ payments, dateFormat, showStudent = true }: { payments: PaymentListItem[]; dateFormat: string; showStudent?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <THead>
          <TR>
            <TH>Receipt</TH>
            {showStudent && <TH>Student</TH>}
            <TH>Date</TH>
            <TH>Method</TH>
            <TH className="text-right">Amount</TH>
          </TR>
        </THead>
        <TBody>
          {payments.map((p) => {
            const reversed = p.status === "REVERSED";
            return (
              <TR key={p.id}>
                <TD>
                  <Link href={`/payments/${p.id}`} className="font-mono text-xs font-medium text-slate-900 hover:text-brand-700 hover:underline">
                    {p.receiptNumber}
                  </Link>
                  {reversed && (
                    <span className="ml-2">
                      <Badge tone={PAYMENT_STATUS.REVERSED.tone}>{PAYMENT_STATUS.REVERSED.label}</Badge>
                    </span>
                  )}
                </TD>
                {showStudent && (
                  <TD>
                    <Link href={`/students/${p.student.id}`} className="text-sm font-medium text-slate-900 hover:text-brand-700 hover:underline">
                      {p.student.name}
                    </Link>
                    <p className="font-mono text-xs text-slate-500">{p.student.admissionNumber}</p>
                  </TD>
                )}
                <TD className="text-sm whitespace-nowrap text-slate-600">{formatCalendarDate(p.paidOn, dateFormat)}</TD>
                <TD className="text-sm text-slate-600">
                  {PAYMENT_METHOD_LABELS[p.method]}
                  {p.transactionRef && <span className="block font-mono text-xs text-slate-500">{p.transactionRef}</span>}
                </TD>
                <TD className={`text-right text-sm font-medium tabular-nums ${reversed ? "text-slate-400 line-through" : "text-slate-900"}`}>
                  {formatMoney(p.amount, p.currency)}
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
    </div>
  );
}
