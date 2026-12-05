"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRightLeft, Pencil, School } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormDialog } from "@/components/ui/form-dialog";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { AdmissionStatus } from "@/generated/prisma/enums";
import { STATUS_ACTION_LABELS } from "@/features/students/labels";
import { studentSchema, type StudentInput } from "@/features/students/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { changeStatusAction, placeStudentAction, updateStudentAction } from "@/server/actions/students-actions";
import { classOptionLabel, type ClassOption } from "./admission-form";
import { StudentFields } from "./student-fields";

const STUDENT_FIELDS = ["firstName", "middleName", "lastName", "dateOfBirth", "gender", "address", "previousSchool", "admissionDate"] as const;

function DialogButtons({ busy, label, onCancel }: { busy: boolean; label: string; onCancel: () => void }) {
  return (
    <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
      <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
        Cancel
      </Button>
      <Button type="submit" loading={busy}>
        {busy ? "Saving…" : label}
      </Button>
    </div>
  );
}

// ── Edit details ────────────────────────────────────────────────

export function EditStudentButton({ studentId, initial }: { studentId: string; initial: StudentInput }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Pencil aria-hidden className="size-4" /> Edit details
      </Button>
      <FormDialog open={open} onClose={() => setOpen(false)} title="Edit student details">
        {open && <EditStudentForm studentId={studentId} initial={initial} onDone={() => setOpen(false)} />}
      </FormDialog>
    </>
  );
}

function EditStudentForm({ studentId, initial, onDone }: { studentId: string; initial: StudentInput; onDone: () => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<StudentInput, unknown, z.output<typeof studentSchema>>({ resolver: zodResolver(studentSchema), defaultValues: initial });

  async function onSubmit(values: z.output<typeof studentSchema>) {
    const result = await updateStudentAction(studentId, values);
    if (!result.ok) {
      toast.error(applyServerErrors(result, setError, STUDENT_FIELDS));
      return;
    }
    toast.success("Student details saved.");
    onDone();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <StudentFields register={register} errors={errors} />
      <DialogButtons busy={isSubmitting} label="Save details" onCancel={onDone} />
    </form>
  );
}

// ── Class placement ─────────────────────────────────────────────

function ClassPicker({
  value,
  onChange,
  classes,
  error,
  allowNone,
  currentClassId,
}: {
  value: string;
  onChange: (v: string) => void;
  classes: ClassOption[];
  error: string | null;
  allowNone: boolean;
  currentClassId?: string | null;
}) {
  return (
    <FormField id="place-class" label="Class" required={!allowNone} error={error ?? undefined}>
      <Select
        id="place-class"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy("place-class", { error: error ?? undefined })}
      >
        <option value="">{allowNone ? "Not yet" : "Choose a class…"}</option>
        {classes.map((c) => (
          <option key={c.id} value={c.id} disabled={c.id === currentClassId || (c.capacity !== null && c.filled >= c.capacity)}>
            {classOptionLabel(c)}
            {c.id === currentClassId ? " · current" : ""}
          </option>
        ))}
      </Select>
    </FormField>
  );
}

export function PlaceStudentButton({
  studentId,
  classes,
  currentClassId,
}: {
  studentId: string;
  classes: ClassOption[];
  currentClassId: string | null;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [classId, setClassId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    setOpen(false);
    setClassId("");
    setError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!classId) return setError("Choose a class.");
    setBusy(true);
    const r = await placeStudentAction(studentId, classId);
    setBusy(false);
    if (!r.ok) return setError(r.fieldErrors?.classId ?? r.error);
    toast.success(
      r.data.kind === "moved"
        ? `Moved from ${r.data.fromClass} to ${r.data.className}. The old class stays in the history.`
        : `Placed in ${r.data.className}.`,
    );
    close();
  }

  const moving = currentClassId !== null;
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)} disabled={classes.length === 0}>
        {moving ? <ArrowRightLeft aria-hidden className="size-4" /> : <School aria-hidden className="size-4" />}
        {moving ? "Change class" : "Place in a class"}
      </Button>
      <FormDialog
        open={open}
        onClose={close}
        title={moving ? "Change class" : "Place in a class"}
        description={moving ? "The current class is kept in the student's class history." : undefined}
      >
        <form onSubmit={submit} noValidate className="space-y-5">
          <ClassPicker value={classId} onChange={(v) => (setClassId(v), setError(null))} classes={classes} error={error} allowNone={false} currentClassId={currentClassId} />
          <DialogButtons busy={busy} label={moving ? "Change class" : "Place student"} onCancel={close} />
        </form>
      </FormDialog>
    </>
  );
}

// ── Admission status ────────────────────────────────────────────

const STATUS_CONFIRM: Record<AdmissionStatus, { title: string; description: string; tone: "danger" | "primary" }> = {
  PENDING: { title: "Reconsider this application?", description: "It goes back to the pending applications list.", tone: "primary" },
  ADMITTED: { title: "Admit this student?", description: "", tone: "primary" },
  REJECTED: {
    title: "Decline this application?",
    description: "The record is kept (marked “Not admitted”), and you can reconsider it later.",
    tone: "danger",
  },
  WITHDRAWN: {
    title: "Withdraw this student from the school?",
    description: "They are removed from their class (the class history is kept). You can re-admit them later.",
    tone: "danger",
  },
};

export function StatusActions({
  studentId,
  name,
  allowed,
  classes,
}: {
  studentId: string;
  name: string;
  allowed: AdmissionStatus[];
  classes: ClassOption[];
}) {
  const toast = useToast();
  return (
    <div className="flex flex-wrap gap-2">
      {allowed.map((status) =>
        status === "ADMITTED" ? (
          <AdmitButton key={status} studentId={studentId} name={name} classes={classes} />
        ) : (
          <ConfirmDialog
            key={status}
            trigger={(open) => (
              <Button variant="secondary" onClick={open}>
                {STATUS_ACTION_LABELS[status]}
              </Button>
            )}
            title={STATUS_CONFIRM[status].title}
            description={STATUS_CONFIRM[status].description}
            confirmLabel={STATUS_ACTION_LABELS[status]}
            tone={STATUS_CONFIRM[status].tone}
            onConfirm={async () => {
              const r = await changeStatusAction(studentId, { status, classId: "" });
              if (r.ok) toast.success(`${name}: ${STATUS_ACTION_LABELS[status].toLowerCase()} done.`);
              else toast.error(r.error);
            }}
          />
        ),
      )}
    </div>
  );
}

function AdmitButton({ studentId, name, classes }: { studentId: string; name: string; classes: ClassOption[] }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [classId, setClassId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    setOpen(false);
    setClassId("");
    setError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await changeStatusAction(studentId, { status: "ADMITTED", classId });
    setBusy(false);
    if (!r.ok) return setError(r.fieldErrors?.classId ?? r.error);
    toast.success(`${name} is admitted.`);
    close();
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>Admit</Button>
      <FormDialog open={open} onClose={close} title={`Admit ${name}?`} description="They become a current student of the school.">
        <form onSubmit={submit} noValidate className="space-y-5">
          <ClassPicker value={classId} onChange={(v) => (setClassId(v), setError(null))} classes={classes} error={error} allowNone />
          <DialogButtons busy={busy} label="Admit" onCancel={close} />
        </form>
      </FormDialog>
    </>
  );
}
