import type { SchoolRole } from "@/generated/prisma/enums";
import { roleHasPermission, type Permission } from "@/server/permissions/roles";

/**
 * The sidebar menu. An item is shown when the role has ANY of its permissions.
 *
 * Hiding a link is only a convenience. Every page checks the same permissions on
 * the server again (requirePageAccess), so typing the address directly does not help.
 */
export type NavIcon =
  | "dashboard"
  | "students"
  | "admissions"
  | "classes"
  | "fees"
  | "invoices"
  | "payments"
  | "reports"
  | "users"
  | "settings"
  | "children"
  | "calendar"
  | "audit"
  | "ui-kit";

export type NavItem = { href: string; label: string; icon: NavIcon };
export type NavSection = { title: string | null; items: NavItem[] };

type NavItemDef = NavItem & { anyOf: Permission[] };
type NavSectionDef = { title: string | null; items: NavItemDef[] };

const NAVIGATION: NavSectionDef[] = [
  {
    title: null,
    items: [
      {
        href: "/dashboard",
        label: "Dashboard",
        icon: "dashboard",
        anyOf: ["dashboard.admin", "dashboard.finance", "dashboard.teacher", "dashboard.parent"],
      },
    ],
  },
  {
    title: "Academics",
    items: [
      { href: "/students", label: "Students", icon: "students", anyOf: ["students.view", "students.view.assigned"] },
      { href: "/admissions", label: "Admissions", icon: "admissions", anyOf: ["students.manage"] },
      { href: "/classes", label: "Classes", icon: "classes", anyOf: ["classes.view", "classes.view.assigned"] },
      { href: "/academic-calendar", label: "Academic calendar", icon: "calendar", anyOf: ["academic.view", "academic.manage"] },
    ],
  },
  {
    title: "Finance",
    items: [
      { href: "/fees", label: "Fee structures", icon: "fees", anyOf: ["fees.view", "fees.manage"] },
      { href: "/invoices", label: "Invoices", icon: "invoices", anyOf: ["invoices.view", "invoices.manage"] },
      { href: "/payments", label: "Payments", icon: "payments", anyOf: ["payments.view", "payments.record"] },
      { href: "/reports", label: "Reports", icon: "reports", anyOf: ["reports.finance"] },
    ],
  },
  {
    title: "My family",
    items: [
      { href: "/children", label: "My children", icon: "children", anyOf: ["children.view.linked"] },
      { href: "/my-fees", label: "Fees & payments", icon: "invoices", anyOf: ["invoices.view.linked", "payments.view.linked"] },
    ],
  },
  {
    title: "Administration",
    items: [
      { href: "/users", label: "Users & access", icon: "users", anyOf: ["users.manage"] },
      { href: "/settings", label: "School settings", icon: "settings", anyOf: ["school.settings.manage"] },
      { href: "/audit-log", label: "Audit log", icon: "audit", anyOf: ["audit.view"] },
    ],
  },
];

/** The menu for one role: only permitted items, and no empty sections. */
export function navigationFor(role: SchoolRole, opts: { includeDevTools?: boolean } = {}): NavSection[] {
  const sections = NAVIGATION.map((section) => ({
    title: section.title,
    items: section.items
      .filter((item) => item.anyOf.some((p) => roleHasPermission(role, p)))
      .map(({ href, label, icon }) => ({ href, label, icon })),
  })).filter((section) => section.items.length > 0);

  if (opts.includeDevTools) {
    sections.push({ title: "Development", items: [{ href: "/ui-kit", label: "UI kit", icon: "ui-kit" }] });
  }
  return sections;
}

/** Permissions required for a page, looked up by its address. Used by page guards. */
export function permissionsForPath(href: string): Permission[] | undefined {
  for (const section of NAVIGATION) {
    const item = section.items.find((i) => i.href === href);
    if (item) return item.anyOf;
  }
  return undefined;
}
