"use client";

import { TriangleAlert } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "./button";

/**
 * "Are you sure?" dialog for destructive or important actions.
 * Built on the browser's native <dialog>, which handles focus trapping and the Escape key.
 *
 * Usage:
 *   <ConfirmDialog
 *     trigger={(open) => <Button variant="danger" onClick={open}>Archive class</Button>}
 *     title="Archive this class?" description="Students keep their history."
 *     confirmLabel="Archive" tone="danger" onConfirm={async () => { await archive(); }} />
 */
export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
  onConfirm,
}: {
  trigger: (open: () => void) => ReactNode;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  onConfirm: () => Promise<void> | void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Keep the native <dialog> in step with React state.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  const open = () => {
    setError(null);
    setIsOpen(true);
  };
  const close = () => setIsOpen(false);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      close();
    } catch {
      setError("That didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {trigger(open)}
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        onClose={() => setIsOpen(false)}
        onCancel={(event) => {
          // Escape closes the dialog, except while the action is running.
          if (busy) event.preventDefault();
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl bg-white p-0 shadow-xl backdrop:bg-slate-950/40"
      >
        <div className="flex gap-4 p-6">
          {tone === "danger" && (
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-100">
              <TriangleAlert aria-hidden className="size-5 text-red-600" />
            </div>
          )}
          <div className="space-y-2">
            <h2 id={titleId} className="font-semibold text-slate-900">
              {title}
            </h2>
            {description && <div className="text-sm text-slate-600">{description}</div>}
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
          </div>
        </div>
        <div className="flex justify-end gap-2 rounded-b-xl bg-slate-50 px-6 py-3">
          <Button variant="secondary" onClick={close} disabled={busy} autoFocus>
            {cancelLabel}
          </Button>
          <Button variant={tone} onClick={confirm} loading={busy}>
            {confirmLabel}
          </Button>
        </div>
      </dialog>
    </>
  );
}
