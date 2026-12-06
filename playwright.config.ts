import { defineConfig, devices } from "@playwright/test";
import { applyTestDatabaseEnv } from "./tests/support/test-env";

/**
 * Browser tests: click through the real app like a person would.
 *
 * They start their own copy of the app on port 3100, connected to the TEST database, built into
 * .next-e2e so `npm run dev` on port 3000 can keep running. Each run creates a fresh fictional
 * school (e2e/seed.ts). Run with:  npm run test:e2e
 */
const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;
// Loads .env and checks that the test database is local and ends in _test.
const testDatabaseUrl = applyTestDatabaseEnv();

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  // Microsoft Edge comes with Windows, so no extra browser download is needed.
  // To use Playwright's own Chromium instead: run `npx playwright install chromium` and set E2E_BROWSER=chromium.
  projects: [
    process.env.E2E_BROWSER === "chromium"
      ? { name: "chromium", use: { ...devices["Desktop Chrome"] } }
      : { name: "edge", use: { ...devices["Desktop Edge"], channel: "msedge" } },
  ],
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `${baseURL}/sign-in`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      NEXT_DIST_DIR: ".next-e2e",
      DATABASE_URL: testDatabaseUrl,
      BETTER_AUTH_URL: baseURL,
      E2E: "1",
    },
  },
});
