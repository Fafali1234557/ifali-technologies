import { execSync } from "node:child_process";
import { applyTestDatabaseEnv } from "../tests/support/test-env";

/** Before the browser tests: bring the TEST database up to date, then create a fresh school. */
export default function globalSetup() {
  const url = applyTestDatabaseEnv();
  const env = { ...process.env, DATABASE_URL: url };
  execSync("npx prisma migrate deploy", { stdio: "inherit", env });
  // "react-server" lets the app's server-only modules load outside Next.js; tsx runs TypeScript.
  execSync("node --conditions=react-server --import tsx e2e/seed.ts", { stdio: "inherit", env });
}
