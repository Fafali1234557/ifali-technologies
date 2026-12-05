import { History } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GuardedPage } from "@/components/layout/guarded-page";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { auditActionLabel, auditEntityHref } from "@/features/audit/labels";
import { formatInstant } from "@/lib/dates";
import { parsePageParams } from "@/lib/pagination";
import { loadAuditLog, loadAuditPeople, loadSchoolClock } from "@/server/data/audit-log";
import { AUDIT_CATEGORIES, AUDIT_CATEGORY_KEYS, type AuditCategory } from "@/server/services/audit-log";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Audit log" };

type SearchParams = Record<string, string | string[] | undefined>;
const first = (v: SearchParams[string]) => (Array.isArray(v) ? v[0] : v);

export default function AuditLogPage({ searchParams }: PageProps<"/audit-log">) {
  return <GuardedPage page="/audit-log">{async (ctx) => <AuditLog ctx={ctx} searchParams={await searchParams} />}</GuardedPage>;
}

async function AuditLog({ ctx, searchParams }: { ctx: TenantContext; searchParams: SearchParams }) {
  const { page, pageSize } = parsePageParams(searchParams);
  const rawCategory = first(searchParams.category) ?? "";
  const category = (AUDIT_CATEGORY_KEYS as string[]).includes(rawCategory) ? (rawCategory as AuditCategory) : null;
  const person = first(searchParams.person) ?? "";
  const [{ rows, total }, people, clock] = await Promise.all([
    loadAuditLog(ctx, { page, pageSize, category, actorUserId: person || null }),
    loadAuditPeople(ctx),
    loadSchoolClock(ctx),
  ]);
  const filtered = category !== null || person !== "";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit log"
        description="A permanent record of important actions in your school: who did what, and when. It cannot be edited or deleted."
      />
      <Card>
        <CardBody>
          <form method="get" className="flex flex-wrap items-end gap-3">
            <label className="w-full space-y-1 sm:w-56">
              <span className="text-xs font-medium text-slate-600">What</span>
              <Select name="category" defaultValue={category ?? ""}>
                <option value="">Everything</option>
                {AUDIT_CATEGORY_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {AUDIT_CATEGORIES[k].label}
                  </option>
                ))}
              </Select>
            </label>
            <label className="w-full space-y-1 sm:w-64">
              <span className="text-xs font-medium text-slate-600">Who</span>
              <Select name="person" defaultValue={person}>
                <option value="">Everyone</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.email})
                  </option>
                ))}
              </Select>
            </label>
            <button type="submit" className={buttonClasses({ variant: "secondary" })}>
              Show
            </button>
            {filtered && (
              <Link href="/audit-log" className="text-sm font-medium text-brand-700 hover:underline">
                Clear filters
              </Link>
            )}
          </form>
        </CardBody>
        {rows.length === 0 ? (
          <div className="p-5">
            <EmptyState icon={History} title={filtered ? "Nothing matches these filters" : "Nothing recorded yet"} />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <THead>
                  <TR>
                    <TH>When</TH>
                    <TH>Who</TH>
                    <TH>What happened</TH>
                    <TH>Details</TH>
                  </TR>
                </THead>
                <TBody>
                  {rows.map((r) => {
                    const href = auditEntityHref(r.entityType, r.entityId);
                    return (
                      <TR key={r.id}>
                        <TD className="align-top text-sm whitespace-nowrap text-slate-700 tabular-nums">{formatInstant(r.at, clock.timeZone, clock.dateFormat)}</TD>
                        <TD className="align-top text-sm">
                          {r.actor ? (
                            <>
                              <span className="font-medium text-slate-900">{r.actor.name}</span>
                              <span className="block text-xs text-slate-500">{r.actor.email}</span>
                            </>
                          ) : (
                            <span className="text-slate-500">System</span>
                          )}
                        </TD>
                        <TD className="align-top text-sm text-slate-900">
                          {href ? (
                            <Link href={href} className="hover:text-brand-700 hover:underline">
                              {auditActionLabel(r.action)}
                            </Link>
                          ) : (
                            auditActionLabel(r.action)
                          )}
                        </TD>
                        <TD className="align-top text-xs text-slate-600">
                          {r.details.length > 0 && (
                            <dl className="space-y-0.5">
                              {r.details.map(([k, v]) => (
                                <div key={k}>
                                  <dt className="inline text-slate-500">{k}: </dt>
                                  <dd className="inline break-all">{v}</dd>
                                </div>
                              ))}
                            </dl>
                          )}
                          {r.ipAddress && <p className="mt-0.5 text-slate-400">IP {r.ipAddress}</p>}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </div>
            <div className="border-t border-slate-100 px-5 py-3">
              <Pagination pathname="/audit-log" searchParams={searchParams} page={page} pageSize={pageSize} total={total} />
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
