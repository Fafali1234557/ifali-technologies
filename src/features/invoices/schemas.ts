import { z } from "zod";
import { isoDate } from "@/features/settings/schemas";
import { moneyAmount, optionalId } from "@/features/fees/schemas";

/**
 * Validation rules for invoices. Shared by the browser and the server.
 */

export const MAX_INVOICE_ITEMS = 30;

export const invoiceLineSchema = z.object({
  feeCategoryId: optionalId,
  description: z.string().trim().min(1, "Describe this charge.").max(120, "Keep it to 120 characters."),
  amount: moneyAmount,
});

/**
 * A discount: a fixed amount (pesewas) or a percentage of the charges.
 * "none" means no discount.
 */
export const discountSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none") }),
  z.object({
    type: z.literal("amount"),
    amount: moneyAmount,
    reason: z.string().trim().min(1, "Give a reason, e.g. Sibling discount.").max(80),
  }),
  z.object({
    type: z.literal("percent"),
    percent: z.coerce
      .number({ error: "Enter a percentage." })
      .gt(0, "Use more than 0%.")
      .max(100, "Use 100% or less.")
      .refine((v) => Math.round(v * 100) === v * 100, "Use at most 2 decimal places."),
    reason: z.string().trim().min(1, "Give a reason, e.g. Staff child.").max(80),
  }),
]);
export type DiscountInput = z.input<typeof discountSchema>;

const dates = {
  issueDate: isoDate("issue date"),
  dueDate: isoDate("due date"),
};
const dueAfterIssue = <T extends { issueDate: string; dueDate: string }>(v: T) => v.dueDate >= v.issueDate;
const dueIssue = { message: "The due date can't be before the issue date.", path: ["dueDate"] };

/** One invoice for one student: from a fee structure, or with lines typed in. */
export const createInvoiceSchema = z
  .object({
    studentId: z.uuid("Choose a student."),
    feeStructureId: optionalId,
    title: z.string().trim().min(1, "Give the invoice a title, e.g. Term 1 fees.").max(100),
    lines: z.array(invoiceLineSchema).max(MAX_INVOICE_ITEMS, `At most ${MAX_INVOICE_ITEMS} lines.`),
    discount: discountSchema,
    ...dates,
  })
  .refine(dueAfterIssue, dueIssue)
  .refine((v) => v.feeStructureId !== null || v.lines.length > 0, { message: "Add at least one charge.", path: ["lines"] });
export type CreateInvoiceInput = z.input<typeof createInvoiceSchema>;

/** Invoice every current student of a class from one fee structure. */
export const classInvoiceSchema = z
  .object({
    feeStructureId: z.uuid("Choose a fee structure."),
    classId: z.uuid("Choose a class."),
    ...dates,
  })
  .refine(dueAfterIssue, dueIssue);
export type ClassInvoiceInput = z.input<typeof classInvoiceSchema>;

export const voidInvoiceSchema = z.object({
  reason: z.string().trim().min(5, "Explain why (at least 5 characters).").max(200),
});
