"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { MAX_STRUCTURE_ITEMS, feeStructureSchema, type FeeStructureInput, type FeeStructureOutput } from "@/features/fees/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { formatMoney, parseMoney } from "@/lib/money";
import { createFeeStructureAction, updateFeeStructureAction } from "@/server/actions/fees-actions";

export type YearOption = {
  id: string;
  name: string;
  isCurrent: boolean;
  terms: { id: string; name: string }[];
  classes: { id: string; name: string }[];
};

const FIELDS = ["name", "academicYearId", "academicTermId", "classId", "items"] as const;

/** Create or edit a fee structure: its year/term/class and its list of fees. */
export function StructureForm({
  structureId,
  initial,
  years,
  categories,
  currency,
}: {
  structureId?: string;
  initial?: FeeStructureInput;
  years: YearOption[];
  categories: { id: string; name: string }[];
  currency: string;
}) {
  const toast = useToast();
  const router = useRouter();
  const defaultYear = years.find((y) => y.isCurrent) ?? years[0];
  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FeeStructureInput, unknown, FeeStructureOutput>({
    resolver: zodResolver(feeStructureSchema),
    defaultValues: initial ?? {
      name: "",
      academicYearId: defaultYear?.id ?? "",
      academicTermId: "",
      classId: "",
      items: [{ feeCategoryId: categories[0]?.id ?? "", description: "", amount: "" }],
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "items" });
  const yearId = useWatch({ control, name: "academicYearId" });
  const items = useWatch({ control, name: "items" });
  const year = years.find((y) => y.id === yearId);
  const total = (items ?? []).reduce((sum, i) => sum + (parseMoney(String(i?.amount ?? "")) ?? 0), 0);

  async function onSubmit(v: FeeStructureOutput) {
    const r = structureId ? await updateFeeStructureAction(structureId, v) : await createFeeStructureAction(v);
    if (!r.ok) return void toast.error(applyServerErrors(r, setError, FIELDS));
    toast.success(structureId ? "Fee structure saved." : "Fee structure created as a draft.");
    router.push(`/fees/${structureId ?? (r.data as { id: string }).id}`);
  }

  const itemErrors = errors.items;
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-6">
      <Card>
        <CardHeader title="What it's for" />
        <CardBody className="space-y-5">
          <FormField id="fs-name" label="Name" required hint="For example Basic 4 – Term 1 fees." error={errors.name?.message}>
            <Input
              id="fs-name"
              aria-invalid={Boolean(errors.name)}
              aria-describedby={describedBy("fs-name", { hint: "For example", error: errors.name?.message })}
              {...register("name")}
            />
          </FormField>
          <div className="grid gap-5 sm:grid-cols-3">
            <FormField id="fs-year" label="Academic year" required error={errors.academicYearId?.message}>
              <Select
                id="fs-year"
                {...register("academicYearId", {
                  onChange: () => {
                    setValue("academicTermId", "");
                    setValue("classId", "");
                  },
                })}
              >
                {years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="fs-term" label="Term" hint="Optional." error={errors.academicTermId?.message}>
              <Select id="fs-term" {...register("academicTermId")}>
                <option value="">Whole year / any term</option>
                {year?.terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="fs-class" label="Class" hint="Optional. Leave empty to use for any class." error={errors.classId?.message}>
              <Select id="fs-class" {...register("classId")}>
                <option value="">Any class</option>
                {year?.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Fees" description={`Amounts in ${currency}, e.g. 1500 or 1500.50.`} />
        <CardBody className="space-y-3">
          {fields.map((field, index) => {
            const e = itemErrors?.[index];
            return (
              <div key={field.id} className="grid items-start gap-3 rounded-lg border border-slate-100 p-3 sm:grid-cols-[10rem_1fr_9rem_auto] sm:border-0 sm:p-0">
                <div>
                  <label htmlFor={`item-${index}-cat`} className="sr-only">
                    Category
                  </label>
                  <Select id={`item-${index}-cat`} {...register(`items.${index}.feeCategoryId`)} aria-invalid={Boolean(e?.feeCategoryId)}>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label htmlFor={`item-${index}-desc`} className="sr-only">
                    Description
                  </label>
                  <Input id={`item-${index}-desc`} placeholder="Description, e.g. Tuition" aria-invalid={Boolean(e?.description)} {...register(`items.${index}.description`)} />
                  {e?.description && <p className="mt-1 text-xs text-red-700">{e.description.message}</p>}
                </div>
                <div>
                  <label htmlFor={`item-${index}-amount`} className="sr-only">
                    Amount
                  </label>
                  <Input id={`item-${index}-amount`} inputMode="decimal" placeholder="0.00" className="text-right tabular-nums" aria-invalid={Boolean(e?.amount)} {...register(`items.${index}.amount`)} />
                  {e?.amount && <p className="mt-1 text-xs text-red-700">{e.amount.message}</p>}
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={() => remove(index)} disabled={fields.length === 1} aria-label={`Remove fee ${index + 1}`}>
                  <Trash2 aria-hidden className="size-4" />
                </Button>
              </div>
            );
          })}
          {typeof itemErrors?.message === "string" && <p className="text-sm text-red-700">{itemErrors.message}</p>}
          {typeof itemErrors?.root?.message === "string" && <p className="text-sm text-red-700">{itemErrors.root.message}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => append({ feeCategoryId: categories[0]?.id ?? "", description: "", amount: "" })}
              disabled={fields.length >= MAX_STRUCTURE_ITEMS}
            >
              <Plus aria-hidden className="size-4" /> Add a fee
            </Button>
            <p className="text-sm text-slate-600">
              Total: <span className="font-semibold text-slate-900 tabular-nums">{formatMoney(total, currency)}</span>
            </p>
          </div>
        </CardBody>
      </Card>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => router.back()} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {isSubmitting ? "Saving…" : structureId ? "Save fee structure" : "Create draft"}
        </Button>
      </div>
    </form>
  );
}
