import { Archive, School } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { AddClassButton } from "@/features/classes/components/class-buttons";
import { cn } from "@/lib/cn";
import { loadClassYearOptions, loadClasses } from "@/server/data/classes";
import { can } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Classes" };

type SearchParams = Record<string, string | string[] | undefined>;

export default function ClassesPage({ searchParams }: PageProps<"/classes">) {
  return <GuardedPage page="/classes">{async (ctx) => <Classes ctx={ctx} searchParams={await searchParams} />}</GuardedPage>;
}

const first = (v: SearchParams[string]) => (Array.isArray(v) ? v[0] : v);

async function Classes({ ctx, searchParams }: { ctx: TenantContext; searchParams: SearchParams }) {
  const canManage = can(ctx, "classes.manage");
  const years = await loadClassYearOptions(ctx);
  const current = years.find((y) => y.isCurrent) ?? years[0] ?? null;

  // ?year=<id> or ?year=all. Unknown ids fall back to the current year (never trusted as-is).
  const yearParam = first(searchParams.year);
  const selectedYear = yearParam === "all" ? null : (years.find((y) => y.id === yearParam) ?? current);
  const archived = canManage && first(searchParams.show) === "archived";

  const classes = await loadClasses(ctx, { academicYearId: selectedYear?.id ?? null, archived });

  const href = (year: string | null, showArchived: boolean) => {
    const p = new URLSearchParams();
    p.set("year", year ?? "all");
    if (showArchived) p.set("show", "archived");
    return `/classes?${p.toString()}`;
  };
  const chip = (active: boolean) =>
    cn(
      "rounded-full border px-3 py-1 text-xs font-medium",
      active ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-200 text-slate-600 hover:bg-slate-50",
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title={canManage || can(ctx, "classes.view") ? "Classes" : "My classes"}
        description={
          canManage
            ? "Your school's classes for each academic year, and the teachers assigned to them."
            : can(ctx, "classes.view")
              ? "Your school's classes for each academic year."
              : "The classes you are assigned to."
        }
        actions={canManage && years.length > 0 ? <AddClassButton years={years} defaultYearId={selectedYear?.id ?? current?.id ?? null} /> : undefined}
      />

      {years.length === 0 ? (
        <EmptyState
          icon={School}
          title="Add an academic year first"
          description={
            canManage ? (
              <>
                Every class belongs to an academic year.{" "}
                <Link href="/academic-calendar" className="font-medium text-brand-700 underline">
                  Set up the academic calendar
                </Link>{" "}
                to start adding classes.
              </>
            ) : (
              "Your school hasn't set up its academic calendar yet."
            )
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="Filter by academic year" className="flex flex-wrap gap-1.5">
              {years.map((y) => (
                <Link key={y.id} href={href(y.id, archived)} aria-current={selectedYear?.id === y.id ? "page" : undefined} className={chip(selectedYear?.id === y.id)}>
                  {y.name}
                  {y.isCurrent && " (current)"}
                </Link>
              ))}
              <Link href={href(null, archived)} aria-current={selectedYear === null ? "page" : undefined} className={chip(selectedYear === null)}>
                All years
              </Link>
            </nav>
            {canManage && (
              <Link href={href(selectedYear?.id ?? null, !archived)} className={buttonClasses({ variant: "ghost", size: "sm" })}>
                <Archive aria-hidden className="size-4" /> {archived ? "Show active classes" : "Show archived classes"}
              </Link>
            )}
          </div>

          {classes.length === 0 ? (
            <EmptyState
              icon={School}
              title={archived ? "No archived classes" : canManage || can(ctx, "classes.view") ? "No classes yet" : "You aren't assigned to any classes"}
              description={
                archived
                  ? "Archived classes will appear here."
                  : canManage
                    ? "Add your first class for this year, e.g. Basic 4 Gold."
                    : can(ctx, "classes.view")
                      ? "Classes will appear here once the school adds them."
                      : "Ask a school administrator to assign you to your classes."
              }
            />
          ) : (
            <Card>
              <div className="overflow-x-auto">
                <Table>
                  <THead>
                    <TR>
                      <TH>Class</TH>
                      <TH>Level</TH>
                      <TH>Year</TH>
                      <TH>Class teacher</TH>
                      <TH className="text-right">Teachers</TH>
                      <TH className="text-right">Capacity</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {classes.map((c) => (
                      <TR key={c.id}>
                        <TD>
                          <Link href={`/classes/${c.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                            {c.name}
                          </Link>
                          {c.isMine && canManage && (
                            <span className="ml-2">
                              <Badge tone="brand">Yours</Badge>
                            </span>
                          )}
                          {c.archived && (
                            <span className="ml-2">
                              <Badge tone="warning">Archived</Badge>
                            </span>
                          )}
                        </TD>
                        <TD className="text-sm text-slate-600">{[c.level, c.section].filter(Boolean).join(" · ") || "—"}</TD>
                        <TD className="text-sm text-slate-600">{c.academicYear.name}</TD>
                        <TD className="text-sm text-slate-600">{c.classTeacherName ?? <span className="text-slate-400">Not set</span>}</TD>
                        <TD className="text-right text-sm tabular-nums text-slate-600">{c.teacherCount}</TD>
                        <TD className="text-right text-sm tabular-nums text-slate-600">{c.capacity ?? "—"}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
