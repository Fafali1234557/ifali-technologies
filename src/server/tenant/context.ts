import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getCurrentSession, readSessionUncached } from "@/server/auth/session";
import { db } from "@/server/db";
import { resolveTenant, type TenantContext, type TenantResolution } from "./resolve";
import { selectMembershipForSession } from "./select";

/**
 * Resolves the signed-in user's school membership for this request.
 * Returns null when nobody is signed in. Cached for the current request only.
 */
export const getTenantResolution = cache(async (): Promise<TenantResolution | null> => {
  const session = await getCurrentSession();
  if (!session) return null;
  return resolveTenant(db, {
    userId: session.user.id,
    requestedMembershipId: session.session.activeMembershipId,
  });
});

/**
 * The entry point for every protected page and server action.
 *
 * Returns the tenant context, or redirects:
 * - signed out              -> /sign-in
 * - several schools/roles   -> /select-school
 * - no active membership    -> /no-access
 *
 * The school ALWAYS comes from here, never from a form field, URL or request body.
 */
export async function requireTenantContext(): Promise<TenantContext> {
  const resolution = await getTenantResolution();
  if (!resolution) redirect("/sign-in");
  if (resolution.kind === "choose") redirect("/select-school");
  if (resolution.kind === "no-access") redirect("/no-access");
  return resolution.context;
}

/**
 * Switches the current session to another of the user's memberships.
 * The membership id is untrusted input; see selectMembershipForSession.
 * Returns false when not signed in or when the membership is not the user's.
 */
export async function switchMembershipForCurrentSession(membershipId: string): Promise<boolean> {
  // Uncached on purpose: the page rendered after this action's redirect must see
  // the updated session, not a copy cached before the change.
  const session = await readSessionUncached();
  if (!session) return false;
  return selectMembershipForSession(db, {
    sessionId: session.session.id,
    userId: session.user.id,
    membershipId,
  });
}
