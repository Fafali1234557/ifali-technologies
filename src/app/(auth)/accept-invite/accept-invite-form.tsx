"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PASSWORD_MIN, acceptInviteSchema, type AcceptInviteInput } from "@/features/users/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { acceptAsNewUserAction, acceptAsSignedInUserAction } from "@/server/actions/invite-actions";

const FIELDS = ["name", "password", "confirmPassword"] as const;

export function AcceptInviteForm({ token, email }: { token: string; email: string }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<AcceptInviteInput>({ resolver: zodResolver(acceptInviteSchema) });

  async function onSubmit(values: AcceptInviteInput) {
    setFormError(null);
    const result = await acceptAsNewUserAction(token, values);
    if (!result.ok) {
      setFormError(applyServerErrors(result, setError, FIELDS));
      return;
    }
    setRedirecting(true);
    router.replace("/dashboard");
    router.refresh();
  }

  const busy = isSubmitting || redirecting;
  const hint = `At least ${PASSWORD_MIN} characters. A short sentence is easy to remember and hard to guess.`;
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="invite-email" label="Email address" hint="Your invitation was sent here.">
        <Input id="invite-email" value={email} readOnly disabled aria-describedby="invite-email-hint" />
      </FormField>
      <FormField id="name" label="Your full name" error={errors.name?.message}>
        <Input
          id="name"
          autoComplete="name"
          aria-invalid={Boolean(errors.name)}
          aria-describedby={describedBy("name", { error: errors.name?.message })}
          {...register("name")}
        />
      </FormField>
      <FormField id="password" label="Choose a password" hint={hint} error={errors.password?.message}>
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
      <Button type="submit" className="w-full" loading={busy}>
        {busy ? "Setting up your account…" : "Create account and join"}
      </Button>
    </form>
  );
}

export function AcceptAsSignedInButton({ token }: { token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    setBusy(true);
    setError(null);
    const result = await acceptAsSignedInUserAction(token);
    if (!result.ok) {
      setError(result.error);
      setBusy(false);
      return;
    }
    router.replace("/dashboard");
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <Button className="w-full" loading={busy} onClick={accept}>
        {busy ? "Joining…" : "Accept and join"}
      </Button>
    </div>
  );
}
