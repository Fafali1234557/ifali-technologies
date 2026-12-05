"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { UserPlus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/ui/form-dialog";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { INVITABLE_ROLES, inviteSchema, type InviteInput } from "@/features/users/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { ROLE_LABELS } from "@/lib/labels";
import { inviteAction } from "@/server/actions/users-actions";

const FIELDS = ["email", "role"] as const;

const ROLE_HINTS: Record<(typeof INVITABLE_ROLES)[number], string> = {
  SCHOOL_ADMIN: "Full control of the school, including settings and users.",
  TEACHER: "Sees their own classes and students.",
  ACCOUNTANT: "Manages fees, invoices and payments.",
  PARENT: "Sees only their own children's information and fees.",
};

export function InviteButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <UserPlus aria-hidden className="size-4" /> Invite someone
      </Button>
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Invite someone"
        description="They'll get an email with a link to join your school. The link works once, for 7 days."
      >
        <InviteForm onDone={() => setOpen(false)} />
      </FormDialog>
    </>
  );
}

function InviteForm({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<InviteInput>({ resolver: zodResolver(inviteSchema), defaultValues: { email: "", role: "TEACHER" } });

  async function onSubmit(values: InviteInput) {
    const result = await inviteAction(values);
    if (!result.ok) {
      toast.error(applyServerErrors(result, setError, FIELDS));
      return;
    }
    if (result.data.emailSent) toast.success(`Invitation sent to ${values.email.trim().toLowerCase()}.`);
    else toast.error("The invitation was saved, but the email could not be sent. Try “Re-send” in a few minutes.");
    onDone();
  }

  // eslint-disable-next-line react-hooks/incompatible-library -- only used for a hint below the role box
  const role = watch("role");
  const roleHint = ROLE_HINTS[role] ?? "";
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <FormField id="invite-email" label="Email address" required error={errors.email?.message}>
        <Input
          id="invite-email"
          type="email"
          autoComplete="off"
          aria-invalid={Boolean(errors.email)}
          aria-describedby={describedBy("invite-email", { error: errors.email?.message })}
          {...register("email")}
        />
      </FormField>
      <FormField id="invite-role" label="Role" hint={roleHint} required error={errors.role?.message}>
        <Select id="invite-role" aria-describedby={describedBy("invite-role", { hint: roleHint, error: errors.role?.message })} {...register("role")}>
          {INVITABLE_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </Select>
      </FormField>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button type="button" variant="secondary" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {isSubmitting ? "Sending…" : "Send invitation"}
        </Button>
      </div>
    </form>
  );
}
