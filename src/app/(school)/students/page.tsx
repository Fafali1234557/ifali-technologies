import { GraduationCap, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GuardedPage } from "@/components/layout/guarded-page";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { SearchInput } from "@/components/ui/search-input";
import { ClassFilter } from "@/features/students/components/class-filter";
import { StudentTable } from "@/features/students/components/student-table";
import type { AdmissionStatus } from "@/generated/prisma/enums";
import { cn } from "@/lib/cn";
import { parsePageParams, parseSearchQuery } from "@/lib/pagination";
import { loadClasses } from "@/server/data/classes";
import { loadDateFormat, loadStudents } from "@/server/data/students";
import { can } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Students" };

type SearchParams = Record<string, string | string[] | undefined>;

export default function StudentsPage({ searchParams }: PageProps<"/students">) {
  return <GuardedPage page="/students">{async (ctx) => <Students ctx={ctx} searchParams={await searchParams} />}</GuardedPage>;
}

const VIEWS: Record<string, { label: string; statuses: AdmissionStatus[] }> = {
  current: { label: "Current students", statuses: ["ADMITTED"] },
  withdrawn: { label: "Withdrawn", statuses: ["WITHDRAWN"] },
  all: { label: "Everyone", statuses: ["ADMITTED", "WITHDRAWN", "PENDING", "REJECTED"] },
};

const first = (v: SearchParams[string]) => (Array.isArray(v) ? v[0] : v);

async function Students({ ctx, searchParams }: { ctx: TenantContext; searchParams: SearchParams }) {
  const seesAll = can(ctx, "students.view") || can(ctx, "students.manage");
  const { page, pageSize } = parsePageParams(searchParams);
  const q = parseSearchQuery(searchParams.q) ?? "";
  const rawView = first(searchParams.view) ?? "";
  const view = seesAll && Object.hasOwn(VIEWS, rawView) ? rawView : "current";

  // Only classes this person may see are offered, and an unknown ?class= is ignored.
  const classes = await loadClasses(ctx, { academicYearId: null, archived: false });
  const classParam = first(searchParams.class);
  const classId = classes.some((c) => c.id === classParam) ? classParam! : null;

  const [{ students, total }, dateFormat] = await Promise.all([
    loadStudents(ctx, { page, pageSize, q, statuses: VIEWS[view]!.statuses, classId }),
    loadDateFormat(ctx),
  ]);

  const viewHref = (v: string) => {
    const p = new URLSearchParams();
    if (v !== "current") p.set("view", v);
    if (q) p.set("q", q);
    if (classId) p.set("class", classId);
    const s = p.toString();
    return s ? `/students?${s}` : "/students";
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={seesAll ? "Students" : "My students"}
        description={seesAll ? `${total} ${total === 1 ? "student" : "students"}` : "Students in the classes you are assigned to."}
        actions={
          can(ctx, "students.manage") ? (
            <Link href="/admissions/new" className={buttonClasses()}>
              <Plus aria-hidden className="size-4" /> New admission
            </Link>
          ) : undefined
        }
      />
      <Card>
        <CardBody className="flex flex-wrap items-center gap-3">
          {seesAll && (
            <nav aria-label="Which students" className="flex flex-wrap gap-1.5">
              {Object.entries(VIEWS).map(([v, { label }]) => (
                <Link
                  key={v}
                  href={viewHref(v)}
                  aria-current={view === v ? "page" : undefined}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium",
                    view === v ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-200 text-slate-600 hover:bg-slate-50",
                  )}
                >
                  {label}
                </Link>
              ))}
            </nav>
          )}
          <div className="flex w-full flex-wrap items-center gap-3 sm:ml-auto sm:w-auto">
            {classes.length > 0 && (
              <ClassFilter classes={classes.map((c) => ({ id: c.id, label: `${c.name} (${c.academicYear.name})` }))} value={classId} />
            )}
            <div className="w-full sm:w-64">
              <SearchInput placeholder="Name or admission number" label="Search students" />
            </div>
          </div>
        </CardBody>
        {students.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={GraduationCap}
              title={q || classId ? "No matching students" : seesAll ? "No students yet" : "No students in your classes yet"}
              description={
                q || classId
                  ? "Try a different search or class."
                  : can(ctx, "students.manage")
                    ? "Register students from Admissions."
                    : seesAll
                      ? undefined
                      : "Students appear here once the school places them in your classes."
              }
            />
          </div>
        ) : (
          <>
            <StudentTable students={students} dateFormat={dateFormat} />
            <div className="border-t border-slate-100 px-5 py-3">
              <Pagination pathname="/students" searchParams={searchParams} page={page} pageSize={pageSize} total={total} />
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
