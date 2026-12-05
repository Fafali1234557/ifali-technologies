import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { TenantContext } from "@/server/tenant/resolve";
import { contextFor, createSchoolWithStaff } from "../support/factories";

const current: { ctx: TenantContext | null } = { ctx: null };
vi.mock("@/server/tenant/context", () => ({
  requireTenantContext: async () => {
    if (!current.ctx) throw new Error("no context set");
    return current.ctx;
  },
}));

const { db } = await import("@/server/db");
const { runAction } = await import("@/server/actions/run-action");
const { updateSchoolProfile } = await import("@/server/services/school-settings");

let A: Awaited<ReturnType<typeof createSchoolWithStaff>>;
beforeAll(async () => {
  A = await createSchoolWithStaff(db);
});
afterAll(async () => {
  await db.$disconnect();
});

describe("runAction", () => {
  it("turns a refused action into a calm message and records the attempt", async () => {
    current.ctx = contextFor(A, "TEACHER");
    const result = await runAction("settings.profile", (ctx) =>
      updateSchoolProfile(db, ctx, { name: "Hacked", address: "", phone: "", email: "", description: "" }),
    );
    expect(result).toEqual({ ok: false, error: "You do not have permission to do this." });
    const audit = await db.auditLog.findFirst({
      where: { schoolId: A.school.id, action: "access.denied.action", actorUserId: A.members.TEACHER.user.id },
    });
    expect(audit?.entityId).toBe("settings.profile");
  });

  it("never sends internal error details to the browser", async () => {
    current.ctx = contextFor(A, "SCHOOL_ADMIN");
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const result = await runAction("boom", async () => {
      throw new Error("connection string postgres://secret@host");
    });
    spy.mockRestore();
    expect(result).toEqual({ ok: false, error: "Something went wrong. Please try again." });
  });
});
