"use server";

import { revalidatePath } from "next/cache";
import { getServerEnv } from "@/lib/env";
import { db } from "@/server/db";
import { getEmailSender } from "@/server/email/email";
import { runPlatformAction } from "@/server/platform/guard";
import { createSchoolWithFirstAdmin, reactivateSchool, resendAdminInvitation, suspendSchool } from "@/server/services/platform";
import type { ActionResult } from "@/server/services/result";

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
