import { z } from "zod";
import { isoDate } from "@/features/settings/schemas";
import { parseMoney } from "@/lib/money";

/**
 * Validation rules for payments. Shared by the browser and the server.
 * All amounts become whole pesewas.
 */

/** One payment is at most GHS 1,000,000. */
export const MAX_PAYMENT_PESEWAS = 100_000_000;
export const MAX_ALLOCATIONS = 50;

export const PAYMENT_METHODS = ["CASH", "MOBILE_MONEY", "BANK_TRANSFER", "CHEQUE", "OTHER"] as const;
export type PaymentMethodValue = (typeof PAYMENT_METHODS)[number];
/** Methods where a reference number is required (it is what stops double entry). */
export const METHODS_NEEDING_REF: readonly PaymentMethodValue[] = ["MOBILE_MONEY", "BANK_TRANSFER", "CHEQUE"];

const toPesewas = (v: string | number) => (typeof v === "number" ? (Number.isInteger(v) ? v : null) : parseMoney(v));

/** The amount received. */
const paymentAmount = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const p = toPesewas(v);
  if (p === null || p < 1 || p > MAX_PAYMENT_PESEWAS) {
    ctx.addIssue({ code: "custom", message: "Enter an amount from 0.01 to 1,000,000.00, e.g. 500 or 500.50." });
    return z.NEVER;
  }
  return p;
});

/** How much of it goes to one invoice. Blank means nothing. */
const allocationAmount = z.union([z.string(), z.number()]).transform((v, ctx) => {
  if (typeof v === "string" && v.trim() === "") return 0;
  const p = toPesewas(v);
  if (p === null || p < 0 || p > MAX_PAYMENT_PESEWAS) {
    ctx.addIssue({ code: "custom", message: "Enter a valid amount." });
    return z.NEVER;
  }
  return p;
});

const optionalText = (max: number, label: string) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ?? "").trim())
    .refine((v) => v.length <= max, `${label} must be ${max} characters or fewer.`)
    .transform((v) => (v === "" ? null : v));

/** References are compared without spaces and in capitals: "ab 12-3" is "AB12-3". */
export const normaliseRef = (v: string) => v.replace(/\s+/g, "").toUpperCase();

export const recordPaymentSchema = z
  .object({
    studentId: z.uuid("Choose a student."),
    amount: paymentAmount,
    method: z.enum(PAYMENT_METHODS, { error: "Choose how it was paid." }),
    transactionRef: z
      .string()
      .nullish()
      .transform((v) => normaliseRef(v ?? ""))
      .refine((v) => v === "" || /^[A-Z0-9][A-Z0-9/._-]{2,39}$/.test(v), "Use 3–40 letters, digits, / . _ or -.")
      .transform((v) => (v === "" ? null : v)),
    payerName: optionalText(100, "Name"),
    note: optionalText(300, "Note"),
    paidOn: isoDate("payment date"),
    idempotencyKey: z.string().min(8).max(100),
    allocations: z
      .array(z.object({ invoiceId: z.uuid(), amount: allocationAmount }))
      .max(MAX_ALLOCATIONS)
      .transform((list) => list.filter((a) => a.amount > 0)),
  })
  .superRefine((v, ctx) => {
    if (METHODS_NEEDING_REF.includes(v.method) && !v.transactionRef) {
      ctx.addIssue({ code: "custom", path: ["transactionRef"], message: "Enter the transaction or cheque reference." });
    }
    if (v.allocations.length === 0) {
      ctx.addIssue({ code: "custom", path: ["allocations"], message: "Put the money towards at least one invoice." });
      return;
    }
    if (new Set(v.allocations.map((a) => a.invoiceId)).size !== v.allocations.length) {
      ctx.addIssue({ code: "custom", path: ["allocations"], message: "Each invoice can appear only once." });
    }
    const sum = v.allocations.reduce((s, a) => s + a.amount, 0);
    if (sum !== v.amount) {
      ctx.addIssue({ code: "custom", path: ["allocations"], message: "The amounts per invoice must add up to the amount received." });
    }
  });
export type RecordPaymentInput = z.input<typeof recordPaymentSchema>;
export type RecordPaymentOutput = z.output<typeof recordPaymentSchema>;

export const reversePaymentSchema = z.object({
  reason: z.string().trim().min(5, "Explain why (at least 5 characters).").max(200, "Keep it to 200 characters."),
});

export const formatReceiptNumber = (year: number, n: number) => `RCT-${year}-${String(n).padStart(6, "0")}`;

/**
 * Splits an amount over invoices, oldest due first (the usual rule in schools).
 * Returns pesewas per invoice id; whatever is left over (more than owed) is returned too.
 */
export function allocateOldestFirst(amount: number, invoices: { id: string; balance: number }[]) {
  let left = Math.max(0, amount);
  const split: Record<string, number> = {};
  for (const inv of invoices) {
    const take = Math.min(left, inv.balance);
    split[inv.id] = take;
    left -= take;
  }
  return { split, left };
}
