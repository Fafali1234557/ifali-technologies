"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { CURRENCIES, DATE_FORMATS, preferencesSchema, type PreferencesInput } from "@/features/settings/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { savePreferencesAction } from "@/server/actions/settings-actions";

const FIELDS = ["currency", "dateFormat", "timeZone"] as const;

const CURRENCY_LABELS: Record<(typeof CURRENCIES)[number], string> = { GHS: "Ghana cedi (GH₵)" };

/** 5 December 2026 written in each format, so the choice is easy to understand. */
const DATE_EXAMPLES: Record<(typeof DATE_FORMATS)[number], string> = {
  "dd/MM/yyyy": "05/12/2026",
  "MM/dd/yyyy": "12/05/2026",
  "yyyy-MM-dd": "2026-12-05",
  "d MMM yyyy": "5 Dec 2026",
};

export function PreferencesForm({ initial, timeZones }: { initial: PreferencesInput; timeZones: string[] }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<PreferencesInput, unknown, z.output<typeof preferencesSchema>>({
    resolver: zodResolver(preferencesSchema),
    defaultValues: initial,
  });

  async function onSubmit(values: z.output<typeof preferencesSchema>) {
    const result = await savePreferencesAction(values);
    if (!result.ok) {
      toast.error(applyServerErrors(result, setError, FIELDS));
      return;
    }
    reset(values);
    toast.success("Preferences saved.");
  }

  const zones = timeZones.includes(initial.timeZone) ? timeZones : [initial.timeZone, ...timeZones];
  const currencyHint = "More currencies will be added later.";

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-3">
        <FormField id="currency" label="Currency" hint={currencyHint} error={errors.currency?.message}>
          <Select id="currency" aria-describedby={describedBy("currency", { hint: currencyHint, error: errors.currency?.message })} {...register("currency")}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {CURRENCY_LABELS[c]}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="dateFormat" label="Date format" error={errors.dateFormat?.message}>
          <Select id="dateFormat" aria-describedby={describedBy("dateFormat", { error: errors.dateFormat?.message })} {...register("dateFormat")}>
            {DATE_FORMATS.map((f) => (
              <option key={f} value={f}>
                {DATE_EXAMPLES[f]}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="timeZone" label="Time zone" error={errors.timeZone?.message}>
          <Select id="timeZone" aria-describedby={describedBy("timeZone", { error: errors.timeZone?.message })} {...register("timeZone")}>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replaceAll("_", " ")}
              </option>
            ))}
          </Select>
        </FormField>
      </div>
      <div className="flex justify-end">
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          {isSubmitting ? "Saving…" : "Save preferences"}
        </Button>
      </div>
    </form>
  );
}
