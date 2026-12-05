import Link from "next/link";
import { PAYMENT_METHOD_LABELS } from "@/features/payments/labels";
import { formatCalendarDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { PaymentDetail } from "@/server/services/payments";

/** The printable receipt itself, shared by the staff and parent pages. */
export function ReceiptDocument({ p, dateFormat, invoiceHref }: { p: PaymentDetail; dateFormat: string; invoiceHref: (invoiceId: string) => string }) {
  const money = (n: number) => formatMoney(n, p.currency);
  const reversed = p.status === "REVERSED";
  return (
      <article className="relative mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-10 print:max-w-none print:border-0 print:p-0 print:shadow-none">
        {reversed && (
          <p aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center text-7xl font-black tracking-widest text-red-500/15 select-none">
            REVERSED
          </p>
        )}
        <header className="flex flex-wrap justify-between gap-6 border-b border-slate-200 pb-6">
          <div>
            <p className="text-lg font-bold text-slate-900">{p.school.name}</p>
            {p.school.address && <p className="text-sm whitespace-pre-line text-slate-600">{p.school.address}</p>}
            <p className="text-sm text-slate-600">{[p.school.phone, p.school.email].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="text-right">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">RECEIPT</h1>
            <p className="font-mono text-sm text-slate-700">{p.receiptNumber}</p>
            <p className="text-sm text-slate-600">{formatCalendarDate(p.paidOn, dateFormat)}</p>
          </div>
        </header>

        <section className="grid gap-6 border-b border-slate-200 py-6 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Received for</p>
            <p className="font-medium text-slate-900">{p.student.name}</p>
            <p className="text-sm text-slate-600">
              {p.student.admissionNumber}
              {p.className ? ` · ${p.className}` : ""}
            </p>
            {p.payerName && <p className="mt-1 text-sm text-slate-600">Paid by {p.payerName}</p>}
          </div>
          <div className="sm:text-right">
            <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Amount received</p>
            <p className="text-3xl font-bold tabular-nums text-slate-900">{money(p.amount)}</p>
            <p className="text-sm text-slate-600">
              {PAYMENT_METHOD_LABELS[p.method]}
              {p.transactionRef ? ` · ${p.transactionRef}` : ""}
            </p>
          </div>
        </section>

        <section className="py-6">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500 uppercase">
                <th className="py-2 font-semibold">Paid towards</th>
                <th className="py-2 text-right font-semibold">Amount</th>
                <th className="py-2 text-right font-semibold">Still owed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {p.allocations.map((a) => (
                <tr key={a.invoiceId}>
                  <td className="py-2">
                    <Link href={invoiceHref(a.invoiceId)} className="font-mono text-xs text-slate-900 hover:underline print:no-underline">
                      {a.invoiceNumber}
                    </Link>{" "}
                    <span className="text-slate-700">{a.title}</span>
                  </td>
                  <td className="py-2 text-right tabular-nums text-slate-900">{money(a.amount)}</td>
                  <td className="py-2 text-right tabular-nums text-slate-600">{money(a.balanceNow)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 text-right text-sm text-slate-700">
            Total still owed by this student today: <span className="font-semibold tabular-nums text-slate-900">{money(p.studentBalance)}</span>
          </p>
          {p.note && <p className="mt-4 text-sm text-slate-600">Note: {p.note}</p>}
        </section>

        <footer className="border-t border-slate-200 pt-4 text-xs text-slate-500">
          Received by {p.recordedBy}. Thank you. Please keep this receipt.
        </footer>
      </article>
  );
}
