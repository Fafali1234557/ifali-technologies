"use server";

import { revalidatePath } from "next/cache";
import { getServerEnv } from "@/lib/env";
import { db } from "@/server/db";
import { getEmailSender } from "@/server/email/email";
import { runPlatformAction } from "@/server/platform/guard";
import { createSchoolWithFirstAdmin, reactivateSchool, resendAdminInvitation, suspendSchool } from "@/server/services/platform";
import { changeSchoolPlan, createPlan, extendSubscription, setPlanActive, startSubscription, updatePlan } from "@/server/services/platform-billing";
import type { ActionResult } from "@/server/services/result";
import { recordSubscriptionPayment, reverseSubscriptionPayment } from "@/server/services/subscription-payments";

/*
 * Server actions for the IFALI platform area. Who is acting comes from the session, and
 * runPlatformAction checks they are a platform admin; the rules live in services/platform.ts.
 */

function deps() {
  return { db, sender: getEmailSender(), baseUrl: getServerEnv().BETTER_AUTH_URL };
}

function done<T>(result: ActionResult<T>): ActionResult<T> {
  if (result.ok) revalidatePath("/platform", "layout");
  return result;
}

export async function createSchoolAction(input: unknown) {
  return done(await runPlatformAction("platform.school.create", (actor) => createSchoolWithFirstAdmin(deps(), actor.userId, input)));
}

export async function resendAdminInviteAction(invitationId: unknown) {
  return done(await runPlatformAction("platform.invite.resend", (actor) => resendAdminInvitation(deps(), actor.userId, invitationId)));
}

export async function suspendSchoolAction(schoolId: unknown, input: unknown) {
  return done(await runPlatformAction("platform.school.suspend", (actor) => suspendSchool(db, actor.userId, schoolId, input)));
}

export async function reactivateSchoolAction(schoolId: unknown) {
  return done(await runPlatformAction("platform.school.reactivate", (actor) => reactivateSchool(db, actor.userId, schoolId)));
}

// ── Plans and subscriptions (Phase 11b) ─────────────────────────

export async function createPlanAction(input: unknown) {
  return done(await runPlatformAction("platform.plan.create", (actor) => createPlan(db, actor.userId, input)));
}

export async function updatePlanAction(planId: unknown, input: unknown) {
  return done(await runPlatformAction("platform.plan.update", (actor) => updatePlan(db, actor.userId, planId, input)));
}

export async function setPlanActiveAction(planId: unknown, active: unknown) {
  return done(await runPlatformAction("platform.plan.active", (actor) => setPlanActive(db, actor.userId, planId, active)));
}

export async function startSubscriptionAction(schoolId: unknown, input: unknown) {
  return done(await runPlatformAction("platform.subscription.start", (actor) => startSubscription(db, actor.userId, schoolId, input)));
}

export async function changeSchoolPlanAction(schoolId: unknown, input: unknown) {
  return done(await runPlatformAction("platform.subscription.plan", (actor) => changeSchoolPlan(db, actor.userId, schoolId, input)));
}

export async function extendSubscriptionAction(schoolId: unknown, input: unknown) {
  return done(await runPlatformAction("platform.subscription.extend", (actor) => extendSubscription(db, actor.userId, schoolId, input)));
}

export async function recordSubscriptionPaymentAction(schoolId: unknown, input: unknown) {
  return done(await runPlatformAction("platform.subscription.payment", (actor) => recordSubscriptionPayment(db, actor.userId, schoolId, input)));
}

export async function reverseSubscriptionPaymentAction(paymentId: unknown, input: unknown) {
  return done(
    await runPlatformAction("platform.subscription.reverse_payment", (actor) => reverseSubscriptionPayment(db, actor.userId, paymentId, input)),
  );
}
