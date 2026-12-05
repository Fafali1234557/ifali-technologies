import "server-only";
import { z } from "zod";

/**
 * Server-side environment settings, checked once at startup.
 *
 * If a required value is missing or too weak, the app refuses to start with a clear
 * message, instead of failing later in a confusing way. None of these values are ever
 * sent to the browser (only variables starting with NEXT_PUBLIC_ can be, and we have none).
 */
const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .refine((v) => v.startsWith("postgresql://") || v.startsWith("postgres://"), {
      message: "DATABASE_URL must be a PostgreSQL connection string",
    }),
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters of random text"),
  BETTER_AUTH_URL: z.url("BETTER_AUTH_URL must be a full URL, e.g. http://localhost:3000"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | undefined;

export function getServerEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    // The message names the settings but never prints their values.
    throw new Error(`Invalid server environment settings:\n${problems}\nSee .env.example.`);
  }
  cached = parsed.data;
  return cached;
}
