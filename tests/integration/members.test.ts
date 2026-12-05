import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { listMembers, setMembershipStatus } from "@/server/services/members";
import { resolveTenant } from "@/server/tenant/resolve";
import { contextFor, createMembership, createSchoolWithStaff, createUser } from "../support/factories";

let A: Awaited<ReturnType<typeof createSchoolWithStaff>>;
let B: Awaited<ReturnType<typeof createSchoolWithStaff>>;
const opts = { page: 1, pageSize: 50, q: "", role: null };

beforeAll(async () => {
  A = await createSchoolWithStaff(db);
  B = await createSchoolWithStaff(db);
});
afterAll(async () => {
  await db.$disconnect();
});

describe("listing members", () => {
  it("shows only this school's people, with search and role filter", async () => {
    const { members, total } = await listMembers(db, contextFor(A, "SCHOOL_ADMIN"), opts);
    expect(total).toBe(4);
    expect(members.every((m) => Object.values(A.members).some((x) => x.membership.id === m.membershipId))).toBe(true);
    expect(members.find((m) => m.isYou)?.role).toBe("SCHOOL_ADMIN");

    const teacherEmail = A.members.TEACHER.user.email;
    const search = await listMembers(db, contextFor(A, "SCHOOL_ADMIN"), { ...opts, q: teacherEmail.toUpperCase() });
    expect(search.members.map((m) => m.email)).toEqual([teacherEmail]);
    const bEmail = await listMembers(db, contextFor(A, "SCHOOL_ADMIN"), { ...opts, q: B.members.TEACHER.user.email });
    expect(bEmail.total).toBe(0);

    const parents = await listMembers(db, contextFor(A, "SCHOOL_ADMIN"), { ...opts, role: "PARENT" });
    expect(parents.members.map((m) => m.role)).toEqual(["PARENT"]);
  });

  it("is admin-only", async () => {
    await expect(listMembers(db, contextFor(A, "TEACHER"), opts)).rejects.toThrow(ForbiddenError);
  });
});

describe("suspending and reactivating", () => {
  it("a suspended member loses access at once, and regains it when reactivated", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const teacher = A.members.TEACHER;
    expect((await setMembershipStatus(db, admin, teacher.membership.id, "SUSPENDED")).ok).toBe(true);
    expect((await resolveTenant(db, { userId: teacher.user.id, requestedMembershipId: null })).kind).toBe("no-access");
    expect(await db.auditLog.findFirst({ where: { action: "membership.suspended", entityId: teacher.membership.id } })).not.toBeNull();

    expect((await setMembershipStatus(db, admin, teacher.membership.id, "ACTIVE")).ok).toBe(true);
    expect((await resolveTenant(db, { userId: teacher.user.id, requestedMembershipId: null })).kind).toBe("ok");
  });

  it("refuses to change your own access", async () => {
    const admin = contextFor(A, "SCHOOL_ADMIN");
    const r = await setMembershipStatus(db, admin, A.members.SCHOOL_ADMIN.membership.id, "SUSPENDED");
    expect(r).toMatchObject({ ok: false });
  });

  it("keeps at least one active administrator", async () => {
    // School B gets a second admin, who suspends the first. The second is now the last active admin.
    const admin2User = await createUser(db);
    const admin2 = await createMembership(db, { schoolId: B.school.id, userId: admin2User.id, role: "SCHOOL_ADMIN" });
    const ctx2 = { ...contextFor(B, "SCHOOL_ADMIN"), userId: admin2User.id, membershipId: admin2.id };
    const admin1 = B.members.SCHOOL_ADMIN.membership;

    expect((await setMembershipStatus(db, ctx2, admin1.id, "SUSPENDED")).ok).toBe(true);
    // Even with an admin context, suspending the last active admin is refused.
    const r = await setMembershipStatus(db, contextFor(B, "SCHOOL_ADMIN"), admin2.id, "SUSPENDED");
    expect(r).toMatchObject({ ok: false, error: "The school must keep at least one active administrator." });
    await setMembershipStatus(db, ctx2, admin1.id, "ACTIVE");
  });

  it("School A's admin cannot touch School B's members", async () => {
    const target = B.members.ACCOUNTANT.membership.id;
    await expect(setMembershipStatus(db, contextFor(A, "SCHOOL_ADMIN"), target, "SUSPENDED")).rejects.toThrow(NotFoundError);
    expect((await db.schoolMembership.findUniqueOrThrow({ where: { id: target } })).status).toBe("ACTIVE");
  });

  it("only admins can suspend", async () => {
    await expect(setMembershipStatus(db, contextFor(A, "ACCOUNTANT"), A.members.PARENT.membership.id, "SUSPENDED")).rejects.toThrow(ForbiddenError);
  });
});
