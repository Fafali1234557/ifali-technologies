import { z } from "zod";

/**
 * Validation rules for invitations and accounts. Shared by the browser and the
 * server; the server always checks again.
 */

export const INVITABLE_ROLES = ["SCHOOL_ADMIN", "TEACHER", "ACCOUNTANT", "PARENT"] as const;

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.").max(254));

export const inviteSchema = z.object({
  email: emailSchema,
  role: z.enum(INVITABLE_ROLES, { error: "Choose a role." }),
});

export type InviteInput = z.input<typeof inviteSchema>;

/** Same limits as the sign-in system (src/server/auth/auth.ts). */
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`)
  .max(PASSWORD_MAX, `Use at most ${PASSWORD_MAX} characters.`);

const passwordPair = {
  password: newPasswordSchema,
  confirmPassword: z.string(),
};

const passwordsMatch = {
  check: (v: { password: string; confirmPassword: string }) => v.password === v.confirmPassword,
  issue: { message: "The two passwords do not match.", path: ["confirmPassword"] },
};

export const acceptInviteSchema = z
  .object({
    name: z.string().trim().min(2, "Enter your full name.").max(120, "Name must be 120 characters or fewer."),
    ...passwordPair,
  })
  .refine(passwordsMatch.check, passwordsMatch.issue);

export type AcceptInviteInput = z.input<typeof acceptInviteSchema>;

export const resetPasswordSchema = z.object(passwordPair).refine(passwordsMatch.check, passwordsMatch.issue);

export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });

export type ForgotPasswordInput = z.input<typeof forgotPasswordSchema>;

/** A secret link token: 43 base64url characters (32 random bytes). Anything else is refused early. */
export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
