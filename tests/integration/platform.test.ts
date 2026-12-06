import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ConsoleEmailSender } from "@/server/email/email";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { acceptInvitationAsNewUser, lookupInvitation, newInviteToken } from "@/server/services/invitations";
import {
  createSchoolWithFirstAdmin,
  getSchoolDetail,
  listSchools,
  reactivateSchool,
  resendAdminInvitation,
  suspendSchool,
} from "@/server/services/platform";
import { resolveTenant } from "@/server/tenant/resolve";
import { createSchoolWithStaff, createUser } from "../support/factories";

let staff: Awaited<ReturnType<typeof createUser>>;
let A: Awaited<ReturnType<typeof createSchoolWithStaff>>;
let sender: ConsoleEmailSender;
let planId: string;
const deps = () => ({ db, sender, baseUrl: "http://localhost:3000" });
const tag = () => crypto.randomUUID().slice(0, 8);
const form = { name: "Adwoa Founder", password: "a long safe password", confirmPassword: "a long safe password" };

function lastToken(): string {
  const match = /accept-invite\?token=([A-Za-z0-9_-]{43})/.exec(sender.outbox.at(-1)?.text ?? "");
  if (!match) throw new Error("no invitation link in the last email");
  return match[1];
}

async function newSchool(name = `Platform Test ${tag()}`, adminEmail = `founder-${tag()}@ifali-tests.test`) {
  const r = await createSchoolWithFirstAdmin(deps(), staff.id, { schoolName: name, adminEmail, planId, trialDays: 30 });
  if (!r.ok) throw new Error(r.error);
  return { ...r.data, name, adminEmail, token: lastToken() };
}

beforeAll(async () => {
  staff = await createUser(db);
  await db.user.update({ where: { id: staff.id }, data: { platformRole: "PLATFORM_ADMIN" } });
  A = await createSchoolWithStaff(db);
  const plan = await db.plan.create({ data: { name: `Platform test plan ${tag()}`, studentLimit: 100, price: 0, periodMonths: 12 } });
  planId = plan.id;
});
beforeEach(() => {
  sender = new ConsoleEmailSender();
});
afterAll(async () => {
  await db.$disconnect();
});

describe("only platform admins can use the platform services", () => {
  it("refuses a school admin, and anyone else, every time", async () => {
    const schoolAdmin = A.members.SCHOOL_ADMIN.user.id;
    await expect(listSchools(db, schoolAdmin)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getSchoolDetail(db, schoolAdmin, A.school.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createSchoolWithFirstAdmin(deps(), schoolAdmin, { schoolName: "Sneaky", adminEmail: "x@ifali-tests.test" })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(suspendSchool(db, schoolAdmin, A.school.id, { reason: "trying it on" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(reactivateSchool(db, schoolAdmin, A.school.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect(sender.outbox).toHaveLength(0);
    expect((await db.school.findUniqueOrThrow({ where: { id: A.school.id } })).status).toBe("ACTIVE");
  });

  it("removing the role takes effect at once (checked fresh from the database)", async () => {
    const temp = await createUser(db);
    await db.user.update({ where: { id: temp.id }, data: { platformRole: "PLATFORM_ADMIN" } });
    await expect(listSchools(db, temp.id)).resolves.toBeInstanceOf(Array);
    await db.user.update({ where: { id: temp.id }, data: { platformRole: null } });
    await expect(listSchools(db, temp.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("a platform admin has no school access of their own (no students, fees or payments)", async () => {
    const resolution = await resolveTenant(db, { userId: staff.id, requestedMembershipId: null });
    expect(resolution.kind).toBe("no-access");
  });
});

describe("setting up a school", () => {
  it("creates the school and emails its first admin an invitation, with audit entries", async () => {
    const s = await newSchool();
    const school = await db.school.findUniqueOrThrow({ where: { id: s.schoolId } });
    expect(school).toMatchObject({ name: s.name, status: "ACTIVE" });
    expect(school.slug).toMatch(/^platform-test-[0-9a-f]{8}$/);

    expect(sender.outbox).toHaveLength(1);
    expect(sender.outbox[0]).toMatchObject({ to: s.adminEmail });
    expect(sender.outbox[0].text).toContain("IFALI Technologies has invited you to join");
    expect(sender.outbox[0].text).toContain("school admin");

    const audit = await db.auditLog.findMany({ where: { schoolId: s.schoolId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    expect(audit.map((a) => a.action)).toEqual(["platform.school.created", "platform.subscription.started", "user.invited"]);
    expect(audit.every((a) => a.actorUserId === staff.id)).toBe(true);
  });

  it("the first admin accepts and runs the school; the platform admin still has no access to it", async () => {
    const s = await newSchool();
    const lookup = await lookupInvitation(db, s.token);
    expect(lookup).toMatchObject({ state: "valid", role: "SCHOOL_ADMIN", schoolName: s.name, accountExists: false });

    const accepted = await acceptInvitationAsNewUser(db, { token: s.token, form });
    expect(accepted.ok).toBe(true);
    const founder = await db.user.findUniqueOrThrow({ where: { email: s.adminEmail } });
    const resolution = await resolveTenant(db, { userId: founder.id, requestedMembershipId: null });
    expect(resolution.kind === "ok" && resolution.context).toMatchObject({ schoolId: s.schoolId, role: "SCHOOL_ADMIN" });

    expect((await resolveTenant(db, { userId: staff.id, requestedMembershipId: null })).kind).toBe("no-access");
    const rows = await listSchools(db, staff.id);
    expect(rows.find((r) => r.id === s.schoolId)).toMatchObject({ activeAdmins: 1, pendingAdminEmail: null });
  });

  it("refuses a duplicate name and bad input, and gives similar names their own slug", async () => {
    const s = await newSchool();
    const again = await createSchoolWithFirstAdmin(deps(), staff.id, { schoolName: s.name.toUpperCase(), adminEmail: "a@ifali-tests.test", planId, trialDays: 30 });
    expect(again).toMatchObject({ ok: false, fieldErrors: { schoolName: expect.any(String) } });

    const bad = await createSchoolWithFirstAdmin(deps(), staff.id, { schoolName: "x", adminEmail: "not an email", planId, trialDays: 30 });
    expect(bad).toMatchObject({ ok: false, fieldErrors: { schoolName: expect.any(String), adminEmail: expect.any(String) } });

    const similar = await newSchool(`${s.name}!`);
    const slugs = await db.school.findMany({ where: { id: { in: [s.schoolId, similar.schoolId] } }, select: { slug: true } });
    expect(new Set(slugs.map((x) => x.slug)).size).toBe(2);
  });

  it("re-sending gives a new link and the old one stops working", async () => {
    const s = await newSchool();
    const detail = await getSchoolDetail(db, staff.id, s.schoolId);
    expect(detail.adminInvitations).toHaveLength(1);
    const r = await resendAdminInvitation(deps(), staff.id, detail.adminInvitations[0].id);
    expect(r).toEqual({ ok: true, data: { emailSent: true } });
    expect((await lookupInvitation(db, s.token)).state).toBe("invalid");
    expect((await lookupInvitation(db, lastToken())).state).toBe("valid");
  });

  it("cannot re-send a school's teacher or parent invitations (IFALI only handles school admins)", async () => {
    const teacherInvite = await db.invitation.create({
      data: {
        schoolId: A.school.id,
        email: `t-${tag()}@ifali-tests.test`,
        role: "TEACHER",
        tokenHash: newInviteToken().tokenHash,
        expiresAt: new Date(Date.now() + 86_400_000),
        invitedById: A.members.SCHOOL_ADMIN.user.id,
      },
    });
    await expect(resendAdminInvitation(deps(), staff.id, teacherInvite.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("shows only what IFALI needs: no students, guardians or money", async () => {
    const detail = await getSchoolDetail(db, staff.id, A.school.id);
    expect(Object.keys(detail).sort()).toEqual(["adminInvitations", "admins", "createdAt", "currentStudents", "history", "id", "name", "slug", "status", "subscription"]);
    expect(detail.admins).toEqual([{ name: A.members.SCHOOL_ADMIN.user.name, email: A.members.SCHOOL_ADMIN.user.email, status: "ACTIVE" }]);
    const row = (await listSchools(db, staff.id)).find((r) => r.id === A.school.id)!;
    expect(Object.keys(row).sort()).toEqual(["activeAdmins", "createdAt", "currentStudents", "id", "name", "pendingAdminEmail", "status", "subscription"]);
  });
});

describe("suspending and reactivating", () => {
  it("a suspended school's people are locked out and its invitations stop working; reactivating restores both", async () => {
    const s = await newSchool();
    const teacher = await createUser(db);
    await db.schoolMembership.create({ data: { schoolId: s.schoolId, userId: teacher.id, role: "TEACHER" } });

    expect(await suspendSchool(db, staff.id, s.schoolId, { reason: "no" })).toMatchObject({ ok: false, fieldErrors: { reason: expect.any(String) } });
    expect(await suspendSchool(db, staff.id, s.schoolId, { reason: "Subscription not paid" })).toEqual({ ok: true, data: undefined });
    expect((await resolveTenant(db, { userId: teacher.id, requestedMembershipId: null })).kind).toBe("no-access");
    expect((await lookupInvitation(db, s.token)).state).toBe("invalid");
    expect(await suspendSchool(db, staff.id, s.schoolId, { reason: "Subscription not paid" })).toMatchObject({ ok: false });

    const detail = await getSchoolDetail(db, staff.id, s.schoolId);
    expect(detail.status).toBe("SUSPENDED");
    expect(detail.history[0]).toMatchObject({ action: "platform.school.suspended", reason: "Subscription not paid", by: staff.name });
    expect(await resendAdminInvitation(deps(), staff.id, detail.adminInvitations[0].id)).toMatchObject({ ok: false });

    expect(await reactivateSchool(db, staff.id, s.schoolId)).toEqual({ ok: true, data: undefined });
    expect((await resolveTenant(db, { userId: teacher.id, requestedMembershipId: null })).kind).toBe("ok");
    expect((await lookupInvitation(db, s.token)).state).toBe("valid");
    expect(await reactivateSchool(db, staff.id, s.schoolId)).toMatchObject({ ok: false });

    const actions = (await db.auditLog.findMany({ where: { schoolId: s.schoolId, action: { startsWith: "platform." } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })).map(
      (a) => a.action,
    );
    expect(actions).toEqual(["platform.school.created", "platform.subscription.started", "platform.school.suspended", "platform.school.reactivated"]);
  });

  it("an unknown or malformed school id is 'not found'", async () => {
    await expect(getSchoolDetail(db, staff.id, crypto.randomUUID())).rejects.toBeInstanceOf(NotFoundError);
    await expect(suspendSchool(db, staff.id, "nope", { reason: "whatever reason" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(reactivateSchool(db, staff.id, crypto.randomUUID())).rejects.toBeInstanceOf(NotFoundError);
  });
});
