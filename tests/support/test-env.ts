import { config } from "dotenv";

/**
 * Loads .env, then points DATABASE_URL at the TEST database so tests can never
 * touch development data. Refuses to continue if the test database looks wrong.
 */
export function applyTestDatabaseEnv(): string {
  config({ quiet: true });
  const testUrl = process.env.TEST_DATABASE_URL;
  if (!testUrl) throw new Error("TEST_DATABASE_URL is not set in .env");
  const parsed = new URL(testUrl);
  if (!parsed.pathname.endsWith("_test")) {
    throw new Error("TEST_DATABASE_URL must point at a database whose name ends in _test");
  }
  if (!["localhost", "127.0.0.1", "::1"].includes(parsed.hostname)) {
    throw new Error("Tests only run against a database on this computer");
  }
  process.env.DATABASE_URL = testUrl;
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  return testUrl;
}
