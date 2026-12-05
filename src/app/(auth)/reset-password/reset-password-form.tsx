"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClasses } from "@/components/ui/button";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PASSWORD_MIN, resetPasswordSchema, type ResetPasswordInput } from "@/features/users/schemas";
import { authClient } from "@/lib/auth-client";

export function ResetPasswordForm({ token }: { token: string }) {
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordInput>({ resolver: zodResolver(resetPasswordSchema) });

  async function onSubmit(values: ResetPasswordInput) {
    setFormError(null);
    const { error } = await authClient.resetPassword({ newPassword: values.password, token });
    if (error) {
      setFormError(
        error.status === 429
          ? "Too many attempts. Please wait a minute and try again."
          : "This link has expired or was already used. Request a new one from the sign-in page.",
      );
      return;
    }
    setDone(true);
  }

  if (done) {
    return (
      <div className="space-y-5">
        <Alert tone="success" title="Password changed">
          You have been signed out on all devices. Sign in with your new password.
        </Alert>
        <Link href="/sign-in" className={buttonClasses({ className: "w-full" })}>
          Go to sign in
        </Link>
      </div>
    );
  }

  const hint = `At least ${PASSWORD_MIN} characters. A short sentence is easy to remember and hard to guess.`;
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="password" label="New password" hint={hint} error={errors.password?.message}>
        <Input
          id="password"
          type="password"
          autoComplete="new-password"
          aria-invalid={Boolean(errors.password)}
          aria-describedby={describedBy("password", { hint, error: errors.password?.message })}
          {...register("password")}
        />
      </FormField>
      <FormField id="confirmPassword" label="Type it again" error={errors.confirmPassword?.message}>
        <Input
          id="confirmPassword"
          type="password"
          autoComplete="new-password"
          aria-invalid={Boolean(errors.confirmPassword)}
          aria-describedby={describedBy("confirmPassword", { error: errors.confirmPassword?.message })}
          {...register("confirmPassword")}
        />
      </FormField>
      <Button type="submit" className="w-full" loading={isSubmitting}>
        {isSubmitting ? "Saving…" : "Save new password"}
      </Button>
    </form>
  );
}
