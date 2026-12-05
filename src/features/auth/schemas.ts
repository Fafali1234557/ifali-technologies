import { z } from "zod";

/**
 * Sign-in input rules. Shared by the browser (instant feedback) and the server
 * (the real check). Sign-in deliberately does not repeat the password policy:
 * it only needs to know whether the password matches.
 */
export const signInSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")),
  password: z.string().min(1, "Enter your password.").max(128, "Password is too long."),
});

export type SignInInput = z.infer<typeof signInSchema>;
