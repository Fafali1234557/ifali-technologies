"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { signInSchema, type SignInInput } from "@/features/auth/schemas";
import { authClient } from "@/lib/auth-client";

function messageForStatus(status: number | undefined, code?: string): string {
  // The same message for "no such account" and "wrong password", so the form
  // cannot be used to discover which emails have accounts.
  if (status === 401 || status === 403) return "Email or password is incorrect.";
  if (status === 429 && code === "ACCOUNT_LOCKED") {
    return "Too many sign-in attempts for this account. Wait 15 minutes, or use \"Forgot your password?\" below.";
  }
  if (status === 429) return "Too many sign-in attempts. Please wait a minute and try again.";
  return "We couldn't sign you in right now. Please try again.";
}

export function SignInForm({ next }: { next: string }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInInput>({ resolver: zodResolver(signInSchema) });

  async function onSubmit(values: SignInInput) {
    setFormError(null);
    const { error } = await authClient.signIn.email(values);
    if (error) {
      setFormError(messageForStatus(error.status, error.code));
      return;
    }
    setRedirecting(true);
    router.replace(next);
    router.refresh();
  }

  const busy = isSubmitting || redirecting;
  const emailError = errors.email?.message;
  const passwordError = errors.password?.message;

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

      <FormField id="password" label="Password" error={passwordError}>
        <Input
          id="password"
          type="password"
          autoComplete="current-password"
          aria-invalid={Boolean(passwordError)}
          aria-describedby={describedBy("password", { error: passwordError })}
          {...register("password")}
        />
      </FormField>

      <Button type="submit" className="w-full" loading={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
