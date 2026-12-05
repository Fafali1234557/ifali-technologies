import { execSync } from "node:child_process";
import { applyTestDatabaseEnv } from "./test-env";

/** Runs once before all tests: applies every migration to the test database. */
export default function setup() {
  const url = applyTestDatabaseEnv();
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url },
  });
}
