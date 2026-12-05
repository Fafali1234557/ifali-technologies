import type { PrismaClient } from "@/generated/prisma/client";
import { writeAudit } from "@/server/audit/audit";
import { resolveTenant } from "./resolve";

/**
 * Switches a session to one of the user's own memberships.
 *
 * The membership id comes from the browser, so it is treated as untrusted: it is
 * accepted only if it is one of THIS user's ACTIVE memberships at an ACTIVE school.
 * Anything else is refused and audited. Returns true when the switch happened.
 */
export async function selectMembershipForSession(
  db: PrismaClient,
  input: { sessionId: string; userId: string; membershipId: string },
): Promise<boolean> {
  const resolution = await resolveTenant(db, {
    userId: input.userId,
    requestedMembershipId: input.membershipId,
  });

  const allowed =
    resolution.kind === "ok" && resolution.context.membershipId === input.membershipId;

  if (!allowed) {
    await writeAudit(db, {
      action: "tenant.access.denied",
      actorUserId: input.userId,
      entityType: "SchoolMembership",
      entityId: input.membershipId,
      metadata: { reason: "membership_not_available_to_user" },
    });
    return false;
  }

  await db.$transaction(async (tx) => {
    // Matching on both id and userId means a session can only ever be changed by its owner.
    const updated = await tx.session.updateMany({
      where: { id: input.sessionId, userId: input.userId },
      data: { activeMembershipId: input.membershipId },
    });
    if (updated.count !== 1) throw new Error("Session not found for this user");
    await writeAudit(tx, {
      action: "tenant.membership.selected",
      actorUserId: input.userId,
      schoolId: resolution.context.schoolId,
      entityType: "SchoolMembership",
      entityId: input.membershipId,
    });
  });
  return true;
}
