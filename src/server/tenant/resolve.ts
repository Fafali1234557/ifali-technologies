import type { PrismaClient } from "@/generated/prisma/client";
import { lockCutoff } from "@/lib/subscription";
import type { SchoolRole } from "@/generated/prisma/enums";

/**
 * Everything the server knows about *who* is acting and *for which school*.
 * It is built only from the server-side session and the database, never from
 * anything the browser sends.
 */
export type TenantContext = {
  readonly userId: string;
  readonly membershipId: string;
  readonly schoolId: string;
  readonly role: SchoolRole;
  readonly school: {
    readonly id: string;
    readonly name: string;
    readonly primaryColor: string | null;
    readonly secondaryColor: string | null;
    readonly logoFileKey: string | null;
  };
};

export type MembershipChoice = {
  readonly membershipId: string;
  readonly schoolId: string;
  readonly schoolName: string;
  readonly role: SchoolRole;
};

export type TenantResolution =
  | {
      readonly kind: "ok";
      readonly context: TenantContext;
      /** Every membership the user could switch to (including the current one). */
      readonly choices: readonly MembershipChoice[];
    }
  | { readonly kind: "choose"; readonly choices: readonly MembershipChoice[] }
  | { readonly kind: "no-access" };

/**
 * Works out which school membership a signed-in user is acting through.
 *
 * Only memberships that are ACTIVE, at a school that is ACTIVE and not locked for an
 * ended subscription (see src/lib/subscription.ts), count.
 * 1. If the session names a membership and it is one of those, use it.
 * 2. Otherwise, if the user has exactly one, use it.
 * 3. If they have several, they must choose.
 * 4. If they have none, they have no school access.
 *
 * Pure with respect to Next.js (takes the db client as an argument) so it can be
 * tested directly against the test database.
 */
export async function resolveTenant(
  db: PrismaClient,
  input: { userId: string; requestedMembershipId: string | null | undefined },
): Promise<TenantResolution> {
  const memberships = await db.schoolMembership.findMany({
    where: {
      userId: input.userId,
      status: "ACTIVE",
      // An active school whose subscription has not run out past its read-only grace period.
      school: {
        status: "ACTIVE",
        OR: [{ subscription: { is: null } }, { subscription: { is: { currentPeriodEnd: { gt: lockCutoff() } } } }],
      },
    },
    select: {
      id: true,
      role: true,
      school: {
        select: {
          id: true,
          name: true,
          primaryColor: true,
          secondaryColor: true,
          logoFileKey: true,
        },
      },
    },
    orderBy: [{ school: { name: "asc" } }, { role: "asc" }],
  });

  if (memberships.length === 0) return { kind: "no-access" };

  const choices: MembershipChoice[] = memberships.map((m) => ({
    membershipId: m.id,
    schoolId: m.school.id,
    schoolName: m.school.name,
    role: m.role,
  }));

  const chosen =
    (input.requestedMembershipId
      ? memberships.find((m) => m.id === input.requestedMembershipId)
      : undefined) ?? (memberships.length === 1 ? memberships[0] : undefined);

  if (!chosen) return { kind: "choose", choices };

  return {
    kind: "ok",
    choices,
    context: {
      userId: input.userId,
      membershipId: chosen.id,
      schoolId: chosen.school.id,
      role: chosen.role,
      school: chosen.school,
    },
  };
}
