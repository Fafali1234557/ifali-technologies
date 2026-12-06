"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { Button, buttonClasses } from "@/components/ui/button";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { createSchoolSchema, type CreateSchoolInput } from "@/features/platform/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { createSchoolAction } from "@/server/actions/platform-actions";

const FIELDS = ["schoolName", "adminEmail"] as const;

/** Sets up a new school and emails its first school admin an invitation. */
export function CreateSchoolForm() {
  const toast = useToast();
  const router = useRouter();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateSchoolInput>({ resolver: zodResolver(createSchoolSchema), defaultValues: { schoolName: "", adminEmail: "" } });

  async function onSubmit(values: CreateSchoolInput) {
    const result = await createSchoolAction(values);
    if (!result.ok) {
      toast.error(applyServerErrors(result, setError, FIELDS));
      return;
    }
    const email = values.adminEmail.trim().toLowerCase();
    if (result.data.emailSent) toast.success(`School created. An invitation was sent to ${email}.`);
    else toast.error("The school was created, but the email could not be sent. Use “Re-send” on the school's page.");
    router.push(`/platform/schools/${result.data.schoolId}`);
  }

  const adminHint = "They get a one-time link (valid 7 days) to create their account and run the school.";
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <FormField id="school-name" label="School name" required error={errors.schoolName?.message}>
        <Input
          id="school-name"
          autoComplete="off"
          aria-invalid={Boolean(errors.schoolName)}
          aria-describedby={describedBy("school-name", { error: errors.schoolName?.message })}
          {...register("schoolName")}
        />
      </FormField>
      <FormField id="admin-email" label="First school admin's email" hint={adminHint} required error={errors.adminEmail?.message}>
        <Input
          id="admin-email"
          type="email"
          autoComplete="off"
          aria-invalid={Boolean(errors.adminEmail)}
          aria-describedby={describedBy("admin-email", { hint: adminHint, error: errors.adminEmail?.message })}
          {...register("adminEmail")}
        />
      </FormField>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Link href="/platform" className={buttonClasses({ variant: "secondary" })}>
          Cancel
        </Link>
        <Button type="submit" loading={isSubmitting}>
          {isSubmitting ? "Creating…" : "Create school and send invitation"}
        </Button>
      </div>
    </form>
  );
}
