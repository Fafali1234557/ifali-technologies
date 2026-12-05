import { z } from "zod";
import { isoDate } from "@/features/settings/schemas";

/**
 * Validation rules for students, admissions and guardians. Shared by the browser
 * (instant feedback) and the server (the real check). Each schema accepts its own
 * output, because the form validates first and the server validates again.
 *
 * Only what the school needs is collected (data minimisation, Ghana's Data
 * Protection Act principles). Medical details and photos are deliberately not here.
 */

export const GENDERS = ["MALE", "FEMALE"] as const;
export const ADMISSION_STATUSES = ["PENDING", "ADMITTED", "REJECTED", "WITHDRAWN"] as const;
export type AdmissionStatusValue = (typeof ADMISSION_STATUSES)[number];

/** Which status changes are allowed, from -> to. */
export const STATUS_CHANGES: Record<AdmissionStatusValue, readonly AdmissionStatusValue[]> = {
  PENDING: ["ADMITTED", "REJECTED"],
  REJECTED: ["PENDING"],
  ADMITTED: ["WITHDRAWN"],
  WITHDRAWN: ["ADMITTED"],
};

const blankable = z
  .string()
  .nullish()
  .transform((v) => (v ?? "").trim());

const optionalText = (max: number, label: string) =>
  blankable
    .refine((v) => v.length <= max, `${label} must be ${max} characters or fewer.`)
    .transform((v) => (v === "" ? null : v));

const requiredText = (max: number, missing: string, label: string) =>
  z.string().trim().min(1, missing).max(max, `${label} must be ${max} characters or fewer.`);

export const PHONE = /^\+?[0-9 ()-]{7,20}$/;

// ── Student ─────────────────────────────────────────────────────

export const studentFields = {
  firstName: requiredText(60, "Enter the first name.", "First name"),
  middleName: optionalText(60, "Middle name"),
  lastName: requiredText(60, "Enter the last name (surname).", "Last name"),
  dateOfBirth: isoDate("date of birth"),
  gender: z
    .enum([...GENDERS, ""])
    .nullish()
    .transform((v) => (v ? v : null)),
  address: optionalText(300, "Address"),
  previousSchool: optionalText(120, "Previous school"),
  admissionDate: isoDate("admission date"),
};

const birthBeforeAdmission = <T extends { dateOfBirth: string; admissionDate: string }>(v: T) =>
  v.dateOfBirth >= "1900-01-01" && v.dateOfBirth < v.admissionDate;
const birthIssue = { message: "The date of birth must be before the admission date.", path: ["dateOfBirth"] };

export const studentSchema = z.object(studentFields).refine(birthBeforeAdmission, birthIssue);
export type StudentInput = z.input<typeof studentSchema>;

// ── Guardian ────────────────────────────────────────────────────

export const guardianFields = {
  fullName: requiredText(120, "Enter the guardian's full name.", "Name"),
  /** Stored without spaces, dashes or brackets (e.g. +233241234567), so searching by phone works however it was typed. */
  phone: z
    .string()
    .trim()
    .regex(PHONE, "Enter a valid phone number, e.g. +233 24 123 4567.")
    .transform((v) => v.replace(/[\s()-]/g, "")),
  email: blankable
    .transform((v) => v.toLowerCase())
    .refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email address.")
    .transform((v) => (v === "" ? null : v)),
  address: optionalText(300, "Address"),
  occupation: optionalText(80, "Occupation"),
};

export const linkFields = {
  relationship: requiredText(40, "Enter how they are related, e.g. Mother.", "Relationship"),
  isPrimaryContact: z.boolean().default(false),
  isEmergencyContact: z.boolean().default(false),
};

export const guardianSchema = z.object(guardianFields);
export type GuardianInput = z.input<typeof guardianSchema>;

/** Adding a guardian to a student: either a new person, or one already on file (a sibling's parent). */
export const addGuardianSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("new"), ...guardianFields, ...linkFields }),
  z.object({ mode: z.literal("existing"), guardianId: z.uuid("Choose a guardian."), ...linkFields }),
]);
export type AddGuardianInput = z.input<typeof addGuardianSchema>;

export const guardianLinkSchema = z.object(linkFields);
export type GuardianLinkInput = z.input<typeof guardianLinkSchema>;

// ── New admission (student + first guardian) ────────────────────

export const admissionSchema = z
  .object({
    ...studentFields,
    guardian: z.object({ ...guardianFields, relationship: linkFields.relationship }),
    /** Admit straight away (skipping the PENDING step), optionally placing the student in a class. */
    admitNow: z.boolean().default(false),
    classId: blankable.transform((v) => (v === "" ? null : v)).refine((v) => v === null || z.uuid().safeParse(v).success, "Choose a class."),
  })
  .refine(birthBeforeAdmission, birthIssue)
  .refine((v) => v.admitNow || v.classId === null, { message: "Only admitted students can be placed in a class.", path: ["classId"] });
export type AdmissionInput = z.input<typeof admissionSchema>;

export const statusChangeSchema = z.object({
  status: z.enum(ADMISSION_STATUSES),
  /** Optional class when admitting. */
  classId: blankable.transform((v) => (v === "" ? null : v)).refine((v) => v === null || z.uuid().safeParse(v).success, "Choose a class."),
});
export type StatusChangeInput = z.input<typeof statusChangeSchema>;

export const ADMISSION_NUMBER_PREFIX = "ADM";

/** e.g. formatAdmissionNumber(2026, 7) === "ADM-2026-0007". */
export function formatAdmissionNumber(year: number, n: number): string {
  return `${ADMISSION_NUMBER_PREFIX}-${year}-${String(n).padStart(4, "0")}`;
}
