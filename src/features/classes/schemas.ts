import { z } from "zod";

/**
 * Validation rules for classes. Shared by the browser (instant feedback) and the
 * server (the real check). Each schema accepts its own output, because the form
 * validates first and the server validates the cleaned values again.
 */

export const MAX_CLASS_CAPACITY = 1000;

const blankable = z
  .string()
  .nullish()
  .transform((v) => (v ?? "").trim());

const optionalText = (max: number, label: string) =>
  blankable
    .refine((v) => v.length <= max, `${label} must be ${max} characters or fewer.`)
    .transform((v) => (v === "" ? null : v));

/** Optional whole number. The form sends text ("", "40"); the cleaned value is a number or null. */
const optionalCapacity = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (v === null || v === undefined) return null;
    const text = String(v).trim();
    if (text === "") return null;
    const n = Number(text);
    if (!Number.isInteger(n) || n < 1 || n > MAX_CLASS_CAPACITY) {
      ctx.addIssue({ code: "custom", message: `Use a whole number from 1 to ${MAX_CLASS_CAPACITY}, or leave it empty.` });
      return z.NEVER;
    }
    return n;
  });

const classFields = {
  name: z.string().trim().min(1, "Enter the class name, e.g. Basic 4 Gold.").max(60, "Name must be 60 characters or fewer."),
  level: optionalText(40, "Level"),
  section: optionalText(40, "Section"),
  capacity: optionalCapacity,
};

/** Creating a class: it belongs to one academic year, chosen once. */
export const createClassSchema = z.object({
  academicYearId: z.uuid("Choose an academic year."),
  ...classFields,
});

/** Editing a class: the year stays the same (later, students and fees hang off it). */
export const updateClassSchema = z.object(classFields);

export type CreateClassInput = z.input<typeof createClassSchema>;
export type UpdateClassInput = z.input<typeof updateClassSchema>;

export const assignTeacherSchema = z.object({
  membershipId: z.uuid("Choose a teacher."),
  isClassTeacher: z.boolean().default(false),
});

export type AssignTeacherInput = z.input<typeof assignTeacherSchema>;
