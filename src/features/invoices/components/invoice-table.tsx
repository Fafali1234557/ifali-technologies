import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { INVOICE_STATUS } from "@/features/invoices/labels";
import { formatCalendarDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { InvoiceListItem } from "@/server/services/invoices";

/** A table of invoices. `showStudent` is off on a student's own page. */
export function InvoiceTable({ invoices, dateFormat, showStudent = true }: { invoices: InvoiceListItem[]; dateFormat: string; showStudent?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <THead>
          <TR>
            <TH>Invoice</TH>
            {showStudent && <TH>Student</TH>}
            <TH>Due</TH>
            <TH>Status</TH>
            <TH className="text-right">Total</TH>
            <TH className="text-right">Balance</TH>
          </TR>
        </THead>
        <TBody>
          {invoices.map((i) => (
            <TR key={i.id}>
              <TD>
                <Link href={`/invoices/${i.id}`} className="font-mono text-xs font-medium text-slate-900 hover:text-brand-700 hover:underline">
                  {i.invoiceNumber}
                </Link>
                <p className="text-xs text-slate-500">{i.title}</p>
              </TD>
              {showStudent && (
                <TD>
                  <Link href={`/students/${i.student.id}`} className="text-sm font-medium text-slate-900 hover:text-brand-700 hover:underline">
                    {i.student.name}
                  </Link>
                  <p className="font-mono text-xs text-slate-500">{i.student.admissionNumber}</p>
                </TD>
              )}
              <TD className="text-sm whitespace-nowrap text-slate-600">{formatCalendarDate(i.dueDate, dateFormat)}</TD>
              <TD>
                <span className="flex flex-wrap gap-1">
                  <Badge tone={INVOICE_STATUS[i.status].tone}>{INVOICE_STATUS[i.status].label}</Badge>
                  {i.overdue && <Badge tone="danger">Overdue</Badge>}
                </span>
              </TD>
              <TD className={`text-right text-sm tabular-nums ${i.status === "VOID" ? "text-slate-400 line-through" : "text-slate-900"}`}>
                {formatMoney(i.total, i.currency)}
              </TD>
              <TD className="text-right text-sm font-medium tabular-nums text-slate-900">{i.status === "VOID" ? "—" : formatMoney(i.balance, i.currency)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}
