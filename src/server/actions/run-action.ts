import "server-only";
import { writeAuditSafely } from "@/server/audit/audit";
import { db } from "@/server/db";
import { EmailNotConfiguredError } from "@/server/email/email";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import type { ActionResult } from "@/server/services/result";
import { canMakeChanges } from "@/lib/subscription";
import { READ_ONLY_MESSAGE, getSchoolPlan } from "@/server/services/subscription-access";
import { requireTenantContext } from "@/server/tenant/context";
import type { TenantContext } from "@/server/tenant/resolve";

/**
 * Actions that only look things up (search boxes). They keep working while a school is
 * read-only after its subscription ended. EVERY other action is refused then: a new action
 * is treated as a change unless it is added here.
 */
export const READ_ONLY_ACTIONS: ReadonlySet<string> = new Set([
  "invoice.student_search",
  "payment.student_search",
  "payment.open_invoices",
  "guardian.search",
]);

/**
 * Runs the body of a server action safely:
 * 1. works out who is acting and for which school, from the session only
 *    (signed-out users are redirected to sign-in);
 * 2. refuses changes while the school is read-only (subscription ended, grace period);
 * 3. runs the work (the service checks the permission itself);
 * 4. turns access errors into a calm message, and records refused attempts;
 * 5. never sends internal error details to the browser (they go to the server log).
 */
export async function runAction<T>(
  name: string,
  work: (ctx: TenantContext) => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  // Outside the try: its redirects must reach Next.js, not be swallowed below.
  const ctx = await requireTenantContext();
  try {
    if (!READ_ONLY_ACTIONS.has(name)) {
      const plan = await getSchoolPlan(db, ctx.schoolId);
      if (!canMakeChanges(plan?.status ?? null)) return { ok: false, error: READ_ONLY_MESSAGE };
    }
    return await work(ctx);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      await writeAuditSafely(db, {
        action: "access.denied.action",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "Action",
        entityId: name,
        metadata: { role: ctx.role, permission: error.permission ?? null },
      });
      return { ok: false, error: "You do not have permission to do this." };
    }
    if (error instanceof NotFoundError) {
      return { ok: false, error: "That item no longer exists. Refresh the page and try again." };
    }
    if (error instanceof EmailNotConfiguredError) {
      console.error(`[action ${name}] email is not configured`);
      return { ok: false, error: "Email sending isn't set up yet. Please contact IFALI support." };
    }
    console.error(`[action ${name}] failed`, error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}
