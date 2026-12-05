"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * A modal window for a short form (e.g. "Add term"). Built on the native <dialog>,
 * which traps focus and closes on Escape. The parent controls `open`.
 *
 * Usage:
 *   const [open, setOpen] = useState(false);
 *   <FormDialog open={open} onClose={() => setOpen(false)} title="Add term">
 *     <TermForm onDone={() => setOpen(false)} />
 *   </FormDialog>
 */
export function FormDialog({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Start typing straight away: focus the form's first box, not the close button.
      dialog.querySelector<HTMLElement>("form input, form select, form textarea")?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-xl bg-white p-0 shadow-xl backdrop:bg-slate-950/40"
    >
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
        <div className="space-y-0.5">
          <h2 id={titleId} className="font-semibold text-slate-900">
            {title}
          </h2>
          {description && <p className="text-sm text-slate-600">{description}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>
      {/* Only mount the form while open, so it starts fresh every time. */}
      <div className="px-6 py-5">{open ? children : null}</div>
    </dialog>
  );
}
