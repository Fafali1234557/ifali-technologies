"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Undo2 } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/ui/form-dialog";
import { FormField } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { reversePaymentSchema } from "@/features/payments/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { reversePaymentAction } from "@/server/actions/payments-actions";

/** Undo a payment recorded by mistake. The receipt stays on record, marked reversed. */
export function ReversePaymentButton({ paymentId, receiptNumber, amountLabel }: { paymentId: string; receiptNumber: string; amountLabel: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>
        <Undo2 aria-hidden className="size-4" /> Reverse
      </Button>
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Reverse ${receiptNumber}?`}
        description={`The ${amountLabel} goes back onto the invoices as still owed. The receipt stays on record, marked reversed. This can't be undone; record the payment again if needed.`}
      >
        {open && <ReverseForm paymentId={paymentId} onDone={() => setOpen(false)} />}
      </FormDialog>
    </>
  );
}

function ReverseForm({ paymentId, onDone }: { paymentId: string; onDone: () => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof reversePaymentSchema>, unknown, z.output<typeof reversePaymentSchema>>({
    resolver: zodResolver(reversePaymentSchema),
    defaultValues: { reason: "" },
  });

  async function onSubmit(v: z.output<typeof reversePaymentSchema>) {
    const r = await reversePaymentAction(paymentId, v);
    if (!r.ok) return void toast.error(applyServerErrors(r, setError, ["reason"] as const));
    toast.success("Payment reversed.");
    onDone();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <FormField id="rev-reason" label="Reason" required hint="For example Recorded on the wrong student." error={errors.reason?.message}>
        <Textarea id="rev-reason" rows={3} aria-invalid={Boolean(errors.reason)} {...register("reason")} />
      </FormField>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button type="button" variant="secondary" onClick={onDone} disabled={isSubmitting}>
          Keep payment
        </Button>
        <Button type="submit" variant="danger" loading={isSubmitting}>
          {isSubmitting ? "Reversing…" : "Reverse payment"}
        </Button>
      </div>
    </form>
  );
}
