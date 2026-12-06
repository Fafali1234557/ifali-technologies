import { z } from "zod";
import { emailSchema } from "@/features/users/schemas";

/**
 * Validation rules for the IFALI platform area (setting up and managing schools).
 * Shared by the browser and the server; the server always checks again.
 */

export const createSchoolSchema = z.object({
  schoolName: z.string().trim().min(3, "Enter the school's name.").max(120, "Name must be 120 characters or fewer."),
  adminEmail: emailSchema,
});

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
