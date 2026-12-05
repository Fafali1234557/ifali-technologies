"use server";

import { revalidatePath } from "next/cache";
import { getServerEnv } from "@/lib/env";
import { runAction } from "@/server/actions/run-action";
import { db } from "@/server/db";
import { getEmailSender } from "@/server/email/email";
import { createInvitation, resendInvitation, revokeInvitation } from "@/server/services/invitations";
import { setMembershipStatus } from "@/server/services/members";
import type { ActionResult } from "@/server/services/result";

/*
 * Server actions for the "Users & access" page. The school always comes from the
 * session (runAction); the rules live in src/server/services/invitations.ts and members.ts.
 */

function sendDeps() {
  return { db, sender: getEmailSender(), baseUrl: getServerEnv().BETTER_AUTH_URL };
}

function done<T>(result: ActionResult<T>): ActionResult<T> {
  if (result.ok) revalidatePath("/users");
  return result;
}

export async function inviteAction(input: unknown) {
  return done(await runAction("users.invite", (ctx) => createInvitation(sendDeps(), ctx, input)));
}

export async function resendInviteAction(invitationId: unknown) {
  return done(await runAction("users.invite.resend", (ctx) => resendInvitation(sendDeps(), ctx, invitationId)));
}

export async function revokeInviteAction(invitationId: unknown) {
  return done(await runAction("users.invite.revoke", (ctx) => revokeInvitation(db, ctx, invitationId)));
}

export async function suspendMemberAction(membershipId: unknown) {
  return done(await runAction("users.suspend", (ctx) => setMembershipStatus(db, ctx, membershipId, "SUSPENDED")));
}

export async function reactivateMemberAction(membershipId: unknown) {
  return done(await runAction("users.reactivate", (ctx) => setMembershipStatus(db, ctx, membershipId, "ACTIVE")));
}
