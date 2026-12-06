import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { subscriptionState, type SubscriptionState } from "@/lib/subscription";
import type { ScopedTx } from "@/server/tenant/scoped-db";

/**
 * How the subscription rules (src/lib/subscription.ts) are applied inside the school's app:
 * - read-only grace period: runAction refuses every change (src/server/actions/run-action.ts);
 * - locked: resolveTenant does not let anyone into the school (src/server/tenant/resolve.ts);
 * - student limit: checked here, inside the same transaction that admits a student.
 */

export type SchoolPlanView = {
  planName: string;
  studentLimit: number;
  isTrial: boolean;
  status: SubscriptionState;
};

/** The school's subscription as the school sees it, or null if it has none (no limits). */
export async function getSchoolPlan(db: PrismaClient, schoolId: string): Promise<SchoolPlanView | null> {
  const sub = await db.schoolSubscription.findUnique({
    where: { schoolId },
    select: {
      isTrial: true,
      currentPeriodEnd: true,
      plan: { select: { name: true, studentLimit: true } },
    },
  });
  const status = subscriptionState(sub);
  if (!sub || !status) return null;
  return {
    planName: sub.plan.name,
    studentLimit: sub.plan.studentLimit,
    isTrial: sub.isTrial,
    status,
  };
}

export const READ_ONLY_MESSAGE =
  "Your school's subscription has ended, so IFALI SMS is read-only for now: you can view everything, but not make changes. Please contact IFALI to renew.";

/**
 * Call inside the transaction that is about to make one more student ADMITTED.
 * Returns a message if the plan's limit of current students is already reached, otherwise null.
 *
 * Two admissions at the same moment can't both squeeze past the limit: the first one takes a
 * per-school lock that the second waits for, until the first transaction ends.
 */
export async function studentLimitProblem(tx: ScopedTx, schoolId: string): Promise<string | null> {
  await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${`student-limit:${schoolId}`}, 0))) AS l`;
  const sub = await tx.schoolSubscription.findUnique({
    where: { schoolId },
    select: { plan: { select: { studentLimit: true } } },
  });
  if (!sub) return null;
  const limit = sub.plan.studentLimit;
  const current = await tx.student.count({
    where: { schoolId, admissionStatus: "ADMITTED" },
  });
  if (current < limit) return null;
  return `Your plan allows up to ${limit.toLocaleString("en-US")} current students, and you have ${current.toLocaleString("en-US")}. Withdraw a student who has left, or ask IFALI about a bigger plan.`;
}
