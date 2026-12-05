"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Search, UserMinus, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm, type FieldErrors, type UseFormRegister } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormDialog } from "@/components/ui/form-dialog";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { applyServerErrors } from "@/lib/form-errors";
import { guardianFields, linkFields } from "@/features/students/schemas";
import {
  addGuardianAction,
  removeGuardianLinkAction,
  searchGuardiansAction,
  updateGuardianAction,
  updateGuardianLinkAction,
} from "@/server/actions/students-actions";

/** The guardian's details + how they relate to this student, edited together in one form. */
const guardianFormSchema = z.object({ ...guardianFields, ...linkFields });
type GuardianFormInput = z.input<typeof guardianFormSchema>;
type GuardianFormOutput = z.output<typeof guardianFormSchema>;
const FIELDS = ["fullName", "phone", "email", "address", "occupation", "relationship", "isPrimaryContact", "isEmergencyContact"] as const;

const EMPTY: GuardianFormInput = {
  fullName: "",
  phone: "",
  email: "",
  address: "",
  occupation: "",
  relationship: "",
  isPrimaryContact: false,
  isEmergencyContact: false,
};

function TextField({
  name,
  label,
  register,
  errors,
  required,
  hint,
  type,
  placeholder,
}: {
  name: "fullName" | "phone" | "email" | "address" | "occupation" | "relationship";
  label: string;
  register: UseFormRegister<GuardianFormInput>;
  errors: FieldErrors<GuardianFormInput>;
  required?: boolean;
  hint?: string;
  type?: string;
  placeholder?: string;
}) {
  const id = `g-${name}`;
  const error = errors[name]?.message;
  return (
    <FormField id={id} label={label} required={required} hint={hint} error={error}>
      <Input id={id} type={type} placeholder={placeholder} aria-invalid={Boolean(error)} aria-describedby={describedBy(id, { hint, error })} {...register(name)} />
    </FormField>
  );
}

function LinkCheckboxes({ register, primaryLocked }: { register: UseFormRegister<GuardianFormInput>; primaryLocked?: boolean }) {
  return (
    <div className="space-y-2 text-sm text-slate-700">
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5 size-4 rounded border-slate-300" disabled={primaryLocked} {...register("isPrimaryContact")} />
        <span>
          <strong>Primary contact</strong> — the first person the school calls.
          {primaryLocked && <span className="text-slate-500"> To change this, make another guardian primary.</span>}
        </span>
      </label>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5 size-4 rounded border-slate-300" {...register("isEmergencyContact")} />
        <span>
          <strong>Emergency contact</strong>
        </span>
      </label>
    </div>
  );
}

function Buttons({ busy, label, onCancel }: { busy: boolean; label: string; onCancel: () => void }) {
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

// ── Add ─────────────────────────────────────────────────────────

export function AddGuardianButton({ studentId }: { studentId: string }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"new" | "existing">("new");
  const close = () => {
    setOpen(false);
    setMode("new");
  };
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <UserPlus aria-hidden className="size-4" /> Add guardian
      </Button>
      <FormDialog open={open} onClose={close} title="Add a parent or guardian">
        {open && (
          <div className="space-y-5">
            <div role="tablist" aria-label="Who to add" className="inline-flex rounded-lg border border-slate-200 p-0.5">
              {(["new", "existing"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => setMode(m)}
                  className={cn("rounded-md px-3 py-1.5 text-sm font-medium", mode === m ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-50")}
                >
                  {m === "new" ? "New person" : "Already on file (e.g. a sibling's parent)"}
                </button>
              ))}
            </div>
            {mode === "new" ? <NewGuardianForm studentId={studentId} onDone={close} /> : <ExistingGuardianForm studentId={studentId} onDone={close} />}
          </div>
        )}
      </FormDialog>
    </>
  );
}

function NewGuardianForm({ studentId, onDone }: { studentId: string; onDone: () => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<GuardianFormInput, unknown, GuardianFormOutput>({ resolver: zodResolver(guardianFormSchema), defaultValues: EMPTY });

  async function onSubmit(values: GuardianFormOutput) {
    const r = await addGuardianAction(studentId, { mode: "new", ...values });
    if (!r.ok) return void toast.error(applyServerErrors(r, setError, FIELDS));
    toast.success("Guardian added.");
    onDone();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField name="fullName" label="Full name" required register={register} errors={errors} />
        <TextField name="relationship" label="Relationship" required placeholder="Mother, Uncle…" register={register} errors={errors} />
        <TextField name="phone" label="Phone number" required type="tel" register={register} errors={errors} />
        <TextField name="email" label="Email" type="email" hint="Optional." register={register} errors={errors} />
        <TextField name="address" label="Address" hint="Optional." register={register} errors={errors} />
        <TextField name="occupation" label="Occupation" hint="Optional." register={register} errors={errors} />
      </div>
      <LinkCheckboxes register={register} />
      <Buttons busy={isSubmitting} label="Add guardian" onCancel={onDone} />
    </form>
  );
}

type Found = { id: string; fullName: string; phone: string; children: string[] };

function ExistingGuardianForm({ studentId, onDone }: { studentId: string; onDone: () => void }) {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Found[]>([]);
  const [picked, setPicked] = useState<Found | null>(null);
  const [relationship, setRelationship] = useState("");
  const [isPrimaryContact, setPrimary] = useState(false);
  const [isEmergencyContact, setEmergency] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (q.trim().length < 2) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      const r = await searchGuardiansAction(q);
      if (!cancelled && r.ok) setResults(r.data);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!picked) return setError("Choose a guardian from the list.");
    if (!relationship.trim()) return setError("Enter how they are related, e.g. Mother.");
    setBusy(true);
    const r = await addGuardianAction(studentId, { mode: "existing", guardianId: picked.id, relationship, isPrimaryContact, isEmergencyContact });
    setBusy(false);
    if (!r.ok) return setError(r.fieldErrors?.guardianId ?? r.fieldErrors?.relationship ?? r.error);
    toast.success(`${picked.fullName} linked.`);
    onDone();
  }

  const shown = q.trim().length < 2 ? [] : results;
  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <FormField id="g-search" label="Search by name or phone" hint="Type at least 2 characters.">
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <Input id="g-search" className="pl-9" value={q} onChange={(e) => (setQ(e.target.value), setPicked(null))} autoComplete="off" />
        </div>
      </FormField>
      {shown.length > 0 && !picked && (
        <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
          {shown.map((g) => (
            <li key={g.id}>
              <button type="button" onClick={() => (setPicked(g), setError(null))} className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50">
                <span className="font-medium text-slate-900">{g.fullName}</span> <span className="text-slate-500">· {g.phone}</span>
                {g.children.length > 0 && <span className="block text-xs text-slate-500">Guardian of {g.children.join(", ")}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim().length >= 2 && shown.length === 0 && !picked && <p className="text-sm text-slate-500">No guardians found. Use “New person” instead.</p>}
      {picked && (
        <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800">
          Selected: <strong>{picked.fullName}</strong> · {picked.phone}
        </p>
      )}
      <FormField id="g-rel" label="Relationship to this student" required>
        <Input id="g-rel" placeholder="Mother, Uncle…" value={relationship} onChange={(e) => setRelationship(e.target.value)} />
      </FormField>
      <div className="space-y-2 text-sm text-slate-700">
        <label className="flex items-center gap-2">
          <input type="checkbox" className="size-4 rounded border-slate-300" checked={isPrimaryContact} onChange={(e) => setPrimary(e.target.checked)} />
          <span>
            <strong>Primary contact</strong>
          </span>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="size-4 rounded border-slate-300" checked={isEmergencyContact} onChange={(e) => setEmergency(e.target.checked)} />
          <span>
            <strong>Emergency contact</strong>
          </span>
        </label>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <Buttons busy={busy} label="Link guardian" onCancel={onDone} />
    </form>
  );
}

// ── Edit / remove ───────────────────────────────────────────────

export type GuardianRow = {
  linkId: string;
  guardianId: string;
  fullName: string;
  phone: string;
  email: string | null;
  address: string | null;
  occupation: string | null;
  relationship: string;
  isPrimaryContact: boolean;
  isEmergencyContact: boolean;
  otherChildren: { id: string; name: string }[];
};

export function GuardianRowActions({ guardian, canRemove }: { guardian: GuardianRow; canRemove: boolean }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex justify-end gap-1">
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <Pencil aria-hidden className="size-4" /> Edit
      </Button>
      {canRemove && (
        <ConfirmDialog
          trigger={(openConfirm) => (
            <Button size="sm" variant="ghost" onClick={openConfirm}>
              <UserMinus aria-hidden className="size-4" /> Remove
            </Button>
          )}
          title={`Remove ${guardian.fullName} from this student?`}
          description="Their details stay on file for any other children they are linked to. You can link them again later."
          confirmLabel="Remove"
          onConfirm={async () => {
            const r = await removeGuardianLinkAction(guardian.linkId);
            if (r.ok) toast.success(`${guardian.fullName} removed from this student.`);
            else toast.error(r.error);
          }}
        />
      )}
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Edit ${guardian.fullName}`}
        description={
          guardian.otherChildren.length > 0
            ? `Contact details are shared with their other children: ${guardian.otherChildren.map((c) => c.name).join(", ")}.`
            : undefined
        }
      >
        {open && <EditGuardianForm guardian={guardian} onDone={() => setOpen(false)} />}
      </FormDialog>
    </div>
  );
}

function EditGuardianForm({ guardian, onDone }: { guardian: GuardianRow; onDone: () => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<GuardianFormInput, unknown, GuardianFormOutput>({
    resolver: zodResolver(guardianFormSchema),
    defaultValues: {
      fullName: guardian.fullName,
      phone: guardian.phone,
      email: guardian.email ?? "",
      address: guardian.address ?? "",
      occupation: guardian.occupation ?? "",
      relationship: guardian.relationship,
      isPrimaryContact: guardian.isPrimaryContact,
      isEmergencyContact: guardian.isEmergencyContact,
    },
  });

  async function onSubmit(v: GuardianFormOutput) {
    const { relationship, isPrimaryContact, isEmergencyContact, ...details } = v;
    const a = await updateGuardianAction(guardian.guardianId, details);
    if (!a.ok) return void toast.error(applyServerErrors(a, setError, FIELDS));
    // A disabled checkbox is not submitted: keep the primary contact as it was.
    const b = await updateGuardianLinkAction(guardian.linkId, {
      relationship,
      isPrimaryContact: guardian.isPrimaryContact || isPrimaryContact,
      isEmergencyContact,
    });
    if (!b.ok) return void toast.error(applyServerErrors(b, setError, FIELDS));
    toast.success("Guardian saved.");
    onDone();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField name="fullName" label="Full name" required register={register} errors={errors} />
        <TextField name="relationship" label="Relationship to this student" required register={register} errors={errors} />
        <TextField name="phone" label="Phone number" required type="tel" register={register} errors={errors} />
        <TextField name="email" label="Email" type="email" hint="Optional." register={register} errors={errors} />
        <TextField name="address" label="Address" hint="Optional." register={register} errors={errors} />
        <TextField name="occupation" label="Occupation" hint="Optional." register={register} errors={errors} />
      </div>
      <LinkCheckboxes register={register} primaryLocked={guardian.isPrimaryContact} />
      <Buttons busy={isSubmitting} label="Save guardian" onCancel={onDone} />
    </form>
  );
}
