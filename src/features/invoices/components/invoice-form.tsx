"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Search, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { MAX_INVOICE_ITEMS, createInvoiceSchema, type CreateInvoiceInput } from "@/features/invoices/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { formatMoney, parseMoney, percentOf } from "@/lib/money";
import { createInvoiceAction, searchInvoiceStudentsAction } from "@/server/actions/invoices-actions";

type StudentOption = { id: string; name: string; admissionNumber: string; className: string | null };
type StructureOption = { id: string; name: string; yearName: string; total: number; items: { description: string; amount: number }[] };
type Output = z.output<typeof createInvoiceSchema>;

const FIELDS = ["studentId", "feeStructureId", "title", "lines", "discount", "issueDate", "dueDate"] as const;

/** Issue one invoice to one student: from a fee structure, extra charges, or both, with an optional discount. */
export function InvoiceForm({
  structures,
  categories,
  currency,
  today,
  initialStudent,
}: {
  structures: StructureOption[];
  categories: { id: string; name: string }[];
  currency: string;
  today: string;
  initialStudent: StudentOption | null;
}) {
  const toast = useToast();
  const router = useRouter();
  const [student, setStudent] = useState<StudentOption | null>(initialStudent);
  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<CreateInvoiceInput, unknown, Output>({
    resolver: zodResolver(createInvoiceSchema),
    defaultValues: {
      studentId: initialStudent?.id ?? "",
      feeStructureId: "",
      title: "",
      lines: [],
      discount: { type: "none" },
      issueDate: today,
      dueDate: today,
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "lines" });
  const structureId = useWatch({ control, name: "feeStructureId" });
  const lines = useWatch({ control, name: "lines" });
  const discount = useWatch({ control, name: "discount" });
  const structure = structures.find((s) => s.id === structureId) ?? null;

  const charges = (structure?.total ?? 0) + (lines ?? []).reduce((sum, l) => sum + (parseMoney(String(l?.amount ?? "")) ?? 0), 0);
  const discountAmount =
    discount?.type === "amount"
      ? (parseMoney(String(discount.amount ?? "")) ?? 0)
      : discount?.type === "percent"
        ? percentOf(charges, Number(discount.percent) || 0)
        : 0;

  function chooseStructure(id: string) {
    const s = structures.find((x) => x.id === id);
    // Suggest the structure's name as the title, unless one was typed.
    if (s && !getValues("title")) setValue("title", s.name);
  }

  function chooseStudent(s: StudentOption | null) {
    setStudent(s);
    setValue("studentId", s?.id ?? "", { shouldValidate: s !== null });
  }

  async function onSubmit(v: Output) {
    const r = await createInvoiceAction(v);
    if (!r.ok) return void toast.error(applyServerErrors(r, setError, FIELDS));
    toast.success(`Invoice ${r.data.invoiceNumber} issued.`);
    router.push(`/invoices/${r.data.id}`);
  }

  const discountErrors = errors.discount as
    | { message?: string; amount?: { message?: string }; percent?: { message?: string }; reason?: { message?: string } }
    | undefined;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-6">
      <Card>
        <CardHeader title="Student" />
        <CardBody>
          <input type="hidden" {...register("studentId")} />
          <StudentPicker value={student} onChange={chooseStudent} error={errors.studentId?.message} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Charges" description={`Amounts in ${currency}.`} />
        <CardBody className="space-y-5">
          <FormField id="inv-structure" label="Fee structure" hint="Its fees are copied onto the invoice. Optional if you add charges below." error={errors.feeStructureId?.message}>
            <Select id="inv-structure" {...register("feeStructureId", { onChange: (e) => chooseStructure(e.target.value) })}>
              <option value="">None — only the charges below</option>
              {structures.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.yearName}) · {formatMoney(s.total, currency)}
                </option>
              ))}
            </Select>
          </FormField>
          {structure && (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100 text-sm">
              {structure.items.map((i, n) => (
                <li key={n} className="flex justify-between gap-3 px-3 py-2">
                  <span className="text-slate-700">{i.description}</span>
                  <span className="tabular-nums text-slate-900">{formatMoney(i.amount, currency)}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="space-y-3">
            <p className="text-sm font-medium text-slate-800">Other charges</p>
            {fields.length === 0 && <p className="text-sm text-slate-500">None. Add one for things like a lost textbook or an excursion.</p>}
            {fields.map((field, index) => {
              const e = errors.lines?.[index];
              return (
                <div key={field.id} className="grid items-start gap-3 rounded-lg border border-slate-100 p-3 sm:grid-cols-[10rem_1fr_9rem_auto] sm:border-0 sm:p-0">
                  <div>
                    <label htmlFor={`line-${index}-cat`} className="sr-only">
                      Category
                    </label>
                    <Select id={`line-${index}-cat`} {...register(`lines.${index}.feeCategoryId`)}>
                      <option value="">No category</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label htmlFor={`line-${index}-desc`} className="sr-only">
                      Description
                    </label>
                    <Input id={`line-${index}-desc`} placeholder="Description" aria-invalid={Boolean(e?.description)} {...register(`lines.${index}.description`)} />
                    {e?.description && <p className="mt-1 text-xs text-red-700">{e.description.message}</p>}
                  </div>
                  <div>
                    <label htmlFor={`line-${index}-amount`} className="sr-only">
                      Amount
                    </label>
                    <Input id={`line-${index}-amount`} inputMode="decimal" placeholder="0.00" className="text-right tabular-nums" aria-invalid={Boolean(e?.amount)} {...register(`lines.${index}.amount`)} />
                    {e?.amount && <p className="mt-1 text-xs text-red-700">{e.amount.message}</p>}
                  </div>
                  <Button type="button" variant="ghost" size="sm" onClick={() => remove(index)} aria-label={`Remove charge ${index + 1}`}>
                    <Trash2 aria-hidden className="size-4" />
                  </Button>
                </div>
              );
            })}
            {typeof errors.lines?.message === "string" && <p className="text-sm text-red-700">{errors.lines.message}</p>}
            {typeof errors.lines?.root?.message === "string" && <p className="text-sm text-red-700">{errors.lines.root.message}</p>}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => append({ feeCategoryId: "", description: "", amount: "" })}
              disabled={fields.length >= MAX_INVOICE_ITEMS}
            >
              <Plus aria-hidden className="size-4" /> Add a charge
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Discount" description="Only give discounts the school has approved. The reason is printed on the invoice." />
        <CardBody className="space-y-5">
          <fieldset>
            <legend className="sr-only">Discount type</legend>
            <div className="flex flex-wrap gap-4 text-sm">
              {(
                [
                  ["none", "No discount"],
                  ["amount", "Fixed amount"],
                  ["percent", "Percentage"],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="flex items-center gap-2">
                  <input type="radio" value={value} {...register("discount.type")} className="size-4 accent-brand-600" />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          {discount?.type && discount.type !== "none" && (
            <div className="grid gap-5 sm:grid-cols-[10rem_1fr]">
              {discount.type === "amount" ? (
                <FormField id="disc-amount" label={`Amount (${currency})`} required error={discountErrors?.amount?.message}>
                  <Input id="disc-amount" inputMode="decimal" className="text-right tabular-nums" {...register("discount.amount")} />
                </FormField>
              ) : (
                <FormField id="disc-percent" label="Percent" required error={discountErrors?.percent?.message}>
                  <Input id="disc-percent" inputMode="decimal" className="text-right tabular-nums" {...register("discount.percent")} />
                </FormField>
              )}
              <FormField id="disc-reason" label="Reason" required hint="For example Sibling discount, Staff child." error={discountErrors?.reason?.message}>
                <Input id="disc-reason" {...register("discount.reason")} />
              </FormField>
            </div>
          )}
          {discountErrors?.message && <p className="text-sm text-red-700">{discountErrors.message}</p>}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Invoice details" />
        <CardBody className="space-y-5">
          <FormField id="inv-title" label="Title" required hint="Printed on the invoice, e.g. Term 1 fees." error={errors.title?.message}>
            <Input id="inv-title" aria-invalid={Boolean(errors.title)} {...register("title")} />
          </FormField>
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField id="inv-issue" label="Issue date" required error={errors.issueDate?.message}>
              <Input id="inv-issue" type="date" {...register("issueDate")} />
            </FormField>
            <FormField id="inv-due" label="Due date" required error={errors.dueDate?.message}>
              <Input id="inv-due" type="date" {...register("dueDate")} />
            </FormField>
          </div>
          <dl className="space-y-1 rounded-lg bg-slate-50 px-4 py-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-600">Charges</dt>
              <dd className="tabular-nums">{formatMoney(charges, currency)}</dd>
            </div>
            {discountAmount > 0 && (
              <div className="flex justify-between">
                <dt className="text-slate-600">Discount</dt>
                <dd className="tabular-nums">− {formatMoney(discountAmount, currency)}</dd>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold text-slate-900">
              <dt>Total to pay</dt>
              <dd className="tabular-nums">{formatMoney(Math.max(0, charges - discountAmount), currency)}</dd>
            </div>
          </dl>
        </CardBody>
      </Card>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => router.back()} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {isSubmitting ? "Issuing…" : "Issue invoice"}
        </Button>
      </div>
    </form>
  );
}

/** Type a name or admission number; pick a current student from the matches. */
function StudentPicker({
  value,
  onChange,
  error,
}: {
  value: StudentOption | null;
  onChange: (s: StudentOption | null) => void;
  error?: string;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<StudentOption[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      const r = await searchInvoiceStudentsAction(term);
      if (!cancelled) {
        setResults(r.ok ? r.data : []);
        setSearching(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2">
        <div>
          <p className="font-medium text-slate-900">{value.name}</p>
          <p className="text-xs text-slate-500">
            {value.admissionNumber}
            {value.className ? ` · ${value.className}` : ""}
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
          <X aria-hidden className="size-4" /> Change
        </Button>
      </div>
    );
  }

  const shown = q.trim().length >= 2 ? results : [];
  return (
    <FormField id="inv-student" label="Find a student" required hint="Type at least 2 letters of the name or admission number." error={error}>
      <div className="space-y-2">
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <Input id="inv-student" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" autoComplete="off" aria-invalid={Boolean(error)} />
        </div>
        {searching && <p className="text-xs text-slate-500">Searching…</p>}
        {!searching && q.trim().length >= 2 && shown.length === 0 && <p className="text-sm text-slate-500">No current student matches.</p>}
        {shown.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {shown.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => onChange(s)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-slate-50">
                  <span className="font-medium text-slate-900">{s.name}</span>
                  <span className="text-xs text-slate-500">
                    {s.admissionNumber}
                    {s.className ? ` · ${s.className}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </FormField>
  );
}
