import "server-only";
import { permissionsForPath } from "@/config/navigation";
import { writeAuditSafely } from "@/server/audit/audit";
import { db } from "@/server/db";
import { requireTenantContext } from "@/server/tenant/context";
import type { TenantContext } from "@/server/tenant/resolve";
import { roleHasPermission, type Permission } from "./roles";

export type PageAccess =
  | { allowed: true; ctx: TenantContext }
  | { allowed: false; ctx: TenantContext };

/**
 * Guard for a protected page. Signs-out and school selection are handled by
 * requireTenantContext (redirects). If the role lacks every listed permission,
 * the attempt is audited and the page must render <AccessDenied />.
 *
 * Pass either the page's menu address (its permissions come from the navigation
 * config, so menu and guard can never disagree) or an explicit permission list.
 */
export async function requirePageAccess(target: string | Permission[]): Promise<PageAccess> {
  const ctx = await requireTenantContext();
  const anyOf = typeof target === "string" ? permissionsForPath(target) : target;
  if (!anyOf || anyOf.length === 0) {
    throw new Error(`No permissions configured for page ${String(target)}`);
  }
  if (anyOf.some((p) => roleHasPermission(ctx.role, p))) return { allowed: true, ctx };

  await writeAuditSafely(db, {
    action: "access.denied.page",
    schoolId: ctx.schoolId,
    actorUserId: ctx.userId,
    entityType: "Page",
    entityId: typeof target === "string" ? target : anyOf.join(","),
    metadata: { role: ctx.role },
  });
  return { allowed: false, ctx };
}
