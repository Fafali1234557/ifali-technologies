import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { CardBody } from "@/components/ui/card";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { PAYMENT_METHOD_LABELS } from "@/features/payments/labels";
import { formatMoney } from "@/lib/money";
import type { SubscriptionPaymentRow } from "@/server/services/subscription-payments";
import { platformDate } from "../labels";
import { ReverseSubscriptionPaymentButton } from "./subscription-payment-dialogs";

const day = (iso: string) => platformDate.format(new Date(iso));
/** paidOn is a calendar day ("2026-12-06"): show it without moving it through a time zone. */
const calendarDay = (ymd: string) => platformDate.format(new Date(`${ymd}T12:00:00Z`));

/**
 * IFALI's record of subscription payments. On a school's page (`reversibleId` = its latest
 * payment, which may be reversed) or across all schools (`showSchool`).
 */
export function SubscriptionPaymentsTable({
  payments,
  showSchool = false,
  reversibleId = null,
}: {
  payments: SubscriptionPaymentRow[];
  showSchool?: boolean;
  reversibleId?: string | null;
}) {
  if (payments.length === 0) {
    return (
      <CardBody>
        <p className="text-sm text-slate-600">No payments recorded yet.</p>
      </CardBody>
    );
  }
  return (
    <div className="overflow-x-auto">
      <Table>
        <THead>
          <TR>
            <TH>Receipt</TH>
            {showSchool && <TH>School</TH>}
            <TH>Received</TH>
            <TH>Paid for</TH>
            <TH className="text-right">Amount</TH>
            <TH>Method</TH>
            <TH>End date</TH>
            {!showSchool && (
              <TH className="text-right">
                <span className="sr-only">Actions</span>
              </TH>
            )}
          </TR>
        </THead>
        <TBody>
          {payments.map((p) => (
            <TR key={p.id}>
              <TD className="align-top">
                <span className="font-medium text-slate-900">{p.receiptNumber}</span>
                {p.reversed && (
                  <span className="ml-2">
                    <Badge tone="neutral">Reversed</Badge>
                  </span>
                )}
                <p className="text-xs text-slate-500">by {p.recordedBy}</p>
              </TD>
              {showSchool && (
                <TD className="align-top">
                  <Link href={`/platform/schools/${p.schoolId}`} className="font-medium text-slate-900 hover:underline">
                    {p.schoolName}
                  </Link>
                </TD>
              )}
              <TD className="align-top whitespace-nowrap">{calendarDay(p.paidOn)}</TD>
              <TD className="align-top">
                {p.planName} × {p.periods}
                {p.note && <p className="text-xs text-slate-500">{p.note}</p>}
              </TD>
              <TD className={`align-top text-right whitespace-nowrap ${p.reversed ? "text-slate-400 line-through" : "font-medium text-slate-900"}`}>
                {formatMoney(p.amount, p.currency)}
              </TD>
              <TD className="align-top">
                {PAYMENT_METHOD_LABELS[p.method]}
                {p.reference && <p className="font-mono text-xs text-slate-500">{p.reference}</p>}
              </TD>
              <TD className="align-top whitespace-nowrap">
                {day(p.previousPeriodEnd)} → {day(p.newPeriodEnd)}
                {p.reversed && (
                  <p className="text-xs whitespace-normal text-slate-500">
                    Reversed {day(p.reversed.at)} by {p.reversed.by}: {p.reversed.reason}
                  </p>
                )}
              </TD>
              {!showSchool && (
                <TD className="align-top text-right">
                  {p.id === reversibleId && (
                    <ReverseSubscriptionPaymentButton paymentId={p.id} receiptNumber={p.receiptNumber} backTo={p.previousPeriodEnd} />
                  )}
                </TD>
              )}
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}
