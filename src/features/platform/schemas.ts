import { z } from "zod";
import { emailSchema } from "@/features/users/schemas";
import { parseMoney } from "@/lib/money";

/**
 * Validation rules for the IFALI platform area (setting up and managing schools).
 * Shared by the browser and the server; the server always checks again.
 */

const planId = z.uuid("Choose a plan.");

export const DEFAULT_TRIAL_DAYS = 30;
const trialDays = z.coerce.number({ error: "Enter a number of days." }).int("Use whole days.").min(1, "At least 1 day.").max(90, "At most 90 days.");

export const createSchoolSchema = z.object({
  schoolName: z.string().trim().min(3, "Enter the school's name.").max(120, "Name must be 120 characters or fewer."),
  adminEmail: emailSchema,
  planId,
  trialDays,
});

/** Largest plan price: GHS 10,000,000.00 (the database checks the same). */
export const MAX_PLAN_PRICE = 1_000_000_000;

/** A price typed as "1,500" or "1500.50", or already in pesewas. Free (0) is allowed. */
const planPrice = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const pesewas = typeof v === "number" ? (Number.isInteger(v) ? v : null) : parseMoney(v);
  if (pesewas === null || pesewas < 0 || pesewas > MAX_PLAN_PRICE) {
    ctx.addIssue({
      code: "custom",
      message: "Enter a price such as 1500 or 1500.50 (0 for free).",
    });
    return z.NEVER;
  }
  return pesewas;
});

export const planSchema = z.object({
  name: z.string().trim().min(2, "Enter a name.").max(60, "Use at most 60 characters."),
  description: z
    .string()
    .trim()
    .max(300, "Use at most 300 characters.")
    .nullable()
    .transform((v) => v || null),
  studentLimit: z.coerce.number({ error: "Enter a number." }).int("Use a whole number.").min(1, "At least 1.").max(100_000, "At most 100,000."),
  price: planPrice,
  periodMonths: z.coerce.number({ error: "Enter a number." }).int("Use whole months.").min(1, "At least 1 month.").max(24, "At most 24 months."),
});

export type PlanInput = z.input<typeof planSchema>;
export type PlanOutput = z.output<typeof planSchema>;

export const startSubscriptionSchema = z.object({ planId, trialDays });
export type StartSubscriptionInput = z.input<typeof startSubscriptionSchema>;

export const changePlanSchema = z.object({ planId });
export type ChangePlanInput = z.input<typeof changePlanSchema>;

export const extendSubscriptionSchema = z.object({
  days: z.coerce.number({ error: "Enter a number of days." }).int("Use whole days.").min(1, "At least 1 day.").max(366, "At most 366 days."),
  reason: z.string().trim().min(5, "Say briefly why (at least 5 characters).").max(300, "Use at most 300 characters."),
});
export type ExtendSubscriptionInput = z.input<typeof extendSubscriptionSchema>;

export type CreateSchoolInput = z.input<typeof createSchoolSchema>;

export const suspendSchoolSchema = z.object({
  reason: z.string().trim().min(5, "Say briefly why (at least 5 characters).").max(500, "Use at most 500 characters."),
});

export type SuspendSchoolInput = z.input<typeof suspendSchoolSchema>;

/** "Bright Future Academy, Accra!" -> "bright-future-academy-accra". Internal only, never used for access. */
export function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
  return slug || "school";
}
