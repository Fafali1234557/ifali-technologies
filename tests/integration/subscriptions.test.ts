import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { TenantContext } from "@/server/tenant/resolve";
import { contextFor, createSchoolWithStaff, createUser } from "../support/factories";

// runAction normally reads the school from the signed-in session; here the test sets it.
const current: { ctx: TenantContext | null } = { ctx: null };
vi.mock("@/server/tenant/context", () => ({
  requireTenantContext: async () => {
    if (!current.ctx) throw new Error("no context set");
    return current.ctx;
  },
}));

const { db } = await import("@/server/db");
const { ConsoleEmailSender } = await import("@/server/email/email");
const { ForbiddenError } = await import("@/server/errors");
const { runAction } = await import("@/server/actions/run-action");
const { lookupInvitation } = await import("@/server/services/invitations");
const { createSchoolWithFirstAdmin, getSchoolDetail } = await import("@/server/services/platform");
const billing = await import("@/server/services/platform-billing");
const { changeAdmissionStatus, createAdmission } = await import("@/server/services/students");
const { updateSchoolProfile } = await import("@/server/services/school-settings");
const { resolveTenant } = await import("@/server/tenant/resolve");
const { scopedDb } = await import("@/server/tenant/scoped-db");

type Staff = Awaited<ReturnType<typeof createSchoolWithStaff>>;
const DAY = 24 * 60 * 60 * 1000;
const tag = () => crypto.randomUUID().slice(0, 8);
let staffUser: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  staffUser = await createUser(db);
  await db.user.update({ where: { id: staffUser.id }, data: { platformRole: "PLATFORM_ADMIN" } });
});
afterAll(async () => {
  await db.$disconnect();
});

async function newPlan(overrides: Record<string, unknown> = {}) {
  const r = await billing.createPlan(db, staffUser.id, { name: `Plan ${tag()}`, description: "", studentLimit: 2, price: "1500", periodMonths: 4, ...overrides });
  if (!r.ok) throw new Error(r.error);
  return r.data.id;
}

/** A school with staff, on a plan, whose full use ends `daysLeft` days from now (negative: in the past). */
async function schoolOnPlan(opts: { limit?: number; daysLeft?: number } = {}) {
  const school = await createSchoolWithStaff(db);
  const planId = await newPlan({ studentLimit: opts.limit ?? 2 });
  const r = await billing.startSubscription(db, staffUser.id, school.school.id, { planId, trialDays: 30 });
  if (!r.ok) throw new Error(r.error);
  if (opts.daysLeft !== undefined) {
    await db.schoolSubscription.update({ where: { schoolId: school.school.id }, data: { currentPeriodEnd: new Date(Date.now() + opts.daysLeft * DAY) } });
  }
  return { ...school, planId };
}

function admission(admitNow: boolean) {
  const t = tag();
  return {
    firstName: `Kofi${t}`,
    middleName: "",
    lastName: "Boateng",
    dateOfBirth: "2018-03-14",
    gender: "MALE",
    address: "",
    previousSchool: "",
    admissionDate: "2026-09-01",
    guardian: { fullName: `Yaa ${t}`, phone: "+233 24 123 4567", email: "", address: "", occupation: "", relationship: "Mother" },
    admitNow,
    classId: "",
  };
}

const admit = (s: Staff, admitNow = true) => createAdmission(db, contextFor(s, "SCHOOL_ADMIN"), admission(admitNow));

describe("plans (IFALI only)", () => {
  it("platform admins add, edit and stop offering plans; nobody else can", async () => {
    const id = await newPlan({ studentLimit: 150, price: "1,250.50" });
    expect(await db.plan.findUniqueOrThrow({ where: { id } })).toMatchObject({ studentLimit: 150, price: 125050, periodMonths: 4, isActive: true });

    const name = `Renamed ${tag()}`;
    expect(await billing.updatePlan(db, staffUser.id, id, { name, description: "Bigger", studentLimit: 300, price: 0, periodMonths: 12 })).toEqual({
      ok: true,
      data: undefined,
    });
    expect(await db.plan.findUniqueOrThrow({ where: { id } })).toMatchObject({ name, studentLimit: 300, price: 0, periodMonths: 12, description: "Bigger" });
    expect(await billing.setPlanActive(db, staffUser.id, id, false)).toEqual({ ok: true, data: undefined });

    const audit = await db.auditLog.findMany({ where: { entityType: "Plan", entityId: id }, orderBy: { createdAt: "asc" } });
    expect(audit.map((a) => a.action)).toEqual(["platform.plan.created", "platform.plan.updated", "platform.plan.updated"]);

    const outsider = (await createSchoolWithStaff(db)).members.SCHOOL_ADMIN.user.id;
    await expect(billing.listPlans(db, outsider)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(billing.createPlan(db, outsider, { name: "x", description: "", studentLimit: 1, price: 0, periodMonths: 1 })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("refuses duplicate names (any case) and silly values", async () => {
    const name = `Gold ${tag()}`;
    await newPlan({ name });
    expect(await billing.createPlan(db, staffUser.id, { name: name.toUpperCase(), description: "", studentLimit: 5, price: 1, periodMonths: 1 })).toMatchObject({
      ok: false,
      fieldErrors: { name: expect.any(String) },
    });
    expect(await billing.createPlan(db, staffUser.id, { name: `x${tag()}`, description: "", studentLimit: 0, price: "-5", periodMonths: 30 })).toMatchObject({
      ok: false,
      fieldErrors: { studentLimit: expect.any(String), price: expect.any(String), periodMonths: expect.any(String) },
    });
  });
});

describe("setting up a school starts a free trial", () => {
  it("creates the subscription with the school, on an offered plan only", async () => {
    const planId = await newPlan();
    const sender = new ConsoleEmailSender();
    const deps = { db, sender, baseUrl: "http://localhost:3000" };
    const r = await createSchoolWithFirstAdmin(deps, staffUser.id, { schoolName: `Trial ${tag()}`, adminEmail: `a-${tag()}@ifali-tests.test`, planId, trialDays: 21 });
    if (!r.ok) throw new Error(r.error);
    const sub = await db.schoolSubscription.findUniqueOrThrow({ where: { schoolId: r.data.schoolId } });
    expect(sub).toMatchObject({ planId, isTrial: true });
    expect(Math.round((sub.currentPeriodEnd.getTime() - Date.now()) / DAY)).toBe(21);
    const detail = await getSchoolDetail(db, staffUser.id, r.data.schoolId);
    expect(detail.subscription).toMatchObject({ state: "TRIAL", daysLeft: 21, studentLimit: 2 });

    await billing.setPlanActive(db, staffUser.id, planId, false);
    const name = `Nope ${tag()}`;
    const refused = await createSchoolWithFirstAdmin(deps, staffUser.id, { schoolName: name, adminEmail: `b-${tag()}@ifali-tests.test`, planId, trialDays: 21 });
    expect(refused).toMatchObject({ ok: false, fieldErrors: { planId: expect.any(String) } });
    expect(await db.school.findFirst({ where: { name } })).toBeNull(); // nothing half-saved
    expect(sender.outbox).toHaveLength(1);
  });
});

describe("the plan's student limit", () => {
  it("counts admitted students only; applications are always allowed", async () => {
    const s = await schoolOnPlan({ limit: 2 });
    expect((await admit(s)).ok).toBe(true);
    expect((await admit(s)).ok).toBe(true);
    const third = await admit(s);
    expect(third).toMatchObject({ ok: false, error: expect.stringContaining("up to 2 current students") });

    const pending = await admit(s, false);
    expect(pending.ok).toBe(true);
    const pendingId = pending.ok ? pending.data.id : "";
    const ctx = contextFor(s, "SCHOOL_ADMIN");
    expect(await changeAdmissionStatus(db, ctx, pendingId, { status: "ADMITTED", classId: "" })).toMatchObject({ ok: false });

    // A student leaves: a place is free again.
    const someone = await db.student.findFirstOrThrow({ where: { schoolId: s.school.id, admissionStatus: "ADMITTED" } });
    expect((await changeAdmissionStatus(db, ctx, someone.id, { status: "WITHDRAWN", classId: "" })).ok).toBe(true);
    expect((await changeAdmissionStatus(db, ctx, pendingId, { status: "ADMITTED", classId: "" })).ok).toBe(true);
    expect(await db.student.count({ where: { schoolId: s.school.id, admissionStatus: "ADMITTED" } })).toBe(2);
  });

  it("many admissions at the same moment never go over the limit", async () => {
    const s = await schoolOnPlan({ limit: 3 });
    const results = await Promise.all(Array.from({ length: 8 }, () => admit(s)));
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect(await db.student.count({ where: { schoolId: s.school.id, admissionStatus: "ADMITTED" } })).toBe(3);
  });

  it("a bigger plan lifts the limit at once; schools with no subscription have no limit", async () => {
    const s = await schoolOnPlan({ limit: 1 });
    expect((await admit(s)).ok).toBe(true);
    expect((await admit(s)).ok).toBe(false);
    const bigger = await newPlan({ studentLimit: 5 });
    expect(await billing.changeSchoolPlan(db, staffUser.id, s.school.id, { planId: bigger })).toEqual({ ok: true, data: undefined });
    expect((await admit(s)).ok).toBe(true);

    const legacy = await createSchoolWithStaff(db);
    for (let i = 0; i < 3; i++) expect((await admit(legacy)).ok).toBe(true);
  });
});

describe("after the end date", () => {
  const editProfile = (s: Staff) =>
    runAction("settings.profile", (ctx) => updateSchoolProfile(db, ctx, { name: s.school.name, address: "", phone: "", email: "", description: "Edited" }));

  it("full use while the trial runs", async () => {
    const s = await schoolOnPlan({ daysLeft: 3 });
    current.ctx = contextFor(s, "SCHOOL_ADMIN");
    expect((await editProfile(s)).ok).toBe(true);
  });

  it("read-only for 14 days: changes are refused, look-ups still work, sign-in still works", async () => {
    const s = await schoolOnPlan({ daysLeft: -1 });
    current.ctx = contextFor(s, "SCHOOL_ADMIN");
    expect(await editProfile(s)).toEqual({ ok: false, error: expect.stringContaining("read-only") });
    expect((await db.school.findUniqueOrThrow({ where: { id: s.school.id } })).description).toBeNull();
    expect(await runAction("guardian.search", async () => ({ ok: true as const, data: "looked up" }))).toEqual({ ok: true, data: "looked up" });
    expect(await runAction("student.register", async () => ({ ok: true as const, data: "should not run" }))).toMatchObject({ ok: false });

    const teacher = s.members.TEACHER.user.id;
    expect((await resolveTenant(db, { userId: teacher, requestedMembershipId: null })).kind).toBe("ok");
  });

  it("then locked: nobody can open the school, invitation links stop working; giving days back restores it", async () => {
    const s = await schoolOnPlan({ daysLeft: -15 });
    const invite = await db.invitation.findFirst({ where: { schoolId: s.school.id } });
    expect(invite).toBeNull();
    const teacher = s.members.TEACHER.user.id;
    expect((await resolveTenant(db, { userId: teacher, requestedMembershipId: null })).kind).toBe("no-access");
    expect((await getSchoolDetail(db, staffUser.id, s.school.id)).subscription?.state).toBe("LOCKED");

    // Extending counts from today, because the end date is long past.
    const r = await billing.extendSubscription(db, staffUser.id, s.school.id, { days: 7, reason: "Paying next week" });
    if (!r.ok) throw new Error(r.error);
    expect(Math.round((new Date(r.data.until).getTime() - Date.now()) / DAY)).toBe(7);
    expect((await resolveTenant(db, { userId: teacher, requestedMembershipId: null })).kind).toBe("ok");
    current.ctx = contextFor(s, "SCHOOL_ADMIN");
    expect((await editProfile(s)).ok).toBe(true);
    // Nothing was deleted along the way.
    expect(await db.schoolMembership.count({ where: { schoolId: s.school.id } })).toBe(4);
  });

  it("invitation links of a locked school are refused", async () => {
    const planId = await newPlan();
    const sender = new ConsoleEmailSender();
    const r = await createSchoolWithFirstAdmin({ db, sender, baseUrl: "http://localhost:3000" }, staffUser.id, {
      schoolName: `Lock ${tag()}`,
      adminEmail: `l-${tag()}@ifali-tests.test`,
      planId,
      trialDays: 10,
    });
    if (!r.ok) throw new Error(r.error);
    const token = /token=([A-Za-z0-9_-]{43})/.exec(sender.outbox[0]!.text)![1]!;
    expect((await lookupInvitation(db, token)).state).toBe("valid");
    await db.schoolSubscription.update({ where: { schoolId: r.data.schoolId }, data: { currentPeriodEnd: new Date(Date.now() - 20 * DAY) } });
    expect((await lookupInvitation(db, token)).state).toBe("invalid");
  });

  it("extending a running subscription adds to its end date", async () => {
    const s = await schoolOnPlan({ daysLeft: 10 });
    const r = await billing.extendSubscription(db, staffUser.id, s.school.id, { days: 5, reason: "Goodwill" });
    if (!r.ok) throw new Error(r.error);
    expect(Math.round((new Date(r.data.until).getTime() - Date.now()) / DAY)).toBe(15);
    const audit = await db.auditLog.findFirstOrThrow({ where: { schoolId: s.school.id, action: "platform.subscription.extended" } });
    expect(audit.metadata).toMatchObject({ days: 5, reason: "Goodwill" });
  });
});

describe("schools can see but never change their subscription", () => {
  it("the app's database role can read its own school's subscription only, and cannot change it", async () => {
    const a = await schoolOnPlan();
    const b = await schoolOnPlan();
    const seen = await scopedDb(db, a.school.id).$transaction((tx) => tx.$queryRaw<{ schoolId: string }[]>`SELECT "schoolId" FROM "school_subscriptions"`);
    expect(seen.map((r) => r.schoolId)).toEqual([a.school.id]);
    await expect(
      scopedDb(db, a.school.id).$transaction((tx) => tx.$executeRaw`UPDATE "school_subscriptions" SET "currentPeriodEnd" = now() + interval '10 years'`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      scopedDb(db, a.school.id).$transaction((tx) => tx.$executeRaw`UPDATE "plans" SET "studentLimit" = 100000`),
    ).rejects.toThrow(/permission denied/);
    expect((await db.schoolSubscription.findUniqueOrThrow({ where: { schoolId: b.school.id } })).planId).toBe(b.planId);
  });
});
