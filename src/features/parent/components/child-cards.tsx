import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatMoney } from "@/lib/money";
import type { MyChild } from "@/server/services/parent-portal";

/** One card per child: class, class teacher and what is owed. */
export function ChildCards({ items, currency }: { items: MyChild[]; currency: string }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {items.map((c) => (
        <li key={c.id}>
          <Card className="h-full p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-slate-900">{c.name}</p>
                <p className="font-mono text-xs text-slate-500">{c.admissionNumber}</p>
              </div>
              {c.status === "WITHDRAWN" && <Badge tone="warning">Left the school</Badge>}
            </div>
            <dl className="mt-4 space-y-1 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Class</dt>
                <dd className="text-slate-900">{c.className ? `${c.className} (${c.yearName})` : "Not in a class yet"}</dd>
              </div>
              {c.classTeacher && (
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Class teacher</dt>
                  <dd className="text-slate-900">{c.classTeacher}</dd>
                </div>
              )}
              {c.balance !== null && (
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Fees owed</dt>
                  <dd className={c.balance > 0 ? "font-semibold text-slate-900" : "text-emerald-700"}>
                    {c.balance > 0 ? formatMoney(c.balance, currency) : "Fully paid"}
                    {c.overdue ? <span className="block text-right text-xs font-normal text-red-700">{formatMoney(c.overdue, currency)} overdue</span> : null}
                  </dd>
                </div>
              )}
            </dl>
            {c.balance !== null && (
              <Link href={`/my-fees#child-${c.id}`} className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline">
                See invoices and receipts
              </Link>
            )}
          </Card>
        </li>
      ))}
    </ul>
  );
}
