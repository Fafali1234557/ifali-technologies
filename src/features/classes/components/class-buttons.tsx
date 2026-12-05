"use client";

import { Archive, Pencil, Plus, RotateCcw, Star, UserMinus, UserPlus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormDialog } from "@/components/ui/form-dialog";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  archiveClassAction,
  assignTeacherAction,
  removeTeacherAction,
  restoreClassAction,
  setClassTeacherAction,
} from "@/server/actions/classes-actions";
import { ClassForm } from "./class-form";

type YearOption = { id: string; name: string };

export function AddClassButton({ years, defaultYearId }: { years: YearOption[]; defaultYearId: string | null }) {
  const [open, setOpen] = useState(false);
  const ordered = defaultYearId ? [...years.filter((y) => y.id === defaultYearId), ...years.filter((y) => y.id !== defaultYearId)] : years;
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus aria-hidden className="size-4" /> Add class
      </Button>
      <FormDialog open={open} onClose={() => setOpen(false)} title="Add class">
        {open && <ClassForm years={ordered} onDone={() => setOpen(false)} />}
      </FormDialog>
    </>
  );
}

export function EditClassButton({
  classId,
  year,
  initial,
}: {
  classId: string;
  year: YearOption;
  initial: { name: string; level: string | null; section: string | null; capacity: number | null };
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Pencil aria-hidden className="size-4" /> Edit
      </Button>
      <FormDialog open={open} onClose={() => setOpen(false)} title="Edit class">
        {open && (
          <ClassForm
            classId={classId}
            years={[year]}
            initial={{
              academicYearId: year.id,
              name: initial.name,
              level: initial.level ?? "",
              section: initial.section ?? "",
              capacity: initial.capacity === null ? "" : String(initial.capacity),
            }}
            onDone={() => setOpen(false)}
          />
        )}
      </FormDialog>
    </>
  );
}

export function ArchiveClassButton({ classId, name, archived }: { classId: string; name: string; archived: boolean }) {
  const toast = useToast();
  if (archived) {
    return (
      <ConfirmDialog
        trigger={(open) => (
          <Button variant="secondary" onClick={open}>
            <RotateCcw aria-hidden className="size-4" /> Restore
          </Button>
        )}
        title={`Restore ${name}?`}
        description="The class will show in everyday lists again, and its teachers will see it."
        confirmLabel="Restore"
        tone="primary"
        onConfirm={async () => {
          const r = await restoreClassAction(classId);
          if (r.ok) toast.success(`${name} restored.`);
          else toast.error(r.error);
        }}
      />
    );
  }
  return (
    <ConfirmDialog
      trigger={(open) => (
        <Button variant="secondary" onClick={open}>
          <Archive aria-hidden className="size-4" /> Archive
        </Button>
      )}
      title={`Archive ${name}?`}
      description="It disappears from everyday lists and from its teachers' view. Nothing is deleted, and you can restore it at any time."
      confirmLabel="Archive"
      onConfirm={async () => {
        const r = await archiveClassAction(classId);
        if (r.ok) toast.success(`${name} archived.`);
        else toast.error(r.error);
      }}
    />
  );
}

export function AssignTeacherButton({
  classId,
  options,
}: {
  classId: string;
  options: { membershipId: string; name: string; email: string }[];
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [membershipId, setMembershipId] = useState("");
  const [isClassTeacher, setIsClassTeacher] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    setOpen(false);
    setMembershipId("");
    setIsClassTeacher(false);
    setError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!membershipId) {
      setError("Choose a teacher.");
      return;
    }
    setBusy(true);
    const r = await assignTeacherAction(classId, { membershipId, isClassTeacher });
    setBusy(false);
    if (!r.ok) {
      setError(r.fieldErrors?.membershipId ?? r.error);
      return;
    }
    toast.success("Teacher assigned.");
    close();
  }

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)} disabled={options.length === 0}>
        <UserPlus aria-hidden className="size-4" /> Assign teacher
      </Button>
      <FormDialog
        open={open}
        onClose={close}
        title="Assign a teacher"
        description="Assigned teachers can see this class and, later, its students."
      >
        <form onSubmit={submit} noValidate className="space-y-5">
          <FormField id="assign-teacher" label="Teacher" required error={error ?? undefined}>
            <Select
              id="assign-teacher"
              value={membershipId}
              onChange={(e) => {
                setMembershipId(e.target.value);
                setError(null);
              }}
              aria-invalid={Boolean(error)}
              aria-describedby={describedBy("assign-teacher", { error: error ?? undefined })}
            >
              <option value="">Choose a teacher…</option>
              {options.map((o) => (
                <option key={o.membershipId} value={o.membershipId}>
                  {o.name} ({o.email})
                </option>
              ))}
            </Select>
          </FormField>
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="mt-0.5 size-4 rounded border-slate-300"
              checked={isClassTeacher}
              onChange={(e) => setIsClassTeacher(e.target.checked)}
            />
            <span>
              Make them the <strong>class teacher</strong> (form master). This replaces the current class teacher, if any.
            </span>
          </label>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <Button type="button" variant="secondary" onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {busy ? "Saving…" : "Assign"}
            </Button>
          </div>
        </form>
      </FormDialog>
    </>
  );
}

export function TeacherRowActions({
  classId,
  membershipId,
  name,
  isClassTeacher,
  archived,
}: {
  classId: string;
  membershipId: string;
  name: string;
  isClassTeacher: boolean;
  archived: boolean;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function toggleClassTeacher() {
    setBusy(true);
    const r = await setClassTeacherAction(classId, isClassTeacher ? null : membershipId);
    setBusy(false);
    if (r.ok) toast.success(isClassTeacher ? `${name} is no longer the class teacher.` : `${name} is now the class teacher.`);
    else toast.error(r.error);
  }

  return (
    <div className="flex justify-end gap-1">
      {!archived && (
        <Button size="sm" variant="ghost" loading={busy} onClick={toggleClassTeacher}>
          <Star aria-hidden className="size-4" /> {isClassTeacher ? "Unset class teacher" : "Make class teacher"}
        </Button>
      )}
      <ConfirmDialog
        trigger={(open) => (
          <Button size="sm" variant="ghost" onClick={open} disabled={busy}>
            <UserMinus aria-hidden className="size-4" /> Remove
          </Button>
        )}
        title={`Remove ${name} from this class?`}
        description="They will no longer see this class. You can assign them again later."
        confirmLabel="Remove"
        onConfirm={async () => {
          const r = await removeTeacherAction(classId, membershipId);
          if (r.ok) toast.success(`${name} removed from the class.`);
          else toast.error(r.error);
        }}
      />
    </div>
  );
}
