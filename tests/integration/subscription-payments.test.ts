import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError } from "@/server/errors";
import { addMonths } from "@/lib/subscription";
import { createPlan, extendSubscription, startSubscription } from "@/server/services/platform-billing";
import {
  listOwnSubscriptionPayments,
  listSubscriptionPayments,
  recordSubscriptionPayment,
  reverseSubscriptionPayment,
} from "@/server/services/subscription-payments";
import { resolveTenant } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";
import { createSchoolWithStaff, createUser } from "../support/factories";

const DAY = 24 * 60 * 60 * 1000;
const tag = () => crypto.randomUUID().slice(0, 8);
const today = () => new Date().toISOString().slice(0, 10);
let staff: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  staff = await createUser(db);
  await db.user.update({ where: { id: staff.id }, data: { platformRole: "PLATFORM_ADMIN" } });
});
afterAll(async () => {
  await db.$disconnect();
});

/** A school on a 4-month GHS 1,500 plan, whose current end date is `daysLeft` days from now. */
async function schoolOnPlan(daysLeft = 10) {
  const school = await createSchoolWithStaff(db);
  const plan = await createPlan(db, staff.id, { name: `Pay plan ${tag()}`, description: null, studentLimit: 100, price: "1500", periodMonths: 4 });
  if (!plan.ok) throw new Error(plan.error);
  const r = await startSubscription(db, staff.id, school.school.id, { planId: plan.data.id, trialDays: 30 });
  if (!r.ok) throw new Error(r.error);
  const end = new Date(Date.now() + daysLeft * DAY);
  await db.schoolSubscription.update({ where: { schoolId: school.school.id }, data: { currentPeriodEnd: end } });
  return { ...school, schoolId: school.school.id, end };
}

const payment = (overrides: Record<string, unknown> = {}) => ({
  periods: 1,
  amount: "1500",
  method: "MOBILE_MONEY",
  reference: `MOMO-${tag()}`,
  paidOn: today(),
  note: "",
  idempotencyKey: crypto.randomUUID(),
  ...overrides,
});

async function record(schoolId: string, overrides: Record<string, unknown> = {}) {
  const r = await recordSubscriptionPayment(db, staff.id, schoolId, payment(overrides));
  if (!r.ok) throw new Error(r.error);
  return r.data;
}

const sub = (schoolId: string) => db.schoolSubscription.findUniqueOrThrow({ where: { schoolId } });

describe("only platform admins can record, reverse or list subscription payments", () => {
  it("refuses a school admin", async () => {
    const s = await schoolOnPlan();
    const admin = s.members.SCHOOL_ADMIN.user.id;
    await expect(recordSubscriptionPayment(db, admin, s.schoolId, payment())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listSubscriptionPayments(db, admin)).rejects.toBeInstanceOf(ForbiddenError);
    const p = await record(s.schoolId);
    await expect(reverseSubscriptionPayment(db, admin, p.id, { reason: "trying it on" })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.subscriptionPayment.count({ where: { schoolId: s.schoolId } })).toBe(1);
  });
});

describe("recording a payment", () => {
  it("moves the end date forward by whole plan periods, ends the trial, and is audited", async () => {
    const s = await schoolOnPlan(10);
    const p = await record(s.schoolId, { periods: 2, amount: "3000" });
    expect(p.receiptNumber).toMatch(/^SUB-\d{6,}$/);
    expect(p.duplicate).toBe(false);

    const after = await sub(s.schoolId);
    expect(after.currentPeriodEnd.getTime()).toBe(addMonths(s.end, 8).getTime());
    expect(after.isTrial).toBe(false);

    const row = await db.subscriptionPayment.findUniqueOrThrow({ where: { id: p.id } });
    expect(row).toMatchObject({ amount: 300000, periods: 2, method: "MOBILE_MONEY", recordedById: staff.id, reversedAt: null });
    expect(row.previousPeriodEnd.getTime()).toBe(s.end.getTime());

    const audit = await db.auditLog.findFirstOrThrow({ where: { schoolId: s.schoolId, action: "platform.subscription.payment_recorded" } });
    expect(audit).toMatchObject({ actorUserId: staff.id, entityId: p.id });
    expect(audit.metadata).toMatchObject({ receiptNumber: p.receiptNumber, amount: 300000, periods: 2 });
  });

  it("counts from today when the end date has passed, so a read-only or locked school is back at once", async () => {
    const s = await schoolOnPlan(-20); // past the 14-day grace: locked
    const teacher = s.members.TEACHER.user.id;
    expect((await resolveTenant(db, { userId: teacher, requestedMembershipId: null })).kind).toBe("no-access");
    const before = Date.now();
    await record(s.schoolId);
    const end = (await sub(s.schoolId)).currentPeriodEnd.getTime();
    expect(end).toBeGreaterThanOrEqual(addMonths(new Date(before), 4).getTime());
    expect(end).toBeLessThanOrEqual(addMonths(new Date(), 4).getTime());
    expect((await resolveTenant(db, { userId: teacher, requestedMembershipId: null })).kind).toBe("ok");
  });

  it("the same form sent twice records one payment", async () => {
    const s = await schoolOnPlan();
    const form = payment();
    const [a, b] = await Promise.all([
      recordSubscriptionPayment(db, staff.id, s.schoolId, form),
      recordSubscriptionPayment(db, staff.id, s.schoolId, form),
    ]);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.data.receiptNumber).toBe(b.data.receiptNumber);
    expect([a.data.duplicate, b.data.duplicate].sort()).toEqual([false, true]);
    expect(await db.subscriptionPayment.count({ where: { schoolId: s.schoolId } })).toBe(1);
    expect((await sub(s.schoolId)).currentPeriodEnd.getTime()).toBe(addMonths(s.end, 4).getTime());
  });

  it("refuses bad input, a future date, a reused reference and a school with no subscription", async () => {
    const s = await schoolOnPlan();
    expect(await recordSubscriptionPayment(db, staff.id, s.schoolId, payment({ reference: "" }))).toMatchObject({
      ok: false,
      fieldErrors: { reference: expect.any(String) },
    });
    expect(await recordSubscriptionPayment(db, staff.id, s.schoolId, payment({ periods: 7, amount: "0" }))).toMatchObject({
      ok: false,
      fieldErrors: { periods: expect.any(String), amount: expect.any(String) },
    });
    const tomorrow = new Date(Date.now() + 2 * DAY).toISOString().slice(0, 10);
    expect(await recordSubscriptionPayment(db, staff.id, s.schoolId, payment({ paidOn: tomorrow }))).toMatchObject({
      ok: false,
      fieldErrors: { paidOn: expect.any(String) },
    });

    const t = tag();
    const first = await record(s.schoolId, { reference: `ab ${t} xyz` });
    const again = await recordSubscriptionPayment(db, staff.id, s.schoolId, payment({ reference: `AB${t.toUpperCase()}XYZ` }));
    expect(again).toMatchObject({ ok: false, fieldErrors: { reference: expect.stringContaining(first.receiptNumber) } });

    // Cash needs no reference.
    expect((await recordSubscriptionPayment(db, staff.id, s.schoolId, payment({ method: "CASH", reference: "" }))).ok).toBe(true);

    const bare = await createSchoolWithStaff(db);
    expect(await recordSubscriptionPayment(db, staff.id, bare.school.id, payment())).toMatchObject({ ok: false });
    expect(await db.subscriptionPayment.count({ where: { schoolId: bare.school.id } })).toBe(0);
  });
});

describe("reversing a payment", () => {
  it("puts the end date back; only the latest can be reversed; nothing is deleted", async () => {
    const s = await schoolOnPlan(10);
    const p1 = await record(s.schoolId);
    const p2 = await record(s.schoolId);

    expect(await reverseSubscriptionPayment(db, staff.id, p1.id, { reason: "Recorded twice" })).toMatchObject({ ok: false });
    expect(await reverseSubscriptionPayment(db, staff.id, p2.id, { reason: "no" })).toMatchObject({
      ok: false,
      fieldErrors: { reason: expect.any(String) },
    });

    expect((await reverseSubscriptionPayment(db, staff.id, p2.id, { reason: "Recorded twice" })).ok).toBe(true);
    expect((await sub(s.schoolId)).currentPeriodEnd.getTime()).toBe(addMonths(s.end, 4).getTime());
    expect((await sub(s.schoolId)).isTrial).toBe(false);
    expect(await reverseSubscriptionPayment(db, staff.id, p2.id, { reason: "Recorded twice" })).toMatchObject({ ok: false });

    // Now p1 is the latest; reversing it returns the school to its trial and end date.
    expect((await reverseSubscriptionPayment(db, staff.id, p1.id, { reason: "Wrong school" })).ok).toBe(true);
    const after = await sub(s.schoolId);
    expect(after.currentPeriodEnd.getTime()).toBe(s.end.getTime());
    expect(after.isTrial).toBe(true);

    const rows = await listSubscriptionPayments(db, staff.id, { schoolId: s.schoolId });
    expect(rows.map((r) => r.receiptNumber)).toEqual([p2.receiptNumber, p1.receiptNumber]);
    expect(rows.every((r) => r.reversed?.by === staff.name)).toBe(true);
    const actions = await db.auditLog.count({ where: { schoolId: s.schoolId, action: "platform.subscription.payment_reversed" } });
    expect(actions).toBe(2);
  });

  it("is refused once the end date was changed another way since", async () => {
    const s = await schoolOnPlan(10);
    const p = await record(s.schoolId);
    expect((await extendSubscription(db, staff.id, s.schoolId, { days: 7, reason: "Goodwill week" })).ok).toBe(true);
    const r = await reverseSubscriptionPayment(db, staff.id, p.id, { reason: "Recorded by mistake" });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("Give more days") });
    expect((await db.subscriptionPayment.findUniqueOrThrow({ where: { id: p.id } })).reversedAt).toBeNull();
  });
});

describe("what a school can see", () => {
  it("reads only its own payments, and cannot add or change any", async () => {
    const a = await schoolOnPlan();
    const b = await schoolOnPlan();
    const pa = await record(a.schoolId);
    await record(b.schoolId);

    const own = await listOwnSubscriptionPayments(db, a.schoolId);
    expect(own.map((p) => p.receiptNumber)).toEqual([pa.receiptNumber]);
    expect(Object.keys(own[0]).sort()).toEqual(
      ["amount", "currency", "id", "method", "newPeriodEnd", "paidOn", "periods", "planName", "receiptNumber", "reference", "reversed"].sort(),
    );

    // Unfiltered SQL inside the school's restricted connection: other schools' rows are invisible.
    const seen = await scopedDb(db, a.schoolId).$transaction(
      (tx) => tx.$queryRaw<{ schoolId: string }[]>`SELECT DISTINCT "schoolId" FROM "subscription_payments"`,
    );
    expect(seen.map((r) => r.schoolId)).toEqual([a.schoolId]);
    await expect(
      scopedDb(db, a.schoolId).$transaction((tx) => tx.$executeRaw`UPDATE "subscription_payments" SET "amount" = 1 WHERE "id" = ${pa.id}::uuid`),
    ).rejects.toThrow();
    await expect(
      scopedDb(db, a.schoolId).$transaction(
        (tx) => tx.$executeRaw`UPDATE "school_subscriptions" SET "currentPeriodEnd" = now() + interval '5 years'`,
      ),
    ).rejects.toThrow();
    expect((await db.subscriptionPayment.findUniqueOrThrow({ where: { id: pa.id } })).amount).toBe(150000);
  });
});
