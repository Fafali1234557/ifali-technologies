import { z } from "zod";
import { MAX_LINE_PESEWAS, parseMoney } from "@/lib/money";

/**
 * Validation rules for fee categories and fee structures. Shared by the browser and the
 * server; each schema accepts its own output (the server re-checks what the form cleaned).
 */

const blankable = z
  .string()
  .nullish()
  .transform((v) => (v ?? "").trim());

/** An optional uuid (blank = none). */
export const optionalId = blankable
  .transform((v) => (v === "" ? null : v))
  .refine((v) => v === null || z.uuid().safeParse(v).success, "Choose from the list.");

/**
 * A money amount typed by a person ("1,500.50") or already converted to pesewas (150050).
 * Output: whole pesewas, from 1 to GHS 100,000.
 */
export const moneyAmount = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const pesewas = typeof v === "number" ? (Number.isInteger(v) ? v : null) : parseMoney(v);
  if (pesewas === null || pesewas < 1 || pesewas > MAX_LINE_PESEWAS) {
    ctx.addIssue({ code: "custom", message: "Enter an amount from 0.01 to 100,000.00, e.g. 1500 or 1500.50." });
    return z.NEVER;
  }
  return pesewas;
});

/** Pesewas sent back to the server are already numbers, so the form sends this shape. */
export const feeCategorySchema = z.object({
  name: z.string().trim().min(1, "Enter a name, e.g. Tuition.").max(60, "Name must be 60 characters or fewer."),
  description: blankable
    .refine((v) => v.length <= 200, "Description must be 200 characters or fewer.")
    .transform((v) => (v === "" ? null : v)),
});
export type FeeCategoryInput = z.input<typeof feeCategorySchema>;

export const MAX_STRUCTURE_ITEMS = 30;

export const feeStructureItemSchema = z.object({
  feeCategoryId: z.uuid("Choose a fee category."),
  description: z.string().trim().min(1, "Describe this fee.").max(120, "Keep it to 120 characters."),
  amount: moneyAmount,
});

export const feeStructureSchema = z.object({
  name: z.string().trim().min(1, "Enter a name, e.g. Basic 4 – Term 1.").max(80, "Name must be 80 characters or fewer."),
  academicYearId: z.uuid("Choose an academic year."),
  academicTermId: optionalId,
  classId: optionalId,
  items: z
    .array(feeStructureItemSchema)
    .min(1, "Add at least one fee.")
    .max(MAX_STRUCTURE_ITEMS, `At most ${MAX_STRUCTURE_ITEMS} fees in one structure.`),
});
export type FeeStructureInput = z.input<typeof feeStructureSchema>;
export type FeeStructureOutput = z.output<typeof feeStructureSchema>;
