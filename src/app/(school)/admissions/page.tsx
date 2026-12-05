import { ClipboardList, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GuardedPage } from "@/components/layout/guarded-page";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { SearchInput } from "@/components/ui/search-input";
import { StudentTable } from "@/features/students/components/student-table";
import { cn } from "@/lib/cn";
import { parsePageParams, parseSearchQuery } from "@/lib/pagination";
import { loadDateFormat, loadStudents } from "@/server/data/students";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Admissions" };

type SearchParams = Record<string, string | string[] | undefined>;

export default function AdmissionsPage({ searchParams }: PageProps<"/admissions">) {
  return <GuardedPage page="/admissions">{async (ctx) => <Admissions ctx={ctx} searchParams={await searchParams} />}</GuardedPage>;
}

const VIEWS = {
  pending: { label: "Pending applications", statuses: ["PENDING" as const] },
  declined: { label: "Not admitted", statuses: ["REJECTED" as const] },
};

async function Admissions({ ctx, searchParams }: { ctx: TenantContext; searchParams: SearchParams }) {
  const { page, pageSize } = parsePageParams(searchParams);
  const q = parseSearchQuery(searchParams.q) ?? "";
  const rawView = Array.isArray(searchParams.view) ? searchParams.view[0] : searchParams.view;
  const view = rawView === "declined" ? "declined" : "pending";
  const [{ students, total }, dateFormat] = await Promise.all([
    loadStudents(ctx, { page, pageSize, q, statuses: [...VIEWS[view].statuses], classId: null }),
    loadDateFormat(ctx),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admissions"
        description="Register new students and decide on applications. Admitted students appear under Students."
        actions={
          <Link href="/admissions/new" className={buttonClasses()}>
            <Plus aria-hidden className="size-4" /> New admission
          </Link>
        }
      />
      <Card>
        <CardBody className="flex flex-wrap items-center gap-3">
          <nav aria-label="Applications" className="flex flex-wrap gap-1.5">
            {(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((v) => (
              <Link
                key={v}
                href={v === "pending" ? "/admissions" : `/admissions?view=${v}`}
                aria-current={view === v ? "page" : undefined}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium",
                  view === v ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-200 text-slate-600 hover:bg-slate-50",
                )}
              >
                {VIEWS[v].label}
              </Link>
            ))}
          </nav>
          <div className="w-full sm:ml-auto sm:w-72">
            <SearchInput placeholder="Name or admission number" label="Search applications" />
          </div>
        </CardBody>
        {students.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={ClipboardList}
              title={q ? "No matching applications" : view === "pending" ? "No pending applications" : "Nobody here"}
              description={view === "pending" && !q ? "Use “New admission” to register a student." : undefined}
            />
          </div>
        ) : (
          <>
            <StudentTable students={students} dateFormat={dateFormat} showClass={false} />
            <div className="border-t border-slate-100 px-5 py-3">
              <Pagination pathname="/admissions" searchParams={searchParams} page={page} pageSize={pageSize} total={total} />
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
