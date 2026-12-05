import { z } from "zod";

/**
 * Validation rules for school settings and the academic calendar.
 * Shared by the browser (instant feedback) and the server (the real check: the
 * server always validates again, because anything from the browser can be faked).
 */

/**
 * An optional box. Accepts text, or null/undefined (what the browser sends after this
 * same schema has already cleaned the form), and trims it. Empty becomes null (nothing saved).
 * Accepting its own output matters: the form validates first, then the server validates again.
 */
const blankable = z
  .string()
  .nullish()
  .transform((v) => (v ?? "").trim());

const emptyToNull = (v: string) => (v === "" ? null : v);

const optionalText = (max: number, label: string) =>
  blankable.refine((v) => v.length <= max, `${label} must be ${max} characters or fewer.`).transform(emptyToNull);

export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

const optionalColor = blankable
  .refine((v) => v === "" || HEX_COLOR.test(v), "Use a colour like #1D4ED8.")
  .transform((v) => emptyToNull(v.toUpperCase()));

// ── School profile ──────────────────────────────────────────────

export const schoolProfileSchema = z.object({
  name: z.string().trim().min(2, "Enter the school's name.").max(120, "Name must be 120 characters or fewer."),
  address: optionalText(300, "Address"),
  phone: blankable
    .refine((v) => v === "" || /^\+?[0-9 ()-]{7,20}$/.test(v), "Enter a valid phone number, e.g. +233 24 123 4567.")
    .transform(emptyToNull),
  email: blankable
    .transform((v) => v.toLowerCase())
    .refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email address.")
    .transform(emptyToNull),
  description: optionalText(1000, "Description"),
});

export type SchoolProfileInput = z.input<typeof schoolProfileSchema>;

// ── Branding colours (the logo is uploaded separately) ─────────

export const brandingSchema = z.object({
  primaryColor: optionalColor,
  secondaryColor: optionalColor,
});

export type BrandingInput = z.input<typeof brandingSchema>;

// ── Preferences ─────────────────────────────────────────────────

/** Only Ghana cedis for now. More currencies need a reviewed money design first (ADR 0003). */
export const CURRENCIES = ["GHS"] as const;

export const DATE_FORMATS = ["dd/MM/yyyy", "MM/dd/yyyy", "yyyy-MM-dd", "d MMM yyyy"] as const;

export function isValidTimeZone(tz: string): boolean {
  if (!/^[A-Za-z0-9_+\-/]{1,64}$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const preferencesSchema = z.object({
  currency: z.enum(CURRENCIES, { error: "Choose a supported currency." }),
  dateFormat: z.enum(DATE_FORMATS, { error: "Choose a date format from the list." }),
  timeZone: z.string().trim().refine(isValidTimeZone, "Choose a time zone from the list."),
});

export type PreferencesInput = z.input<typeof preferencesSchema>;

// ── Academic calendar ───────────────────────────────────────────

/** A calendar date typed as YYYY-MM-DD (what a date box sends). Checks it really exists. */
export const isoDate = (label: string) =>
  z.string().refine((v) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, `Enter a valid ${label}.`);

const dateRange = {
  startDate: isoDate("start date"),
  endDate: isoDate("end date"),
};

function endAfterStart<T extends { startDate: string; endDate: string }>(v: T) {
  return v.endDate > v.startDate;
}
const endAfterStartIssue = { message: "The end date must be after the start date.", path: ["endDate"] };

export const academicYearSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a name, e.g. 2026/2027.").max(60, "Name must be 60 characters or fewer."),
    ...dateRange,
  })
  .refine(endAfterStart, endAfterStartIssue);

export type AcademicYearInput = z.input<typeof academicYearSchema>;

export const MAX_TERMS_PER_YEAR = 12;

export const academicTermSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a name, e.g. Term 1.").max(60, "Name must be 60 characters or fewer."),
    sequence: z.coerce
      .number({ error: "Enter the term's position, e.g. 1." })
      .int("Use a whole number.")
      .min(1, "Use 1 or more.")
      .max(MAX_TERMS_PER_YEAR, `Use ${MAX_TERMS_PER_YEAR} or less.`),
    ...dateRange,
  })
  .refine(endAfterStart, endAfterStartIssue);

export type AcademicTermInput = z.input<typeof academicTermSchema>;

/** Ids sent by the browser. Only their shape is checked here; ownership is checked on the server. */
export const idSchema = z.uuid();
