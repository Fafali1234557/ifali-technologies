import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { TenantContext } from "@/server/tenant/resolve";
import { createSchoolWithStaff } from "../support/factories";

// requireTenantContext reads the Next.js request; here we hand it a known context instead.
const current: { ctx: TenantContext | null } = { ctx: null };
vi.mock("@/server/tenant/context", () => ({
  requireTenantContext: async () => {
    if (!current.ctx) throw new Error("no context set");
    return current.ctx;
  },
}));

const { db } = await import("@/server/db");
const { requirePageAccess } = await import("@/server/permissions/page-access");

let school: Awaited<ReturnType<typeof createSchoolWithStaff>>;

function contextFor(role: "TEACHER" | "ACCOUNTANT" | "PARENT" | "SCHOOL_ADMIN"): TenantContext {
  const m = school.members[role];
  return {
    userId: m.user.id,
    membershipId: m.membership.id,
    schoolId: school.school.id,
    role,
    school: { id: school.school.id, name: school.school.name, primaryColor: null, secondaryColor: null, logoFileKey: null },
  };
}

beforeAll(async () => {
  school = await createSchoolWithStaff(db);
});

afterAll(async () => {
  await db.$disconnect();
});

describe("requirePageAccess", () => {
  it("allows a role with the page's permission, without an audit entry", async () => {
    current.ctx = contextFor("ACCOUNTANT");
    const before = await db.auditLog.count({ where: { actorUserId: current.ctx.userId } });
    const access = await requirePageAccess("/payments");
    expect(access.allowed).toBe(true);
    expect(await db.auditLog.count({ where: { actorUserId: current.ctx.userId } })).toBe(before);
  });

  it("denies a teacher on a finance page and records the attempt", async () => {
    current.ctx = contextFor("TEACHER");
    const access = await requirePageAccess("/payments");
    expect(access.allowed).toBe(false);
    const audit = await db.auditLog.findFirst({
      where: { action: "access.denied.page", actorUserId: current.ctx.userId, entityId: "/payments" },
    });
    expect(audit?.schoolId).toBe(school.school.id);
  });

  it("denies a parent on the staff student list", async () => {
    current.ctx = contextFor("PARENT");
    expect((await requirePageAccess("/students")).allowed).toBe(false);
  });

  it("refuses to guard a page with no permissions configured (fails closed)", async () => {
    current.ctx = contextFor("SCHOOL_ADMIN");
    await expect(requirePageAccess("/not-a-real-page")).rejects.toThrow(/No permissions configured/);
  });
});
