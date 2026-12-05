import "server-only";
import { getCurrentSession } from "@/server/auth/session";
import { db } from "@/server/db";
import { listOpenInvitations, lookupInvitation } from "@/server/services/invitations";
import { listMembers } from "@/server/services/members";
import type { SchoolRole } from "@/generated/prisma/enums";
import type { TenantContext } from "@/server/tenant/resolve";

/** Read-only loaders for the invitation and users pages (pages may not import the db). */

export async function loadInvitationPage(token: unknown) {
  const [invitation, session] = await Promise.all([lookupInvitation(db, token), getCurrentSession()]);
  return { invitation, signedInEmail: session?.user.email ?? null };
}

export function loadMembers(ctx: TenantContext, opts: { page: number; pageSize: number; q: string; role: SchoolRole | null }) {
  return listMembers(db, ctx, opts);
}

export function loadOpenInvitations(ctx: TenantContext) {
  return listOpenInvitations(db, ctx);
}
