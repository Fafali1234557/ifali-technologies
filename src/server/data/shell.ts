import "server-only";
import { cache } from "react";
import { navigationFor, type NavSection } from "@/config/navigation";
import { ROLE_LABELS } from "@/lib/labels";
import { db } from "@/server/db";
import { can } from "@/server/permissions/guard";
import { getCurrentPeriod, type CurrentPeriod } from "@/server/services/academic-calendar";
import { getSchoolPlan } from "@/server/services/subscription-access";
import { logoVersionFromKey } from "@/server/services/school-settings";
import { getTenantResolution, requireTenantContext } from "@/server/tenant/context";
import type { TenantContext } from "@/server/tenant/resolve";
import { listOwnSubscriptionPayments } from "@/server/services/subscription-payments";
import { scopedDb } from "@/server/tenant/scoped-db";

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

export type SubscriptionNotice = { tone: "info" | "warning"; title: string; text: string };

const noticeDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Accra" });

/**
 * A notice above every page about the school's subscription, or null:
 * - read-only grace period: to all staff (their changes are being refused, they need to know why);
 * - trial or paid period ending within 14 days: to school admins only.
 * Parents never see billing notices.
 */
export const getSubscriptionNotice = cache(async (): Promise<SubscriptionNotice | null> => {
  const ctx = await requireTenantContext();
  if (ctx.role === "PARENT") return null;
  const plan = await getSchoolPlan(db, ctx.schoolId);
  if (!plan) return null;
  const { state, endsAt, graceEndsAt, daysLeft } = plan.status;
  const days = `${daysLeft} day${daysLeft === 1 ? "" : "s"}`;
  if (state === "GRACE") {
    return {
      tone: "warning",
      title: "Read-only: your school's subscription has ended",
      text: `It ended on ${noticeDate.format(endsAt)}. You can still view everything, but changes can't be saved. On ${noticeDate.format(graceEndsAt)} sign-in to the school stops until it is renewed. Nothing is deleted. Please contact IFALI to renew.`,
    };
  }
  if (ctx.role !== "SCHOOL_ADMIN" || daysLeft > 14) return null;
  if (state === "TRIAL") {
    return {
      tone: "info",
      title: `Free trial: ${days} left`,
      text: `Your trial of the ${plan.planName} plan ends on ${noticeDate.format(endsAt)}. Contact IFALI to subscribe and keep full use.`,
    };
  }
  if (state === "ACTIVE") {
    return {
      tone: "info",
      title: `Subscription ends in ${days}`,
      text: `Your ${plan.planName} subscription is paid until ${noticeDate.format(endsAt)}. Contact IFALI to renew.`,
    };
  }
  return null;
});

/** The school's plan and how many of its student places are used, for the settings page. */
export async function loadSchoolPlanSummary(ctx: TenantContext) {
  const plan = await getSchoolPlan(db, ctx.schoolId);
  if (!plan) return null;
  const currentStudents = await scopedDb(db, ctx.schoolId).student.count({ where: { schoolId: ctx.schoolId, admissionStatus: "ADMITTED" } });
  const payments = await listOwnSubscriptionPayments(db, ctx.schoolId);
  return {
    ...plan,
    currentStudents,
    payments,
    endsOn: noticeDate.format(plan.status.endsAt),
    graceEndsOn: noticeDate.format(plan.status.graceEndsAt),
  };
}
