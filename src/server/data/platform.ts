import "server-only";
import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { NotFoundError } from "@/server/errors";
import { requirePlatformAdmin } from "@/server/platform/guard";
import { getSchoolDetail, listSchools } from "@/server/services/platform";
import { listPlans } from "@/server/services/platform-billing";
import { listSubscriptionPayments } from "@/server/services/subscription-payments";

/** Page loaders for /platform. Each one checks the platform admin first. */

export async function loadPlatformSchools() {
  const actor = await requirePlatformAdmin("/platform");
  return { actor, schools: await listSchools(db, actor.userId) };
}

export async function loadPlatformSchool(schoolId: string) {
  const actor = await requirePlatformAdmin("/platform/schools");
  try {
    return await getSchoolDetail(db, actor.userId, schoolId);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}

export async function loadPlatformActor() {
  return requirePlatformAdmin("/platform");
}

export async function loadPlatformPlans() {
  const actor = await requirePlatformAdmin("/platform/plans");
  return listPlans(db, actor.userId);
}

/** One school's payments to IFALI (school page), or the latest across all schools (Payments page). */
export async function loadPlatformPayments(schoolId?: string) {
  const actor = await requirePlatformAdmin(schoolId ? "/platform/schools" : "/platform/payments");
  try {
    return await listSubscriptionPayments(db, actor.userId, schoolId ? { schoolId } : { take: 300 });
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}
