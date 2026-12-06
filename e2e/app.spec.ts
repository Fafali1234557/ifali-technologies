import { expect, test } from "@playwright/test";
import { fixture, signIn, submitSignIn } from "./fixture";

/**
 * End-to-end checks of the most important journeys, in a real browser, as each role.
 * They run in order against one fresh school (see e2e/seed.ts).
 */
const f = fixture();

test.describe.configure({ mode: "serial" });

test("signed-out visitors are sent to sign-in, and pages carry security headers", async ({ page }) => {
  const response = await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in/);
  const headers = response!.headers();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-powered-by"]).toBeUndefined();
});

test("a wrong password is refused with a plain message", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(f.admin);
  await page.getByLabel("Password").fill("definitely-not-it");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in/);
});

test("school admin: dashboard figures, a student's portal access, and the audit log", async ({ page }) => {
  await signIn(page, f.admin, f.password);
  await expect(page.getByText("Current students")).toBeVisible();
  await expect(page.getByText("Still owed")).toBeVisible();

  await page.goto(`/students/${f.mine.id}`);
  await expect(page.getByRole("heading", { name: f.mine.name })).toBeVisible();
  await expect(page.getByText("Portal access")).toBeVisible();

  await page.getByRole("link", { name: "Audit log" }).click();
  await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await expect(page.getByText("Gave a parent portal access").first()).toBeVisible();
  await expect(page.getByText("Issued an invoice").first()).toBeVisible();
});

test("accountant: records a payment and gets a receipt", async ({ page }) => {
  await signIn(page, f.accountant, f.password);
  await page.goto(`/payments/new?student=${f.mine.id}`);
  await expect(page.getByText(f.mine.invoiceNumber)).toBeVisible();
  await page.getByLabel(/^Amount/).fill("300");
  await page.getByLabel("How it was paid").selectOption("CASH");
  await page.getByRole("button", { name: "Record payment" }).click();

  await expect(page).toHaveURL(/\/payments\/[0-9a-f-]{36}$/);
  // filter visible: the hidden "Reverse RCT-…?" dialog also contains the receipt number.
  await expect(page.getByText(/RCT-\d{4}-\d{6}/).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("GHS 300.00").filter({ visible: true }).first()).toBeVisible();

  await page.goto(`/invoices/${f.mine.invoiceId}`);
  await expect(page.getByText("Part paid").first()).toBeVisible();
});

test("teacher: sees their own class only, and no finance pages", async ({ page }) => {
  await signIn(page, f.teacher, f.password);
  await expect(page.getByText(f.className)).toBeVisible();
  await expect(page.getByText("You are the class teacher")).toBeVisible();
  await expect(page.getByRole("link", { name: "Payments" })).toHaveCount(0);
  await page.goto("/payments");
  await expect(page.getByText("You don't have access to this page")).toBeVisible();
});

test("parent: sees their own child and fees, never another family's", async ({ page }) => {
  await signIn(page, f.parent, f.password);
  await expect(page.getByText(f.mine.name)).toBeVisible();
  await expect(page.getByText(f.theirs.name)).toHaveCount(0);

  await page.goto("/my-fees");
  await expect(page.getByText(f.mine.invoiceNumber)).toBeVisible();
  await expect(page.getByText("GHS 900.00 still to pay in total")).toBeVisible(); // 1,200 owed, 300 paid
  await expect(page.getByText(/RCT-\d{4}-\d{6}/).filter({ visible: true }).first()).toBeVisible();

  // Another family's invoice behaves as if it does not exist.
  await page.goto(`/my-fees/invoices/${f.theirs.invoiceId}`);
  await expect(page.getByText("Page not found")).toBeVisible();
  // Staff pages are refused.
  await page.goto(`/invoices/${f.mine.invoiceId}`);
  await expect(page.getByText("You don't have access to this page")).toBeVisible();
  await page.goto("/students");
  await expect(page.getByText("You don't have access to this page")).toBeVisible();
});

test("IFALI platform admin: lands on the platform, suspends and reactivates a school; school staff can't open it", async ({ page, browser }) => {
  // The earlier tests used up the 5 sign-ins a minute allowed from one address (a real protection,
  // not loosened for tests). Wait for that minute to pass.
  test.setTimeout(180_000);
  await page.waitForTimeout(61_000);

  // A school admin is refused the platform area.
  const other = await browser.newContext();
  const schoolPage = await other.newPage();
  await signIn(schoolPage, f.admin, f.password);
  await schoolPage.goto("/platform");
  await expect(schoolPage.getByText("Page not found")).toBeVisible();

  // The platform admin has no school, so signing in leads to the platform.
  await submitSignIn(page, f.platform, f.password);
  await expect(page).toHaveURL(/\/platform$/);
  await page.getByRole("link", { name: f.schoolName }).click();
  await expect(page.getByRole("heading", { name: f.schoolName })).toBeVisible();
  await expect(page.getByRole("heading", { name: "School admins" })).toBeVisible();
  // School data stays out of reach.
  await page.goto("/students");
  await expect(page).toHaveURL(/\/platform$/);

  await page.goto(`/platform/schools/${f.schoolId}`);
  await page.getByRole("button", { name: "Suspend school" }).click();
  await page.getByLabel("Reason").fill("Browser test of suspending");
  await page.getByRole("button", { name: "Suspend", exact: true }).click();
  await expect(page.getByText("This school is suspended")).toBeVisible();

  // The school's own admin is now locked out at once.
  await schoolPage.goto("/dashboard");
  await expect(schoolPage).toHaveURL(/\/no-access/);

  await page.getByRole("button", { name: "Reactivate school" }).click();
  await page.getByRole("button", { name: "Reactivate", exact: true }).click();
  await expect(page.getByRole("button", { name: "Suspend school" })).toBeVisible();
  await schoolPage.goto("/dashboard");
  await expect(schoolPage.getByText("Current students")).toBeVisible();
  await other.close();
});
