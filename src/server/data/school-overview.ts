import "server-only";
import type { SchoolRole } from "@/generated/prisma/enums";
import { can } from "@/server/permissions/guard";
import { db } from "@/server/db";
import type { TenantContext } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";

export type SchoolOverview = {
  user: { name: string; email: string };
  /** Active members per role. Only included for roles allowed to manage users. */
  memberCounts: Partial<Record<SchoolRole, number>> | null;
};

/** Real numbers from the database for the signed-in user's own school. */
export async function getSchoolOverview(ctx: TenantContext): Promise<SchoolOverview> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: ctx.userId },
    select: { name: true, email: true },
  });

  if (!can(ctx, "users.manage")) return { user, memberCounts: null };

  const schoolDb = scopedDb(db, ctx.schoolId);
  const rows = await schoolDb.schoolMembership.groupBy({
    by: ["role"],
    where: { schoolId: ctx.schoolId, status: "ACTIVE" },
    _count: { _all: true },
  });

  const memberCounts: Partial<Record<SchoolRole, number>> = {};
  for (const row of rows) memberCounts[row.role] = row._count._all;
  return { user, memberCounts };
}
