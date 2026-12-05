import "server-only";
import { cache } from "react";
import { navigationFor, type NavSection } from "@/config/navigation";
import { ROLE_LABELS } from "@/lib/labels";
import { db } from "@/server/db";
import { getTenantResolution, requireTenantContext } from "@/server/tenant/context";

const HEX = /^#[0-9a-fA-F]{6}$/;

export type ShellData = {
  schoolName: string;
  /** Validated #RRGGBB, or null to keep the IFALI default. */
  schoolColor: string | null;
  navigation: NavSection[];
  user: { name: string; email: string; roleLabel: string };
  canSwitch: boolean;
};

/**
 * Everything the app frame (sidebar + top bar) needs, for the signed-in membership.
 * Cached for the current request only, so the sidebar and top bar share one lookup.
 */
export const getShellData = cache(async (): Promise<ShellData> => {
  const ctx = await requireTenantContext();
  const [user, resolution] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { name: true, email: true } }),
    getTenantResolution(),
  ]);
  const color = ctx.school.primaryColor;
  return {
    schoolName: ctx.school.name,
    schoolColor: color && HEX.test(color) ? color : null,
    navigation: navigationFor(ctx.role, { includeDevTools: process.env.NODE_ENV === "development" }),
    user: { name: user.name, email: user.email, roleLabel: ROLE_LABELS[ctx.role] },
    canSwitch: (resolution && resolution.kind !== "no-access" ? resolution.choices.length : 0) > 1,
  };
});
