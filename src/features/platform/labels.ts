import type { BadgeTone } from "@/components/ui/badge";
import { formatMoney } from "@/lib/money";
import type { SubscriptionStateName } from "@/lib/subscription";

/** How a school's status is shown in the platform area. */
export const SCHOOL_STATUS_LABELS: Record<string, { label: string; tone: BadgeTone }> = {
  ACTIVE: { label: "Active", tone: "success" },
  SUSPENDED: { label: "Suspended", tone: "danger" },
  ARCHIVED: { label: "Archived", tone: "neutral" },
};

export const platformDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Africa/Accra",
});

/** "Starter: up to 200 students, GHS 1,500.00 per 4 months", for plan drop-downs. */
export function planOptionLabel(p: { name: string; studentLimit: number; price: number; periodMonths: number }): string {
  const period = p.periodMonths === 12 ? "year" : p.periodMonths === 1 ? "month" : `${p.periodMonths} months`;
  return `${p.name}: up to ${p.studentLimit.toLocaleString("en-US")} students, ${formatMoney(p.price)} per ${period}`;
}

export const SUBSCRIPTION_TONES: Record<SubscriptionStateName, BadgeTone> = {
  TRIAL: "brand",
  ACTIVE: "success",
  GRACE: "warning",
  LOCKED: "danger",
};
