"use client";

import type { FieldErrors, UseFormRegister } from "react-hook-form";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input, Select } from "@/components/ui/input";
import type { StudentInput } from "@/features/students/schemas";

type Errors = FieldErrors<StudentInput>;

/** The student's own details. Used by "New admission" and "Edit student". */
export function StudentFields({ register, errors }: { register: UseFormRegister<StudentInput>; errors: Errors }) {
  const text = (name: "firstName" | "middleName" | "lastName" | "address" | "previousSchool", label: string, opts: { required?: boolean; hint?: string } = {}) => {
    const id = `student-${name}`;
    const error = errors[name]?.message;
    return (
      <FormField id={id} label={label} required={opts.required} hint={opts.hint} error={error}>
        <Input id={id} aria-invalid={Boolean(error)} aria-describedby={describedBy(id, { hint: opts.hint, error })} {...register(name)} />
      </FormField>
    );
  };
  const date = (name: "dateOfBirth" | "admissionDate", label: string) => {
    const id = `student-${name}`;
    const error = errors[name]?.message;
    return (
      <FormField id={id} label={label} required error={error}>
        <Input id={id} type="date" aria-invalid={Boolean(error)} aria-describedby={describedBy(id, { error })} {...register(name)} />
      </FormField>
    );
  };
  return (
    <div className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-3">
        {text("firstName", "First name", { required: true })}
        {text("middleName", "Middle name")}
        {text("lastName", "Last name (surname)", { required: true })}
      </div>
      <div className="grid gap-5 sm:grid-cols-3">
        {date("dateOfBirth", "Date of birth")}
        <FormField id="student-gender" label="Gender" error={errors.gender?.message}>
          <Select id="student-gender" {...register("gender")}>
            <option value="">Not recorded</option>
            <option value="FEMALE">Female</option>
            <option value="MALE">Male</option>
          </Select>
        </FormField>
        {date("admissionDate", "Admission date")}
      </div>
      {text("address", "Home address")}
      {text("previousSchool", "Previous school", { hint: "Optional." })}
    </div>
  );
}
