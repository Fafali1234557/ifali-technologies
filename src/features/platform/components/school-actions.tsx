"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Ban, MailPlus, RotateCcw } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormDialog } from "@/components/ui/form-dialog";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { suspendSchoolSchema, type SuspendSchoolInput } from "@/features/platform/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { reactivateSchoolAction, resendAdminInviteAction, suspendSchoolAction } from "@/server/actions/platform-actions";

/** Suspend (with a reason) or reactivate one school. */
export function SchoolStatusActions({ schoolId, name, status }: { schoolId: string; name: string; status: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);

  if (status === "SUSPENDED") {
    return (
      <ConfirmDialog
        trigger={(openConfirm) => (
          <Button onClick={openConfirm}>
            <RotateCcw aria-hidden className="size-4" /> Reactivate school
          </Button>
        )}
        title={`Reactivate ${name}?`}
        description="Its people can sign in again straight away, and everything is as they left it."
        confirmLabel="Reactivate"
        tone="primary"
        onConfirm={async () => {
          const result = await reactivateSchoolAction(schoolId);
          if (result.ok) toast.success(`${name} is active again.`);
          else toast.error(result.error);
        }}
      />
    );
  }
  if (status !== "ACTIVE") return null;

  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>
        <Ban aria-hidden className="size-4" /> Suspend school
      </Button>
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Suspend ${name}?`}
        description="Nobody at this school can sign in until you reactivate it. No data is deleted."
      >
        <SuspendForm
          schoolId={schoolId}
          onDone={(ok) => {
            setOpen(false);
            if (ok) toast.success(`${name} is suspended.`);
          }}
        />
      </FormDialog>
    </>
  );
}

function SuspendForm({ schoolId, onDone }: { schoolId: string; onDone: (ok: boolean) => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SuspendSchoolInput>({ resolver: zodResolver(suspendSchoolSchema), defaultValues: { reason: "" } });

  async function onSubmit(values: SuspendSchoolInput) {
    const result = await suspendSchoolAction(schoolId, values);
    if (!result.ok) {
      toast.error(applyServerErrors(result, setError, ["reason"] as const));
      return;
    }
    onDone(true);
  }

  const hint = "Kept in the school's history, e.g. “Subscription not paid after the grace period”.";
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <FormField id="suspend-reason" label="Reason" hint={hint} required error={errors.reason?.message}>
        <Textarea
          id="suspend-reason"
          rows={3}
          aria-invalid={Boolean(errors.reason)}
          aria-describedby={describedBy("suspend-reason", { hint, error: errors.reason?.message })}
          {...register("reason")}
        />
      </FormField>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button type="button" variant="secondary" onClick={() => onDone(false)} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" variant="danger" loading={isSubmitting}>
          Suspend
        </Button>
      </div>
    </form>
  );
}

/** Re-sends the first-admin invitation with a fresh link. */
export function ResendAdminInviteButton({ invitationId, email }: { invitationId: string; email: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function resend() {
    setBusy(true);
    const result = await resendAdminInviteAction(invitationId);
    setBusy(false);
    if (!result.ok) toast.error(result.error);
    else if (result.data.emailSent) toast.success(`A new link was sent to ${email}. Older links no longer work.`);
    else toast.error("The email could not be sent. Please try again in a few minutes.");
  }
  return (
    <Button size="sm" variant="ghost" loading={busy} onClick={resend} aria-label={`Re-send invitation to ${email}`}>
      <MailPlus aria-hidden className="size-4" /> Re-send
    </Button>
  );
}
