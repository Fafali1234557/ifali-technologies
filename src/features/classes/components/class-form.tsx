"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { MAX_CLASS_CAPACITY, createClassSchema, type CreateClassInput } from "@/features/classes/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { createClassAction, updateClassAction } from "@/server/actions/classes-actions";

const FIELDS = ["academicYearId", "name", "level", "section", "capacity"] as const;

type Values = CreateClassInput;

/**
 * Add or edit a class. When adding, the academic year is chosen once; when editing,
 * the year is fixed (a class's history belongs to its year).
 */
export function ClassForm({
  classId,
  initial,
  years,
  onDone,
}: {
  /** Present when editing. */
  classId?: string;
  initial?: Values;
  years: { id: string; name: string }[];
  onDone: () => void;
}) {
  const toast = useToast();
  const router = useRouter();
  const editing = Boolean(classId);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values, unknown, z.output<typeof createClassSchema>>({
    resolver: zodResolver(createClassSchema),
    defaultValues: initial ?? { academicYearId: years[0]?.id ?? "", name: "", level: "", section: "", capacity: "" },
  });

  async function onSubmit(values: z.output<typeof createClassSchema>) {
    // When editing, the server ignores the year (it cannot be changed).
    const result = classId ? await updateClassAction(classId, values) : await createClassAction(values);
    if (!result.ok) {
      toast.error(applyServerErrors(result, setError, FIELDS));
      return;
    }
    toast.success(editing ? "Class updated." : "Class added.");
    onDone();
    if (!classId && result.data) router.push(`/classes/${result.data.id}`);
  }

  const capHint = "The most students this class can take. Leave empty for no limit.";
  const nameHint = "For example Basic 4 Gold or JHS 2A.";
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      {editing ? (
        <p className="text-sm text-slate-600">
          Academic year: <span className="font-medium text-slate-900">{years[0]?.name}</span>
        </p>
      ) : (
      <FormField id="class-year" label="Academic year" required error={errors.academicYearId?.message}>
        <Select
          id="class-year"
          aria-invalid={Boolean(errors.academicYearId)}
          aria-describedby={describedBy("class-year", { error: errors.academicYearId?.message })}
          {...register("academicYearId")}
        >
          {years.map((y) => (
            <option key={y.id} value={y.id}>
              {y.name}
            </option>
          ))}
        </Select>
      </FormField>
      )}
      <FormField id="class-name" label="Class name" hint={nameHint} required error={errors.name?.message}>
        <Input
          id="class-name"
          aria-invalid={Boolean(errors.name)}
          aria-describedby={describedBy("class-name", { hint: nameHint, error: errors.name?.message })}
          {...register("name")}
        />
      </FormField>
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField id="class-level" label="Level" hint="Optional, e.g. Basic 4." error={errors.level?.message}>
          <Input
            id="class-level"
            aria-invalid={Boolean(errors.level)}
            aria-describedby={describedBy("class-level", { hint: "Optional, e.g. Basic 4.", error: errors.level?.message })}
            {...register("level")}
          />
        </FormField>
        <FormField id="class-section" label="Section" hint="Optional, e.g. Gold or A." error={errors.section?.message}>
          <Input
            id="class-section"
            aria-invalid={Boolean(errors.section)}
            aria-describedby={describedBy("class-section", { hint: "Optional, e.g. Gold or A.", error: errors.section?.message })}
            {...register("section")}
          />
        </FormField>
      </div>
      <FormField id="class-capacity" label="Capacity" hint={capHint} error={errors.capacity?.message}>
        <Input
          id="class-capacity"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_CLASS_CAPACITY}
          className="sm:w-40"
          aria-invalid={Boolean(errors.capacity)}
          aria-describedby={describedBy("class-capacity", { hint: capHint, error: errors.capacity?.message })}
          {...register("capacity")}
        />
      </FormField>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button type="button" variant="secondary" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {isSubmitting ? "Saving…" : editing ? "Save class" : "Add class"}
        </Button>
      </div>
    </form>
  );
}
