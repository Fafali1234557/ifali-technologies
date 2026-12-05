"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Ban, Printer } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/ui/form-dialog";
import { FormField } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { voidInvoiceSchema } from "@/features/invoices/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { voidInvoiceAction } from "@/server/actions/invoices-actions";

export function PrintButton() {
  return (
    <Button variant="secondary" onClick={() => window.print()}>
      <Printer aria-hidden className="size-4" /> Print
    </Button>
  );
}

/** Cancel an unpaid invoice. It stays on record, marked void, with the reason. */
export function VoidInvoiceButton({ invoiceId, invoiceNumber }: { invoiceId: string; invoiceNumber: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>
        <Ban aria-hidden className="size-4" /> Void
      </Button>
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Void ${invoiceNumber}?`}
        description="The invoice stays on record, marked void, and no longer counts towards what the student owes. This can't be undone."
      >
        {open && <VoidForm invoiceId={invoiceId} onDone={() => setOpen(false)} />}
      </FormDialog>
    </>
  );
}

function VoidForm({ invoiceId, onDone }: { invoiceId: string; onDone: () => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof voidInvoiceSchema>, unknown, z.output<typeof voidInvoiceSchema>>({
    resolver: zodResolver(voidInvoiceSchema),
    defaultValues: { reason: "" },
  });

  async function onSubmit(v: z.output<typeof voidInvoiceSchema>) {
    const r = await voidInvoiceAction(invoiceId, v);
    if (!r.ok) return void toast.error(applyServerErrors(r, setError, ["reason"] as const));
    toast.success("Invoice voided.");
    onDone();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <FormField id="void-reason" label="Reason" required hint="For example Issued to the wrong student." error={errors.reason?.message}>
        <Textarea id="void-reason" rows={3} aria-invalid={Boolean(errors.reason)} {...register("reason")} />
      </FormField>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button type="button" variant="secondary" onClick={onDone} disabled={isSubmitting}>
          Keep invoice
        </Button>
        <Button type="submit" variant="danger" loading={isSubmitting}>
          {isSubmitting ? "Voiding…" : "Void invoice"}
        </Button>
      </div>
    </form>
  );
}
