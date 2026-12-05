import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { TenantScopeError } from "@/server/errors";
import { resolveTenant } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";
import { selectMembershipForSession } from "@/server/tenant/select";
import { createMembership, createSchool, createSchoolWithStaff, createUser } from "../support/factories";

/**
 * The most important tests in the product: a user of School A must never reach
 * School B's data, whatever ids they send.
 */
let A: Awaited<ReturnType<typeof createSchoolWithStaff>>;
let B: Awaited<ReturnType<typeof createSchoolWithStaff>>;

beforeAll(async () => {
  A = await createSchoolWithStaff(db);
  B = await createSchoolWithStaff(db);
});

afterAll(async () => {
  await db.$disconnect();
});

describe("tenant resolution", () => {
  it("resolves a single-membership user to their own school", async () => {
    const r = await resolveTenant(db, { userId: A.members.TEACHER.user.id, requestedMembershipId: null });
    expect(r.kind).toBe("ok");
    if (r.kind === "ok") {
      expect(r.context.schoolId).toBe(A.school.id);
      expect(r.context.role).toBe("TEACHER");
    }
  });

  it("ignores a requested membership that belongs to another school's user", async () => {
    // School A admin's session claims School B admin's membership id.
    const r = await resolveTenant(db, {
      userId: A.members.SCHOOL_ADMIN.user.id,
      requestedMembershipId: B.members.SCHOOL_ADMIN.membership.id,
    });
    expect(r.kind).toBe("ok");
    if (r.kind === "ok") expect(r.context.schoolId).toBe(A.school.id);
  });

  it("gives no access when the membership is suspended", async () => {
    const school = await createSchool(db);
    const user = await createUser(db);
    await createMembership(db, { schoolId: school.id, userId: user.id, role: "TEACHER", status: "SUSPENDED" });
    expect((await resolveTenant(db, { userId: user.id, requestedMembershipId: null })).kind).toBe("no-access");
  });

  it("gives no access when the school is suspended", async () => {
    const school = await createSchool(db, { status: "SUSPENDED" });
    const user = await createUser(db);
    await createMembership(db, { schoolId: school.id, userId: user.id, role: "SCHOOL_ADMIN" });
    expect((await resolveTenant(db, { userId: user.id, requestedMembershipId: null })).kind).toBe("no-access");
  });

  it("asks a multi-school user to choose, then honours only their own memberships", async () => {
    const user = await createUser(db);
    const mA = await createMembership(db, { schoolId: A.school.id, userId: user.id, role: "PARENT" });
    const mB = await createMembership(db, { schoolId: B.school.id, userId: user.id, role: "PARENT" });

    const none = await resolveTenant(db, { userId: user.id, requestedMembershipId: null });
    expect(none.kind).toBe("choose");
    if (none.kind === "choose") {
      expect(none.choices.map((c) => c.membershipId).sort()).toEqual([mA.id, mB.id].sort());
    }

    const picked = await resolveTenant(db, { userId: user.id, requestedMembershipId: mB.id });
    expect(picked.kind === "ok" && picked.context.schoolId).toBe(B.school.id);
    // After choosing, the user can still see (and switch back to) both of their memberships.
    if (picked.kind === "ok") {
      expect(picked.choices.map((c) => c.membershipId).sort()).toEqual([mA.id, mB.id].sort());
    }
  });
});

describe("switching school on a session", () => {
  it("refuses and audits a switch to a membership the user does not own", async () => {
    const attacker = A.members.SCHOOL_ADMIN.user;
    const session = await db.session.create({
      data: { userId: attacker.id, token: `t-${crypto.randomUUID()}`, expiresAt: new Date(Date.now() + 60_000) },
    });
    const target = B.members.SCHOOL_ADMIN.membership.id;

    const ok = await selectMembershipForSession(db, { sessionId: session.id, userId: attacker.id, membershipId: target });
    expect(ok).toBe(false);

    const after = await db.session.findUniqueOrThrow({ where: { id: session.id } });
    expect(after.activeMembershipId).toBeNull();

    const audit = await db.auditLog.findFirst({
      where: { action: "tenant.access.denied", actorUserId: attacker.id, entityId: target },
    });
    expect(audit).not.toBeNull();
  });

  it("cannot change someone else's session even with a valid membership", async () => {
    const victim = B.members.TEACHER.user;
    const victimSession = await db.session.create({
      data: { userId: victim.id, token: `t-${crypto.randomUUID()}`, expiresAt: new Date(Date.now() + 60_000) },
    });
    const attacker = A.members.TEACHER;
    await expect(
      selectMembershipForSession(db, {
        sessionId: victimSession.id,
        userId: attacker.user.id,
        membershipId: attacker.membership.id,
      }),
    ).rejects.toThrow();
    const after = await db.session.findUniqueOrThrow({ where: { id: victimSession.id } });
    expect(after.activeMembershipId).toBeNull();
  });
});

describe("scoped database client", () => {
  it("cannot read another school's record by id", async () => {
    const schoolA = scopedDb(db, A.school.id);
    const foreignId = B.members.TEACHER.membership.id;
    expect(await schoolA.schoolMembership.findUnique({ where: { id: foreignId } })).toBeNull();
    expect(await schoolA.schoolMembership.findFirst({ where: { id: foreignId } })).toBeNull();
  });

  it("only lists its own school's rows", async () => {
    const rows = await scopedDb(db, A.school.id).schoolMembership.findMany();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.schoolId === A.school.id)).toBe(true);
  });

  it("cannot update or delete another school's record by id", async () => {
    const schoolA = scopedDb(db, A.school.id);
    const foreignId = B.members.ACCOUNTANT.membership.id;

    const upd = await schoolA.schoolMembership.updateMany({ where: { id: foreignId }, data: { status: "SUSPENDED" } });
    expect(upd.count).toBe(0);
    await expect(
      schoolA.schoolMembership.update({ where: { id: foreignId }, data: { status: "SUSPENDED" } }),
    ).rejects.toThrow();
    const del = await schoolA.schoolMembership.deleteMany({ where: { id: foreignId } });
    expect(del.count).toBe(0);

    const untouched = await db.schoolMembership.findUniqueOrThrow({ where: { id: foreignId } });
    expect(untouched.status).toBe("ACTIVE");
  });

  it("cannot create a record in another school", async () => {
    const user = await createUser(db);
    await expect(
      scopedDb(db, A.school.id).schoolMembership.create({
        data: { schoolId: B.school.id, userId: user.id, role: "TEACHER" },
      }),
    ).rejects.toThrow(TenantScopeError);
  });

  it("cannot move a record to another school", async () => {
    await expect(
      scopedDb(db, A.school.id).schoolMembership.update({
        where: { id: A.members.PARENT.membership.id },
        data: { schoolId: B.school.id },
      }),
    ).rejects.toThrow(TenantScopeError);
  });

  it("counts only its own school's rows", async () => {
    const count = await scopedDb(db, B.school.id).schoolMembership.count({ where: { role: "SCHOOL_ADMIN" } });
    const real = await db.schoolMembership.count({ where: { schoolId: B.school.id, role: "SCHOOL_ADMIN" } });
    expect(count).toBe(real);
  });
});
