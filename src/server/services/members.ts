import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { MembershipStatus, SchoolRole } from "@/generated/prisma/enums";
import { writeAudit } from "@/server/audit/audit";
import { NotFoundError } from "@/server/errors";
import { requirePermission } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";
import { parseIdOrNotFound } from "./ids";
import { fail, ok, type ActionResult } from "./result";

/**
 * The people in ONE school and their access.
 *
 * Access is removed by SUSPENDING a membership, never by deleting it, so the history
 * of who did what stays intact. A suspended member loses access to this school at
 * their very next click (every request re-checks the membership).
 */

const MANAGE = "users.manage" as const;

export type MemberView = {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  role: SchoolRole;
  status: MembershipStatus;
  joinedAt: string;
  isYou: boolean;
};

export async function listMembers(
  db: PrismaClient,
  ctx: TenantContext,
  opts: { page: number; pageSize: number; q: string; role: SchoolRole | null },
): Promise<{ members: MemberView[]; total: number }> {
  requirePermission(ctx, MANAGE);
  const where: Prisma.SchoolMembershipWhereInput = {
    schoolId: ctx.schoolId,
    status: { in: ["ACTIVE", "SUSPENDED"] },
    ...(opts.role ? { role: opts.role } : {}),
    ...(opts.q
      ? {
          user: {
            OR: [
              { name: { contains: opts.q, mode: "insensitive" } },
              { email: { contains: opts.q, mode: "insensitive" } },
            ],
          },
        }
      : {}),
  };
  const sdb = scopedDb(db, ctx.schoolId);
  const [rows, total] = await Promise.all([
    sdb.schoolMembership.findMany({
      where,
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
      include: { user: { select: { name: true, email: true } } },
    }),
    sdb.schoolMembership.count({ where }),
  ]);
  return {
    total,
    members: rows.map((m) => ({
      membershipId: m.id,
      userId: m.userId,
      name: m.user.name,
      email: m.user.email,
      role: m.role,
      status: m.status,
      joinedAt: m.createdAt.toISOString(),
      isYou: m.userId === ctx.userId,
    })),
  };
}

/**
 * Suspends or reactivates one membership.
 * Refuses to change your own access, and to suspend the school's last active admin
 * (otherwise nobody could manage the school any more).
 */
export async function setMembershipStatus(
  db: PrismaClient,
  ctx: TenantContext,
  membershipId: unknown,
  status: "ACTIVE" | "SUSPENDED",
): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(membershipId);

  // Serializable: two admins suspending each other at the same moment cannot both succeed.
  return scopedDb(db, ctx.schoolId).$transaction(
    async (tx) => {
      const membership = await tx.schoolMembership.findUnique({
        where: { id, schoolId: ctx.schoolId },
        include: { user: { select: { email: true } } },
      });
      if (!membership || membership.status === "INVITED") throw new NotFoundError();
      if (membership.userId === ctx.userId) return fail("You cannot change your own access. Ask another administrator.");
      if (membership.status === status) return ok();

      if (status === "SUSPENDED" && membership.role === "SCHOOL_ADMIN") {
        const otherAdmins = await tx.schoolMembership.count({
          where: { schoolId: ctx.schoolId, role: "SCHOOL_ADMIN", status: "ACTIVE", id: { not: id } },
        });
        if (otherAdmins === 0) return fail("The school must keep at least one active administrator.");
      }

      await tx.schoolMembership.update({ where: { id, schoolId: ctx.schoolId }, data: { status } });
      await writeAudit(tx, {
        action: status === "SUSPENDED" ? "membership.suspended" : "membership.reactivated",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "SchoolMembership",
        entityId: id,
        metadata: { email: membership.user.email, role: membership.role },
      });
      return ok();
    },
    { isolationLevel: "Serializable" },
  );
}
