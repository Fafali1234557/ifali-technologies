import type { SchoolRole } from "@/generated/prisma/enums";

/**
 * THE single source of truth for what each role may do inside a school.
 *
 * Rules:
 * - Code checks permissions, never role names. Write `requirePermission(ctx, "fees.manage")`,
 *   not `if (role === "ACCOUNTANT")`.
 * - Some permissions are "scoped" (".assigned", ".linked"): the data layer additionally
 *   filters rows, e.g. a teacher only sees students in classes assigned to them.
 * - Adding a permission here does not expose anything by itself; a page or action must
 *   check it.
 */
export const PERMISSIONS = [
  // School administration
  "dashboard.admin",
  "school.settings.manage",
  "users.manage",
  "academic.manage",
  "academic.view",
  "audit.view",

  // Students and classes
  "students.manage",
  "students.view",
  "students.view.assigned",
  "classes.manage",
  "classes.view",
  "classes.view.assigned",

  // Finance
  "dashboard.finance",
  "fees.manage",
  "fees.view",
  "invoices.manage",
  "invoices.view",
  "payments.record",
  "payments.reverse",
  "payments.view",
  "reports.finance",

  // Teacher
  "dashboard.teacher",

  // Parent portal (always limited to the parent's own linked children)
  "dashboard.parent",
  "children.view.linked",
  "invoices.view.linked",
  "payments.view.linked",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Readonly<Record<SchoolRole, readonly Permission[]>> = {
  SCHOOL_ADMIN: [
    "dashboard.admin",
    "school.settings.manage",
    "users.manage",
    "academic.manage",
    "academic.view",
    "audit.view",
    "students.manage",
    "students.view",
    "classes.manage",
    "classes.view",
    // Admins can see finance, but recording and reversing money is the accountant's job.
    "fees.manage",
    "fees.view",
    "invoices.view",
    "payments.view",
    "reports.finance",
  ],
  ACCOUNTANT: [
    "dashboard.finance",
    "academic.view",
    "students.view", // needed to find a student's fee account
    "classes.view",
    "fees.manage",
    "fees.view",
    "invoices.manage",
    "invoices.view",
    "payments.record",
    "payments.reverse",
    "payments.view",
    "reports.finance",
  ],
  TEACHER: [
    "dashboard.teacher",
    "academic.view",
    "classes.view.assigned",
    "students.view.assigned",
  ],
  PARENT: [
    "dashboard.parent",
    "children.view.linked",
    "invoices.view.linked",
    "payments.view.linked",
  ],
};

export function roleHasPermission(role: SchoolRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
