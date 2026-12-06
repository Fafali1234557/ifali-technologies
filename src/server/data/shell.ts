import "server-only";
import { cache } from "react";
import { navigationFor, type NavSection } from "@/config/navigation";
import { ROLE_LABELS } from "@/lib/labels";
import { db } from "@/server/db";
import { can } from "@/server/permissions/guard";
import { getCurrentPeriod, type CurrentPeriod } from "@/server/services/academic-calendar";
import { logoVersionFromKey } from "@/server/services/school-settings";
import { getTenantResolution, requireTenantContext } from "@/server/tenant/context";

const HEX = /^#[0-9a-fA-F]{6}$/;

export type ShellData = {
  schoolName: string;
  /** Validated #RRGGBB, or null to keep the IFALI default. */
  schoolColor: string | null;
  /** Validated #RRGGBB, or null to reuse the main colour. */
  schoolAccentColor: string | null;
  /** Address of the school's logo (served privately), or null to show initials. */
  logoUrl: string | null;
  /** Current academic year/term, for roles that may view the calendar. */
  period: CurrentPeriod | null;
  navigation: NavSection[];
  user: { name: string; email: string; roleLabel: string };
  canSwitch: boolean;
  /** IFALI staff: show a link to the platform area. */
  isPlatformAdmin: boolean;
};

/**
 * Everything the app frame (sidebar + top bar) needs, for the signed-in membership.
 * Cached for the current request only, so the sidebar and top bar share one lookup.
 */
export const getShellData = cache(async (): Promise<ShellData> => {
  const ctx = await requireTenantContext();
  const [user, resolution, period] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { name: true, email: true, platformRole: true } }),
    getTenantResolution(),
    can(ctx, "academic.view") ? getCurrentPeriod(db, ctx.schoolId) : null,
  ]);
  const hex = (c: string | null) => (c && HEX.test(c) ? c : null);
  const logoVersion = logoVersionFromKey(ctx.school.logoFileKey);
  return {
    schoolName: ctx.school.name,
    schoolColor: hex(ctx.school.primaryColor),
    schoolAccentColor: hex(ctx.school.secondaryColor),
    logoUrl: logoVersion ? `/api/files/logo?v=${logoVersion}` : null,
    period,
    navigation: navigationFor(ctx.role, { includeDevTools: process.env.NODE_ENV === "development" }),
    user: { name: user.name, email: user.email, roleLabel: ROLE_LABELS[ctx.role] },
    isPlatformAdmin: user.platformRole === "PLATFORM_ADMIN",
    canSwitch: (resolution && resolution.kind !== "no-access" ? resolution.choices.length : 0) > 1,
  };
});
