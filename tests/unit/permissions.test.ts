import { describe, expect, it } from "vitest";
import { ForbiddenError } from "@/server/errors";
import { can, requirePermission } from "@/server/permissions/guard";
import { PERMISSIONS, ROLE_PERMISSIONS, type Permission } from "@/server/permissions/roles";

const FINANCE_WRITE: Permission[] = ["fees.manage", "invoices.manage", "payments.record", "payments.reverse"];
const ADMIN_ONLY: Permission[] = ["school.settings.manage", "users.manage", "audit.view"];

describe("role permissions", () => {
  it("teachers cannot touch finance, settings or user administration", () => {
    for (const p of [...FINANCE_WRITE, ...ADMIN_ONLY, "fees.view", "payments.view", "reports.finance"] as Permission[]) {
      expect(can({ role: "TEACHER" }, p), p).toBe(false);
    }
  });

  it("teachers only get assigned-scope access to classes and students", () => {
    expect(can({ role: "TEACHER" }, "students.view")).toBe(false);
    expect(can({ role: "TEACHER" }, "students.view.assigned")).toBe(true);
    expect(can({ role: "TEACHER" }, "classes.view")).toBe(false);
    expect(can({ role: "TEACHER" }, "classes.view.assigned")).toBe(true);
  });

  it("accountants handle money but not security settings or users", () => {
    for (const p of FINANCE_WRITE) expect(can({ role: "ACCOUNTANT" }, p), p).toBe(true);
    for (const p of ADMIN_ONLY) expect(can({ role: "ACCOUNTANT" }, p), p).toBe(false);
    expect(can({ role: "ACCOUNTANT" }, "students.manage")).toBe(false);
  });

  it("parents only get permissions limited to their own linked children", () => {
    for (const p of ROLE_PERMISSIONS.PARENT) {
      expect(p === "dashboard.parent" || p.endsWith(".linked"), p).toBe(true);
    }
  });

  it("admins cannot record or reverse payments (separation of duties)", () => {
    expect(can({ role: "SCHOOL_ADMIN" }, "payments.record")).toBe(false);
    expect(can({ role: "SCHOOL_ADMIN" }, "payments.reverse")).toBe(false);
  });

  it("every granted permission is a known permission", () => {
    for (const list of Object.values(ROLE_PERMISSIONS)) {
      for (const p of list) expect(PERMISSIONS).toContain(p);
    }
  });

  it("requirePermission throws ForbiddenError when the role lacks the permission", () => {
    expect(() => requirePermission({ role: "PARENT" }, "students.manage")).toThrow(ForbiddenError);
    expect(() => requirePermission({ role: "SCHOOL_ADMIN" }, "students.manage")).not.toThrow();
  });
});
