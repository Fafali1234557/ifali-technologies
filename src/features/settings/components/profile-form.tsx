"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { schoolProfileSchema, type SchoolProfileInput } from "@/features/settings/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { saveProfileAction } from "@/server/actions/settings-actions";

const FIELDS = ["name", "address", "phone", "email", "description"] as const;

const HINTS = {
  phone: "e.g. +233 24 123 4567",
  address: "Shown on invoices and receipts.",
  description: "A short description, up to 1,000 characters.",
};

export function ProfileForm({ initial }: { initial: SchoolProfileInput }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<SchoolProfileInput, unknown, z.output<typeof schoolProfileSchema>>({
    resolver: zodResolver(schoolProfileSchema),
    defaultValues: initial,
  });

  async function onSubmit(values: z.output<typeof schoolProfileSchema>) {
    const result = await saveProfileAction(values);
    if (!result.ok) {
      toast.error(applyServerErrors(result, setError, FIELDS));
      return;
    }
    reset({
      name: values.name,
      address: values.address ?? "",
      phone: values.phone ?? "",
      email: values.email ?? "",
      description: values.description ?? "",
    });
    toast.success("School profile saved.");
  }

  const e = {
    name: errors.name?.message,
    address: errors.address?.message,
    phone: errors.phone?.message,
    email: errors.email?.message,
    description: errors.description?.message,
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <FormField id="name" label="School name" required error={e.name}>
        <Input id="name" autoComplete="organization" aria-invalid={Boolean(e.name)} aria-describedby={describedBy("name", { error: e.name })} {...register("name")} />
      </FormField>

      <div className="grid gap-5 sm:grid-cols-2">
        <FormField id="phone" label="Phone" hint={HINTS.phone} error={e.phone}>
          <Input id="phone" type="tel" autoComplete="tel" aria-invalid={Boolean(e.phone)} aria-describedby={describedBy("phone", { hint: HINTS.phone, error: e.phone })} {...register("phone")} />
        </FormField>
        <FormField id="email" label="Email" error={e.email}>
          <Input id="email" type="email" autoComplete="email" aria-invalid={Boolean(e.email)} aria-describedby={describedBy("email", { error: e.email })} {...register("email")} />
        </FormField>
      </div>

      <FormField id="address" label="Address" hint={HINTS.address} error={e.address}>
        <Textarea id="address" rows={2} className="min-h-16" aria-invalid={Boolean(e.address)} aria-describedby={describedBy("address", { hint: HINTS.address, error: e.address })} {...register("address")} />
      </FormField>

      <FormField id="description" label="About the school" hint={HINTS.description} error={e.description}>
        <Textarea id="description" aria-invalid={Boolean(e.description)} aria-describedby={describedBy("description", { hint: HINTS.description, error: e.description })} {...register("description")} />
      </FormField>

      <div className="flex justify-end">
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          {isSubmitting ? "Saving…" : "Save profile"}
        </Button>
      </div>
    </form>
  );
}
