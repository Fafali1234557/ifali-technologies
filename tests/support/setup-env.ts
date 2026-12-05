import { applyTestDatabaseEnv } from "./test-env";

// Runs before every test file, before any app module is imported.
applyTestDatabaseEnv();

// Tests must never send real email, even when a developer's .env has a Resend key:
// with no key, emails go to the in-memory ConsoleEmailSender outbox instead.
process.env.RESEND_API_KEY = "";
