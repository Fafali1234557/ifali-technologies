"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Archive, CheckCircle2, Copy, FileStack, RotateCcw, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormDialog } from "@/components/ui/form-dialog";
import { FormField } from "@/components/ui/form-field";
import { Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { classInvoiceSchema, type ClassInvoiceInput } from "@/features/invoices/schemas";
import type { FeeStructureStatus } from "@/generated/prisma/enums";
import { applyServerErrors } from "@/lib/form-errors";
import { formatMoney } from "@/lib/money";
import { duplicateFeeStructureAction, setFeeStructureStatusAction } from "@/server/actions/fees-actions";
import { issueClassInvoicesAction } from "@/server/actions/invoices-actions";

/** Activate / archive / back-to-draft / restore buttons, depending on the current status. */
export function StructureStatusButtons({
  structureId,
  status,
  invoiceCount,
}: {
  structureId: string;
  status: FeeStructureStatus;
  invoiceCount: number;
}) {
  const toast = useToast();
  async function change(to: FeeStructureStatus, message: string) {
    const r = await setFeeStructureStatusAction(structureId, to);
    if (r.ok) toast.success(message);
    else toast.error(r.error);
  }

  return (
    <>
      {status === "DRAFT" && (
        <ConfirmDialog
          tone="primary"
          trigger={(open) => (
            <Button onClick={open}>
              <CheckCircle2 aria-hidden className="size-4" /> Activate
            </Button>
          )}
          title="Activate this fee structure?"
          description="Accountants can then issue invoices from it. Once an invoice is issued, the fees can no longer be edited."
          confirmLabel="Activate"
          onConfirm={() => change("ACTIVE", "Fee structure is active.")}
        />
      )}
      {status === "ACTIVE" && invoiceCount === 0 && (
        <ConfirmDialog
          tone="primary"
          trigger={(open) => (
            <Button variant="secondary" onClick={open}>
              <Undo2 aria-hidden className="size-4" /> Back to draft
            </Button>
          )}
          title="Move back to draft?"
          description="No invoices were issued from it yet, so you can still change the fees."
          confirmLabel="Back to draft"
          onConfirm={() => change("DRAFT", "Fee structure is a draft again.")}
        />
      )}
      {status === "ACTIVE" && (
        <ConfirmDialog
          trigger={(open) => (
            <Button variant="secondary" onClick={open}>
              <Archive aria-hidden className="size-4" /> Archive
            </Button>
          )}
          title="Archive this fee structure?"
          description="No new invoices can be issued from it. Invoices already issued are not affected."
          confirmLabel="Archive"
          onConfirm={() => change("ARCHIVED", "Fee structure archived.")}
        />
      )}
      {status === "ARCHIVED" && (
        <Button variant="secondary" onClick={() => change("ACTIVE", "Fee structure is active again.")}>
          <RotateCcw aria-hidden className="size-4" /> Restore
        </Button>
      )}
    </>
  );
}

/** Copies the structure into a new draft (e.g. to reuse last term's fees). */
export function DuplicateStructureButton({ structureId }: { structureId: string }) {
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function duplicate() {
    setBusy(true);
    const r = await duplicateFeeStructureAction(structureId);
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success("Copied as a new draft. Adjust it, then activate it.");
    router.push(`/fees/${r.data.id}`);
  }
  return (
    <Button variant="secondary" onClick={duplicate} loading={busy}>
      <Copy aria-hidden className="size-4" /> Duplicate
    </Button>
  );
}

type ClassOption = { id: string; name: string; students: number };

/** Issue this structure's invoice to every current student of a class. */
export function InvoiceClassButton({
  structureId,
  structureName,
  total,
  currency,
  classes,
  today,
}: {
  structureId: string;
  structureName: string;
  total: number;
  currency: string;
  classes: ClassOption[];
  today: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <FileStack aria-hidden className="size-4" /> Invoice a class
      </Button>
      <FormDialog open={open} onClose={() => setOpen(false)} title="Invoice a whole class" description={`${structureName} · ${formatMoney(total, currency)} per student`}>
        {open && (
          <ClassInvoiceForm structureId={structureId} total={total} currency={currency} classes={classes} today={today} onDone={() => setOpen(false)} />
        )}
      </FormDialog>
    </>
  );
}

function ClassInvoiceForm({
  structureId,
  total,
  currency,
  classes,
  today,
  onDone,
}: {
  structureId: string;
  total: number;
  currency: string;
  classes: ClassOption[];
  today: string;
  onDone: () => void;
}) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<ClassInvoiceInput, unknown, z.output<typeof classInvoiceSchema>>({
    resolver: zodResolver(classInvoiceSchema),
    defaultValues: { feeStructureId: structureId, classId: classes.length === 1 ? classes[0]!.id : "", issueDate: today, dueDate: today },
  });
  const classId = useWatch({ control, name: "classId" });
  const chosen = classes.find((c) => c.id === classId);

  async function onSubmit(v: z.output<typeof classInvoiceSchema>) {
    const r = await issueClassInvoicesAction(v);
    if (!r.ok) return void toast.error(applyServerErrors(r, setError, ["classId", "issueDate", "dueDate"] as const));
    const { created, skipped, totalBilled } = r.data;
    if (created === 0) toast.success(skipped > 0 ? `Everyone in this class already has this invoice (${skipped}).` : "There are no current students in this class.");
    else
      toast.success(
        `Issued ${created} ${created === 1 ? "invoice" : "invoices"} totalling ${formatMoney(totalBilled, currency)}.` +
          (skipped > 0 ? ` ${skipped} already had one.` : ""),
      );
    onDone();
  }

  if (classes.length === 0) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-slate-600">There are no classes this fee structure can be used for. Add a class in this academic year first.</p>
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onDone}>
            Close
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <FormField id="ci-class" label="Class" required error={errors.classId?.message}>
        <Select id="ci-class" aria-invalid={Boolean(errors.classId)} {...register("classId")}>
          <option value="">Choose a class</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.students} {c.students === 1 ? "student" : "students"})
            </option>
          ))}
        </Select>
      </FormField>
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField id="ci-issue" label="Issue date" required error={errors.issueDate?.message}>
          <Input id="ci-issue" type="date" {...register("issueDate")} />
        </FormField>
        <FormField id="ci-due" label="Due date" required error={errors.dueDate?.message}>
          <Input id="ci-due" type="date" {...register("dueDate")} />
        </FormField>
      </div>
      {chosen && (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
          Up to {chosen.students} {chosen.students === 1 ? "invoice" : "invoices"} of {formatMoney(total, currency)}. Students who already have this
          invoice are skipped, so it is safe to run again later.
        </p>
      )}
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button type="button" variant="secondary" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {isSubmitting ? "Issuing…" : "Issue invoices"}
        </Button>
      </div>
    </form>
  );
}
