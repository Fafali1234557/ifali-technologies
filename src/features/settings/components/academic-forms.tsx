"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type UseFormRegisterReturn } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  MAX_TERMS_PER_YEAR,
  academicTermSchema,
  academicYearSchema,
  type AcademicTermInput,
  type AcademicYearInput,
} from "@/features/settings/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import {
  createTermAction,
  createYearAction,
  updateTermAction,
  updateYearAction,
} from "@/server/actions/academic-actions";

const YEAR_FIELDS = ["name", "startDate", "endDate"] as const;
const TERM_FIELDS = ["name", "sequence", "startDate", "endDate"] as const;

export function YearForm({
  yearId,
  initial,
  onDone,
}: {
  /** Present when editing an existing year. */
  yearId?: string;
  initial?: AcademicYearInput;
  onDone: () => void;
}) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<AcademicYearInput, unknown, z.output<typeof academicYearSchema>>({
    resolver: zodResolver(academicYearSchema),
    defaultValues: initial ?? { name: "", startDate: "", endDate: "" },
  });

  async function onSubmit(values: z.output<typeof academicYearSchema>) {
    const result = yearId ? await updateYearAction(yearId, values) : await createYearAction(values);
    if (!result.ok) {
      toast.error(applyServerErrors(result, setError, YEAR_FIELDS));
      return;
    }
    toast.success(yearId ? "Academic year updated." : "Academic year added.");
    onDone();
  }

  const nameHint = "For example 2026/2027.";
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <FormField id="year-name" label="Name" hint={nameHint} required error={errors.name?.message}>
        <Input
          id="year-name"
          aria-invalid={Boolean(errors.name)}
          aria-describedby={describedBy("year-name", { hint: nameHint, error: errors.name?.message })}
          {...register("name")}
        />
      </FormField>
      <DateRangeFields fields={{ startDate: register("startDate"), endDate: register("endDate") }} errors={errors} prefix="year" />
      <FormActions busy={isSubmitting} label={yearId ? "Save year" : "Add year"} onCancel={onDone} />
    </form>
  );
}

export function TermForm({
  yearId,
  termId,
  yearRange,
  initial,
  onDone,
}: {
  yearId: string;
  /** Present when editing an existing term. */
  termId?: string;
  yearRange: { startDate: string; endDate: string };
  initial?: AcademicTermInput;
  onDone: () => void;
}) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<AcademicTermInput, unknown, z.output<typeof academicTermSchema>>({
    resolver: zodResolver(academicTermSchema),
    defaultValues: initial ?? { name: "", sequence: 1, startDate: "", endDate: "" },
  });

  async function onSubmit(values: z.output<typeof academicTermSchema>) {
    const result = termId ? await updateTermAction(termId, values) : await createTermAction(yearId, values);
    if (!result.ok) {
      toast.error(applyServerErrors(result, setError, TERM_FIELDS));
      return;
    }
    toast.success(termId ? "Term updated." : "Term added.");
    onDone();
  }

  const seqHint = "1 for the first term, 2 for the second…";
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-[1fr_8rem]">
        <FormField id="term-name" label="Name" required error={errors.name?.message}>
          <Input
            id="term-name"
              placeholder="Term 1"
            aria-invalid={Boolean(errors.name)}
            aria-describedby={describedBy("term-name", { error: errors.name?.message })}
            {...register("name")}
          />
        </FormField>
        <FormField id="term-sequence" label="Position" hint={seqHint} required error={errors.sequence?.message}>
          <Input
            id="term-sequence"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_TERMS_PER_YEAR}
            aria-invalid={Boolean(errors.sequence)}
            aria-describedby={describedBy("term-sequence", { hint: seqHint, error: errors.sequence?.message })}
            {...register("sequence")}
          />
        </FormField>
      </div>
      <DateRangeFields
        fields={{ startDate: register("startDate"), endDate: register("endDate") }}
        errors={errors}
        prefix="term"
        min={yearRange.startDate}
        max={yearRange.endDate}
      />
      <FormActions busy={isSubmitting} label={termId ? "Save term" : "Add term"} onCancel={onDone} />
    </form>
  );
}

function DateRangeFields({
  fields,
  errors,
  prefix,
  min,
  max,
}: {
  fields: Record<"startDate" | "endDate", UseFormRegisterReturn>;
  errors: Partial<Record<"startDate" | "endDate", { message?: string }>>;
  prefix: string;
  min?: string;
  max?: string;
}) {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {(["startDate", "endDate"] as const).map((field) => {
        const id = `${prefix}-${field}`;
        const error = errors[field]?.message;
        return (
          <FormField key={field} id={id} label={field === "startDate" ? "Starts on" : "Ends on"} required error={error}>
            <Input
              id={id}
              type="date"
              min={min}
              max={max}
              aria-invalid={Boolean(error)}
              aria-describedby={describedBy(id, { error })}
              {...fields[field]}
            />
          </FormField>
        );
      })}
    </div>
  );
}

function FormActions({ busy, label, onCancel }: { busy: boolean; label: string; onCancel: () => void }) {
  return (
    <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
      <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
        Cancel
      </Button>
      <Button type="submit" loading={busy}>
        {busy ? "Saving…" : label}
      </Button>
    </div>
  );
}
