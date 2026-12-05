"use server";

import { headers } from "next/headers";
import { auth } from "@/server/auth/auth";
import { readSessionUncached } from "@/server/auth/session";
import { db } from "@/server/db";
import { acceptInvitationAsExistingUser, acceptInvitationAsNewUser } from "@/server/services/invitations";
import { fail, ok, type ActionResult } from "@/server/services/result";
import { switchMembershipForCurrentSession } from "@/server/tenant/context";

/*
 * Public actions for the accept-invitation page. There is no school context yet:
 * the secret token in the link is what identifies the invitation, and the service
 * checks it (valid, unused, unexpired) inside a transaction.
 */

/** New person: create the account, join the school, and sign them in. */
export async function acceptAsNewUserAction(token: unknown, form: unknown): Promise<ActionResult> {
  try {
    const result = await acceptInvitationAsNewUser(db, { token, form });
    if (!result.ok) return result;
    const password = (form as { password: string }).password;
    // Sign in with the password they just chose (sets the session cookie).
    await auth.api.signInEmail({ body: { email: result.data.email, password }, headers: await headers() });
    return ok();
  } catch (error) {
    console.error("[action invite.accept.new] failed", error);
    return fail("Something went wrong. Please try again.");
  }
}

/** Signed-in person whose email matches: add the school to their account and switch to it. */
export async function acceptAsSignedInUserAction(token: unknown): Promise<ActionResult> {
  try {
    const session = await readSessionUncached();
    if (!session) return fail("Please sign in first.");
    const result = await acceptInvitationAsExistingUser(db, { token, userId: session.user.id });
    if (!result.ok) return result;
    await switchMembershipForCurrentSession(result.data.membershipId);
    return ok();
  } catch (error) {
    console.error("[action invite.accept.existing] failed", error);
    return fail("Something went wrong. Please try again.");
  }
}
