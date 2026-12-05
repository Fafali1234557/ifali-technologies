"use client";

import { CalendarDays, CalendarPlus, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { FormDialog } from "@/components/ui/form-dialog";
import { useToast } from "@/components/ui/toast";
import { formatCalendarDate } from "@/lib/dates";
import {
  deleteTermAction,
  deleteYearAction,
  setCurrentTermAction,
  setCurrentYearAction,
} from "@/server/actions/academic-actions";
import type { TermView, YearView } from "@/server/services/academic-calendar";
import { TermForm, YearForm } from "./academic-forms";

type Editing =
  | { kind: "add-year" }
  | { kind: "edit-year"; year: YearView }
  | { kind: "add-term"; year: YearView }
  | { kind: "edit-term"; year: YearView; term: TermView }
  | null;

export function AcademicCalendarView({
  years,
  canManage,
  dateFormat,
}: {
  years: YearView[];
  canManage: boolean;
  dateFormat: string;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState<Editing>(null);
  const close = () => setEditing(null);
  const fmt = (iso: string) => formatCalendarDate(iso, dateFormat);

  async function run(action: () => Promise<{ ok: boolean; error?: string }>, success: string) {
    const result = await action();
    if (result.ok) toast.success(success);
    else toast.error(result.error ?? "Something went wrong.");
  }

  return (
    <div className="space-y-6">
      {canManage && (
        <div className="flex justify-end">
          <Button onClick={() => setEditing({ kind: "add-year" })}>
            <CalendarPlus aria-hidden className="size-4" /> Add academic year
          </Button>
        </div>
      )}

      {years.length === 0 ? (
        <Card>
          <EmptyState
            icon={CalendarDays}
            title="No academic years yet"
            description={
              canManage
                ? "Add your first academic year, then its terms. You can have as many terms as your school uses."
                : "Your school administrator hasn't set up the academic calendar yet."
            }
          />
        </Card>
      ) : (
        years.map((year) => (
          <Card key={year.id}>
            <CardHeader
              title={
                <span className="flex flex-wrap items-center gap-2">
                  {year.name}
                  {year.isCurrent && <Badge tone="success">Current year</Badge>}
                </span>
              }
              description={`${fmt(year.startDate)} – ${fmt(year.endDate)} · ${year.terms.length} ${year.terms.length === 1 ? "term" : "terms"}`}
              actions={
                canManage && (
                  <>
                    {!year.isCurrent && (
                      <Button size="sm" variant="secondary" onClick={() => run(() => setCurrentYearAction(year.id), `${year.name} is now the current year.`)}>
                        <Star aria-hidden className="size-4" /> Make current
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setEditing({ kind: "edit-year", year })} aria-label={`Edit ${year.name}`}>
                      <Pencil aria-hidden className="size-4" /> Edit
                    </Button>
                    <ConfirmDialog
                      trigger={(open) => (
                        <Button size="sm" variant="ghost" onClick={open} aria-label={`Delete ${year.name}`}>
                          <Trash2 aria-hidden className="size-4" />
                        </Button>
                      )}
                      title={`Delete ${year.name}?`}
                      description="Only a year with no terms can be deleted. This cannot be undone."
                      confirmLabel="Delete year"
                      onConfirm={() => run(() => deleteYearAction(year.id), "Academic year deleted.")}
                    />
                  </>
                )
              }
            />
            <CardBody className="p-0">
              {year.terms.length === 0 ? (
                <p className="px-5 py-4 text-sm text-slate-600">No terms in this year yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {year.terms.map((term) => (
                    <li key={term.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700">
                          {term.sequence}
                        </span>
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900">
                            {term.name}
                            {term.isCurrent && <Badge tone="success">Current term</Badge>}
                          </p>
                          <p className="text-xs text-slate-600">
                            {fmt(term.startDate)} – {fmt(term.endDate)}
                          </p>
                        </div>
                      </div>
                      {canManage && (
                        <div className="flex items-center gap-1">
                          {!term.isCurrent && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                run(
                                  () => setCurrentTermAction(term.id),
                                  year.isCurrent ? `${term.name} is now the current term.` : `${term.name} and ${year.name} are now current.`,
                                )
                              }
                            >
                              <Star aria-hidden className="size-4" /> Make current
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" onClick={() => setEditing({ kind: "edit-term", year, term })} aria-label={`Edit ${term.name}`}>
                            <Pencil aria-hidden className="size-4" />
                          </Button>
                          <ConfirmDialog
                            trigger={(open) => (
                              <Button size="sm" variant="ghost" onClick={open} aria-label={`Delete ${term.name}`}>
                                <Trash2 aria-hidden className="size-4" />
                              </Button>
                            )}
                            title={`Delete ${term.name}?`}
                            description="This cannot be undone."
                            confirmLabel="Delete term"
                            onConfirm={() => run(() => deleteTermAction(term.id), "Term deleted.")}
                          />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {canManage && (
                <div className="border-t border-slate-100 px-5 py-3">
                  <Button size="sm" variant="secondary" onClick={() => setEditing({ kind: "add-term", year })}>
                    <Plus aria-hidden className="size-4" /> Add term
                  </Button>
                </div>
              )}
            </CardBody>
          </Card>
        ))
      )}

      {canManage && (
        <>
          <FormDialog open={editing?.kind === "add-year"} onClose={close} title="Add academic year">
            <YearForm onDone={close} />
          </FormDialog>
          <FormDialog open={editing?.kind === "edit-year"} onClose={close} title="Edit academic year">
            {editing?.kind === "edit-year" && (
              <YearForm
                yearId={editing.year.id}
                initial={{ name: editing.year.name, startDate: editing.year.startDate, endDate: editing.year.endDate }}
                onDone={close}
              />
            )}
          </FormDialog>
          <FormDialog
            open={editing?.kind === "add-term"}
            onClose={close}
            title="Add term"
            description={editing?.kind === "add-term" ? `In ${editing.year.name} (${fmt(editing.year.startDate)} – ${fmt(editing.year.endDate)})` : undefined}
          >
            {editing?.kind === "add-term" && (
              <TermForm
                yearId={editing.year.id}
                yearRange={editing.year}
                initial={{ name: `Term ${editing.year.terms.length + 1}`, sequence: editing.year.terms.length + 1, startDate: "", endDate: "" }}
                onDone={close}
              />
            )}
          </FormDialog>
          <FormDialog open={editing?.kind === "edit-term"} onClose={close} title="Edit term">
            {editing?.kind === "edit-term" && (
              <TermForm
                yearId={editing.year.id}
                termId={editing.term.id}
                yearRange={editing.year}
                initial={{
                  name: editing.term.name,
                  sequence: editing.term.sequence,
                  startDate: editing.term.startDate,
                  endDate: editing.term.endDate,
                }}
                onDone={close}
              />
            )}
          </FormDialog>
        </>
      )}
    </div>
  );
}
