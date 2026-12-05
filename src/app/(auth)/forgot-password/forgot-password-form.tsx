"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { MailCheck } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { forgotPasswordSchema, type ForgotPasswordInput } from "@/features/users/schemas";
import { authClient } from "@/lib/auth-client";

export function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordInput>({ resolver: zodResolver(forgotPasswordSchema) });

  async function onSubmit(values: ForgotPasswordInput) {
    setFormError(null);
    const { error } = await authClient.requestPasswordReset({ email: values.email, redirectTo: "/reset-password" });
    if (error?.status === 429) {
      setFormError("Too many requests. Please wait a minute and try again.");
      return;
    }
    // The same message whether or not the email has an account, so this page
    // cannot be used to find out who is registered.
    setSent(true);
  }

  if (sent) {
    return (
      <Alert tone="success" title="Check your email">
        <span className="flex items-start gap-2">
          <MailCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
          If that address has an account, a reset link is on its way. It works once, for 1 hour.
        </span>
      </Alert>
    );
  }

  const emailError = errors.email?.message;
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="email" label="Email address" error={emailError}>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          aria-invalid={Boolean(emailError)}
          aria-describedby={describedBy("email", { error: emailError })}
          {...register("email")}
        />
      </FormField>
      <Button type="submit" className="w-full" loading={isSubmitting}>
        {isSubmitting ? "Sending…" : "Send reset link"}
      </Button>
    </form>
  );
}
