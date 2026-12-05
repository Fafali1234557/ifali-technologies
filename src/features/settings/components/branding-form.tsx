"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ImageUp, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { HEX_COLOR, brandingSchema, type BrandingInput } from "@/features/settings/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { removeLogoAction, saveBrandingAction, uploadLogoAction } from "@/server/actions/settings-actions";

const ACCEPTED = "image/png,image/jpeg,image/webp";
const MAX_BYTES = 2 * 1024 * 1024;

export function LogoUploader({ schoolName, logoVersion }: { schoolName: string; logoVersion: string | null }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setError(null);
    // Quick checks for a friendly message; the server checks the real file again.
    if (!ACCEPTED.split(",").includes(file.type)) return setError("Upload a PNG, JPEG or WebP image.");
    if (file.size > MAX_BYTES) return setError("The logo must be 2 MB or smaller.");
    setBusy(true);
    try {
      const form = new FormData();
      form.set("logo", file);
      const result = await uploadLogoAction(form);
      if (!result.ok) {
        setError(result.fieldErrors?.logo ?? result.error);
        return;
      }
      toast.success("Logo updated.");
    } catch {
      setError("The upload didn't finish. Check the file size and try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
        {logoVersion ? (
          // eslint-disable-next-line @next/next/no-img-element -- private, session-checked file; not for the image optimiser
          <img src={`/api/files/logo?v=${logoVersion}`} alt={`${schoolName} logo`} className="size-full object-contain" />
        ) : (
          <span className="px-2 text-center text-xs text-slate-500">No logo yet</span>
        )}
      </div>
      <div className="space-y-2">
        <input
          ref={input}
          id="logo"
          type="file"
          accept={ACCEPTED}
          className="sr-only"
          aria-describedby="logo-hint"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" loading={busy} onClick={() => input.current?.click()}>
            <ImageUp aria-hidden className="size-4" />
            {logoVersion ? "Replace logo" : "Upload logo"}
          </Button>
          {logoVersion && (
            <ConfirmDialog
              trigger={(open) => (
                <Button type="button" variant="ghost" onClick={open} disabled={busy}>
                  <Trash2 aria-hidden className="size-4" /> Remove
                </Button>
              )}
              title="Remove the school logo?"
              description="Your school initials will be shown instead. You can upload a logo again at any time."
              confirmLabel="Remove logo"
              onConfirm={async () => {
                const result = await removeLogoAction();
                if (result.ok) toast.success("Logo removed.");
                else toast.error(result.error);
              }}
            />
          )}
        </div>
        <p id="logo-hint" className="text-xs text-slate-500">
          PNG, JPEG or WebP, up to 2 MB. Square images look best. It is resized to 512 × 512.
        </p>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

const COLOR_FIELDS = ["primaryColor", "secondaryColor"] as const;

export function BrandColorsForm({ initial }: { initial: BrandingInput }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    control,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<BrandingInput, unknown, z.output<typeof brandingSchema>>({
    resolver: zodResolver(brandingSchema),
    defaultValues: initial,
  });
  const current = useWatch({ control, name: COLOR_FIELDS });

  async function onSubmit(values: z.output<typeof brandingSchema>) {
    const result = await saveBrandingAction(values);
    if (!result.ok) {
      toast.error(applyServerErrors(result, setError, COLOR_FIELDS));
      return;
    }
    reset({ primaryColor: values.primaryColor ?? "", secondaryColor: values.secondaryColor ?? "" });
    toast.success("Brand colours saved.");
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        {COLOR_FIELDS.map((field, index) => {
          const label = field === "primaryColor" ? "Main colour" : "Accent colour";
          const hint = field === "primaryColor" ? "Used for the logo badge and highlights." : "Optional second colour.";
          const error = errors[field]?.message;
          const value = current[index] ?? "";
          return (
            <FormField key={field} id={field} label={label} hint={hint} error={error}>
              <div className="flex gap-2">
                <input
                  type="color"
                  aria-label={`${label} picker`}
                  value={HEX_COLOR.test(value) ? value.toLowerCase() : "#1d4ed8"}
                  onChange={(event) => setValue(field, event.target.value.toUpperCase(), { shouldDirty: true, shouldValidate: true })}
                  className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white p-1"
                />
                <Input
                  id={field}
                  placeholder="#1D4ED8"
                  maxLength={7}
                  className="font-mono uppercase"
                  aria-invalid={Boolean(error)}
                  aria-describedby={describedBy(field, { hint, error })}
                  {...register(field)}
                />
              </div>
            </FormField>
          );
        })}
      </div>
      <div className="flex justify-end">
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          {isSubmitting ? "Saving…" : "Save colours"}
        </Button>
      </div>
    </form>
  );
}
