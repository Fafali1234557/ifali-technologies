import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";

type Family = { id: string; name: string; invoiceId: string; invoiceNumber: string };
export type Fixture = {
  password: string;
  schoolName: string;
  className: string;
  admin: string;
  accountant: string;
  teacher: string;
  parent: string;
  platform: string;
  schoolId: string;
  mine: Family;
  theirs: Family;
};

/** The school created by e2e/seed.ts for this run. */
export function fixture(): Fixture {
  return JSON.parse(readFileSync(path.join(__dirname, ".data", "fixture.json"), "utf8")) as Fixture;
}

/** Fills in and sends the real sign-in page. */
export async function submitSignIn(page: Page, email: string, password: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Signs in through the real sign-in page and waits for the dashboard. */
export async function signIn(page: Page, email: string, password: string) {
  await submitSignIn(page, email, password);
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole("heading", { name: /^Welcome,/ })).toBeVisible();
}
