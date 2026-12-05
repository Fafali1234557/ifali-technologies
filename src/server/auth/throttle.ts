import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";

/**
 * Limits per ACCOUNT (email address), on top of Better Auth's limits per IP address.
 *
 * Why both: an attacker can spread password guesses over many IP addresses, and behind some
 * hosting set-ups the IP address can be faked. Counting by email stops guessing one person's
 * password no matter where the attempts come from.
 *
 * The counts come from the audit log, which already records every failed sign-in and every
 * reset email, so no extra table is needed.
 */

export const SIGN_IN_LOCK = { failures: 10, minutes: 15 } as const;
export const RESET_EMAILS = { max: 3, minutes: 60 } as const;

/** Our own "too many attempts" answer, so it isn't counted again as a wrong password. */
export const LOCKED_REASON = "ACCOUNT_LOCKED";

const since = (minutes: number) => new Date(Date.now() - minutes * 60 * 1000);

/** True when this email has had too many wrong passwords recently. Unknown emails lock the same way. */
export async function isSignInLocked(db: PrismaClient, email: string): Promise<boolean> {
  const failures = await db.auditLog.count({
    where: {
      action: "auth.sign_in.failed",
      createdAt: { gt: since(SIGN_IN_LOCK.minutes) },
      metadata: { path: ["attemptedEmail"], equals: email.toLowerCase() },
      NOT: [
        { metadata: { path: ["reason"], equals: LOCKED_REASON } },
        { metadata: { path: ["reason"], equals: "TOO_MANY_REQUESTS" } },
      ],
    },
  });
  return failures >= SIGN_IN_LOCK.failures;
}

/** True when this user has already been sent the maximum number of reset emails this hour. */
export async function tooManyResetEmails(db: PrismaClient, userId: string): Promise<boolean> {
  const sent = await db.auditLog.count({
    where: { action: "auth.password.reset_requested", actorUserId: userId, createdAt: { gt: since(RESET_EMAILS.minutes) } },
  });
  return sent >= RESET_EMAILS.max;
}
