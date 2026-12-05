import { ForbiddenError } from "@/server/errors";
import type { TenantContext } from "@/server/tenant/resolve";
import { roleHasPermission, type Permission } from "./roles";

/** True if the current membership's role grants `permission`. Use for showing/hiding UI. */
export function can(ctx: Pick<TenantContext, "role">, permission: Permission): boolean {
  return roleHasPermission(ctx.role, permission);
}

/**
 * Throws ForbiddenError unless the current role grants `permission`.
 * Call this at the top of EVERY server action, route handler and protected page,
 * even if the button that leads there is already hidden from users without access.
 */
export function requirePermission(
  ctx: Pick<TenantContext, "role">,
  permission: Permission,
): void {
  if (!roleHasPermission(ctx.role, permission)) {
    throw new ForbiddenError(permission);
  }
}
