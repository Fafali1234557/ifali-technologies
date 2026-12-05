"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm, useWatch, type UseFormRegister } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { admissionSchema, type AdmissionInput, type StudentInput } from "@/features/students/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { createAdmissionAction } from "@/server/actions/students-actions";
import { StudentFields } from "./student-fields";

export type ClassOption = { id: string; name: string; yearName: string; isCurrentYear: boolean; capacity: number | null; filled: number };

const FIELDS = [
  "firstName",
  "middleName",
  "lastName",
  "dateOfBirth",
  "gender",
  "address",
  "previousSchool",
  "admissionDate",
  "classId",
  "admitNow",
] as const;

/** Text for a class in a dropdown, e.g. "Basic 4 Gold (2026/2027) · 38 of 40". */
export function classOptionLabel(c: ClassOption): string {
  const room = c.capacity === null ? `${c.filled} students` : `${c.filled} of ${c.capacity}${c.filled >= c.capacity ? " · full" : ""}`;
  return `${c.name} (${c.yearName}) · ${room}`;
}

export function AdmissionForm({ classes, today }: { classes: ClassOption[]; today: string }) {
  const toast = useToast();
  const router = useRouter();
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<AdmissionInput, unknown, z.output<typeof admissionSchema>>({
    resolver: zodResolver(admissionSchema),
    defaultValues: {
      firstName: "",
      middleName: "",
      lastName: "",
      dateOfBirth: "",
      gender: "",
      address: "",
      previousSchool: "",
      admissionDate: today,
      guardian: { fullName: "", phone: "", email: "", address: "", occupation: "", relationship: "" },
      admitNow: false,
      classId: "",
    },
  });
  const admitNow = useWatch({ control, name: "admitNow" });

  async function onSubmit(values: z.output<typeof admissionSchema>) {
    const result = await createAdmissionAction(values);
    if (!result.ok) {
      // Guardian errors come back as "guardian"; show the general message for those.
      toast.error(applyServerErrors(result, setError, FIELDS));
      return;
    }
    toast.success(`Registered with admission number ${result.data.admissionNumber}.`);
    router.push(`/students/${result.data.id}`);
  }

  const g = errors.guardian;
  const guardianText = (
    name: "fullName" | "phone" | "email" | "address" | "occupation" | "relationship",
    label: string,
    opts: { required?: boolean; hint?: string; type?: string; placeholder?: string } = {},
  ) => {
    const id = `guardian-${name}`;
    const error = g?.[name]?.message;
    return (
      <FormField id={id} label={label} required={opts.required} hint={opts.hint} error={error}>
        <Input
          id={id}
          type={opts.type}
          placeholder={opts.placeholder}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy(id, { hint: opts.hint, error })}
          {...register(`guardian.${name}`)}
        />
      </FormField>
    );
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-6">
      <Card>
        <CardHeader title="Student" description="Only what the school needs. You can edit these details later." />
        <CardBody>
          {/* The admission form has the same student fields, plus guardian and placement. */}
          <StudentFields register={register as unknown as UseFormRegister<StudentInput>} errors={errors} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Parent or guardian" description="The main contact for this student. You can add more guardians afterwards." />
        <CardBody className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            {guardianText("fullName", "Full name", { required: true })}
            {guardianText("relationship", "Relationship to the student", { required: true, placeholder: "Mother, Father, Aunt…" })}
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            {guardianText("phone", "Phone number", { required: true, type: "tel", placeholder: "+233 24 123 4567" })}
            {guardianText("email", "Email", { type: "email", hint: "Optional. Needed later for the parent portal." })}
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            {guardianText("address", "Address", { hint: "Optional." })}
            {guardianText("occupation", "Occupation", { hint: "Optional." })}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Decision" description="Register as a pending application, or admit straight away." />
        <CardBody className="space-y-5">
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" className="mt-0.5 size-4 rounded border-slate-300" {...register("admitNow")} />
            <span>
              <strong>Admit now.</strong> Leave unticked to keep it as a pending application you can decide on later.
            </span>
          </label>
          {admitNow && (
            <FormField id="admission-class" label="Class" hint="Optional. You can place the student in a class later." error={errors.classId?.message}>
              <Select
                id="admission-class"
                aria-invalid={Boolean(errors.classId)}
                aria-describedby={describedBy("admission-class", { hint: "Optional.", error: errors.classId?.message })}
                {...register("classId")}
              >
                <option value="">Not yet</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id} disabled={c.capacity !== null && c.filled >= c.capacity}>
                    {classOptionLabel(c)}
                  </option>
                ))}
              </Select>
            </FormField>
          )}
        </CardBody>
      </Card>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => router.back()} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {isSubmitting ? "Saving…" : admitNow ? "Register and admit" : "Register application"}
        </Button>
      </div>
    </form>
  );
}
