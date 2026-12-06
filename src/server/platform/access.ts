import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { ForbiddenError } from "@/server/errors";

/**
 * Who counts as IFALI platform staff.
 *
 * - The role lives on the user (User.platformRole), set only with the command-line script
 *   (scripts/grant-platform-admin.ts), never from the app itself.
 * - It is read FRESH from the database on every page and action, so removing it takes effect
 *   at once, even for someone who is already signed in.
 * - It gives NO access to any school's students, fees or payments: those pages still need a
 *   school membership. The platform area only shows what IFALI needs to run the service.
 */

export type PlatformActor = { userId: string; name: string; email: string };

/** The platform admin with this id, or null if the account is not (or no longer) one. */
export async function findPlatformActor(db: PrismaClient, userId: string): Promise<PlatformActor | null> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, platformRole: true } });
  if (!user || user.platformRole !== "PLATFORM_ADMIN") return null;
  return { userId: user.id, name: user.name, email: user.email };
}

/** For services: refuses (ForbiddenError) unless this user is a platform admin right now. */
export async function assertPlatformAdmin(db: PrismaClient, userId: string): Promise<PlatformActor> {
  const actor = await findPlatformActor(db, userId);
  if (!actor) throw new ForbiddenError("platform.admin");
  return actor;
}
