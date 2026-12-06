import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { changePlanSchema, extendSubscriptionSchema, planSchema, startSubscriptionSchema } from "@/features/platform/schemas";
import { writeAudit } from "@/server/audit/audit";
import { NotFoundError } from "@/server/errors";
import { assertPlatformAdmin } from "@/server/platform/access";
import { parseIdOrNotFound } from "./ids";
import { fail, fromZodError, ok, type ActionResult } from "./result";

/**
 * IFALI's price plans and each school's subscription (Phase 11b). Platform admins only; every
 * function checks that first, fresh from the database. Plans and subscriptions are never deleted.
 * The rules for what a school may do with its subscription are in src/lib/subscription.ts.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
type Tx = Prisma.TransactionClient;

// ── Plans ───────────────────────────────────────────────────────

export type PlanRow = {
  id: string;
  name: string;
  description: string | null;
  studentLimit: number;
  price: number;
  periodMonths: number;
  isActive: boolean;
  schools: number;
};

export async function listPlans(db: PrismaClient, actorUserId: string): Promise<PlanRow[]> {
  await assertPlatformAdmin(db, actorUserId);
  const plans = await db.plan.findMany({
    orderBy: [{ isActive: "desc" }, { studentLimit: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      description: true,
      studentLimit: true,
      price: true,
      periodMonths: true,
      isActive: true,
      _count: { select: { subscriptions: true } },
    },
  });
  return plans.map(({ _count, ...p }) => ({ ...p, schools: _count.subscriptions }));
}

const NAME_TAKEN = {
  ok: false as const,
  error: "Another plan already has this name.",
  fieldErrors: { name: "Already used." },
};

async function nameTaken(db: PrismaClient, name: string, exceptId?: string): Promise<boolean> {
  const other = await db.plan.findFirst({
    where: {
      name: { equals: name, mode: "insensitive" },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  return other !== null;
}

export async function createPlan(db: PrismaClient, actorUserId: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  await assertPlatformAdmin(db, actorUserId);
  const parsed = planSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  if (await nameTaken(db, parsed.data.name)) return NAME_TAKEN;
  try {
    return await db.$transaction(async (tx) => {
      const plan = await tx.plan.create({
        data: parsed.data,
        select: { id: true },
      });
      await writeAudit(tx, {
        action: "platform.plan.created",
        actorUserId,
        entityType: "Plan",
        entityId: plan.id,
        metadata: { ...parsed.data },
      });
      return ok({ id: plan.id });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return NAME_TAKEN;
    throw error;
  }
}

/** Changes a plan. It applies to every school on it straight away (e.g. a new student limit). */
export async function updatePlan(db: PrismaClient, actorUserId: string, planId: unknown, input: unknown): Promise<ActionResult> {
  await assertPlatformAdmin(db, actorUserId);
  const id = parseIdOrNotFound(planId);
  const parsed = planSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  if (await nameTaken(db, parsed.data.name, id)) return NAME_TAKEN;
  try {
    return await db.$transaction(async (tx) => {
      const before = await tx.plan.findUnique({ where: { id } });
      if (!before) throw new NotFoundError();
      await tx.plan.update({ where: { id }, data: parsed.data });
      const changed = Object.fromEntries(
        (Object.keys(parsed.data) as (keyof typeof parsed.data)[])
          .filter((k) => before[k] !== parsed.data[k])
          .map((k) => [k, { from: before[k], to: parsed.data[k] }]),
      );
      await writeAudit(tx, {
        action: "platform.plan.updated",
        actorUserId,
        entityType: "Plan",
        entityId: id,
        metadata: { name: parsed.data.name, changed },
      });
      return ok();
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return NAME_TAKEN;
    throw error;
  }
}

/** Stops offering a plan (schools already on it keep it) or offers it again. */
export async function setPlanActive(db: PrismaClient, actorUserId: string, planId: unknown, active: unknown): Promise<ActionResult> {
  await assertPlatformAdmin(db, actorUserId);
  const id = parseIdOrNotFound(planId);
  if (typeof active !== "boolean") return fail("Something went wrong. Please try again.");
  return db.$transaction(async (tx) => {
    const plan = await tx.plan.findUnique({
      where: { id },
      select: { name: true, isActive: true },
    });
    if (!plan) throw new NotFoundError();
    if (plan.isActive === active) return ok();
    await tx.plan.update({ where: { id }, data: { isActive: active } });
    await writeAudit(tx, {
      action: "platform.plan.updated",
      actorUserId,
      entityType: "Plan",
      entityId: id,
      metadata: {
        name: plan.name,
        changed: { isActive: { from: plan.isActive, to: active } },
      },
    });
    return ok();
  });
}

// ── Subscriptions ───────────────────────────────────────────────

/** A plan that may be given to a school now, or a message for the form. */
async function offeredPlan(tx: Tx, planId: string): Promise<{ id: string; name: string } | null> {
  return tx.plan.findFirst({
    where: { id: planId, isActive: true },
    select: { id: true, name: true },
  });
}

const PLAN_NOT_OFFERED = {
  ok: false as const,
  error: "Choose a plan that is still offered.",
  fieldErrors: { planId: "Choose a plan." },
};

/**
 * Starts a free trial on a plan. Used when IFALI sets up a school, and for schools that were set
 * up before subscriptions existed. Pass the transaction the school is being created in, if any.
 */
export async function startTrialInTx(
  tx: Tx,
  actorUserId: string,
  schoolId: string,
  input: { planId: string; trialDays: number },
): Promise<ActionResult> {
  const plan = await offeredPlan(tx, input.planId);
  if (!plan) return PLAN_NOT_OFFERED;
  const currentPeriodEnd = new Date(Date.now() + input.trialDays * DAY_MS);
  await tx.schoolSubscription.create({
    data: { schoolId, planId: plan.id, isTrial: true, currentPeriodEnd },
  });
  await writeAudit(tx, {
    action: "platform.subscription.started",
    schoolId,
    actorUserId,
    entityType: "School",
    entityId: schoolId,
    metadata: {
      plan: plan.name,
      trialDays: input.trialDays,
      until: currentPeriodEnd.toISOString().slice(0, 10),
    },
  });
  return ok();
}

export async function startSubscription(db: PrismaClient, actorUserId: string, schoolId: unknown, input: unknown): Promise<ActionResult> {
  await assertPlatformAdmin(db, actorUserId);
  const id = parseIdOrNotFound(schoolId);
  const parsed = startSubscriptionSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  try {
    return await db.$transaction(async (tx) => {
      const school = await tx.school.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!school) throw new NotFoundError();
      return startTrialInTx(tx, actorUserId, id, parsed.data);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return fail("This school already has a subscription.");
    throw error;
  }
}

/** Moves a school to another plan. The end date stays as it is. */
export async function changeSchoolPlan(db: PrismaClient, actorUserId: string, schoolId: unknown, input: unknown): Promise<ActionResult> {
  await assertPlatformAdmin(db, actorUserId);
  const id = parseIdOrNotFound(schoolId);
  const parsed = changePlanSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  return db.$transaction(async (tx) => {
    const sub = await tx.schoolSubscription.findUnique({
      where: { schoolId: id },
      select: { planId: true, plan: { select: { name: true } } },
    });
    if (!sub) return fail("This school has no subscription yet. Start one first.");
    if (sub.planId === parsed.data.planId) return ok();
    const plan = await offeredPlan(tx, parsed.data.planId);
    if (!plan) return PLAN_NOT_OFFERED;
    await tx.schoolSubscription.update({
      where: { schoolId: id },
      data: { planId: plan.id },
    });
    await writeAudit(tx, {
      action: "platform.subscription.plan_changed",
      schoolId: id,
      actorUserId,
      entityType: "School",
      entityId: id,
      metadata: { from: sub.plan.name, to: plan.name },
    });
    return ok();
  });
}

/**
 * Gives a school more days (a longer trial, or goodwill). Counted from the current end date, or
 * from today if that is already past, so a read-only or locked school gets full use back at once.
 * Paying for a period is recorded as a payment instead (Phase 11c).
 */
export async function extendSubscription(
  db: PrismaClient,
  actorUserId: string,
  schoolId: unknown,
  input: unknown,
): Promise<ActionResult<{ until: string }>> {
  await assertPlatformAdmin(db, actorUserId);
  const id = parseIdOrNotFound(schoolId);
  const parsed = extendSubscriptionSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  return db.$transaction(async (tx) => {
    // Lock the row so two extensions at once both count.
    const rows = await tx.$queryRaw<{ currentPeriodEnd: Date }[]>`
      SELECT "currentPeriodEnd" FROM "school_subscriptions" WHERE "schoolId" = ${id}::uuid FOR UPDATE`;
    const current = rows[0]?.currentPeriodEnd;
    if (!current) return fail("This school has no subscription yet. Start one first.");
    const from = new Date(Math.max(current.getTime(), Date.now()));
    const until = new Date(from.getTime() + parsed.data.days * DAY_MS);
    await tx.schoolSubscription.update({
      where: { schoolId: id },
      data: { currentPeriodEnd: until },
    });
    await writeAudit(tx, {
      action: "platform.subscription.extended",
      schoolId: id,
      actorUserId,
      entityType: "School",
      entityId: id,
      metadata: {
        days: parsed.data.days,
        from: current.toISOString().slice(0, 10),
        until: until.toISOString().slice(0, 10),
        reason: parsed.data.reason,
      },
    });
    return ok({ until: until.toISOString() });
  });
}
