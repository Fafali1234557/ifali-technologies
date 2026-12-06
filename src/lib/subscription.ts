/**
 * What a school may do, given its subscription. One place for the rule (Phase 11b):
 *
 *   TRIAL / ACTIVE  until currentPeriodEnd        full use
 *   GRACE           for 14 days after that        read-only: everything can be viewed, nothing changed
 *   LOCKED          after the grace period        nobody can sign in to the school
 *
 * Nothing is ever deleted. Recording a payment or extending the subscription (IFALI) moves the
 * end date and the school is back to full use at once.
 *
 * A school with no subscription (only schools set up before Phase 11b) has no limits; the
 * platform area flags it so IFALI can set one up.
 */

export const GRACE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export type SubscriptionStateName = "TRIAL" | "ACTIVE" | "GRACE" | "LOCKED";

export type SubscriptionState = {
  state: SubscriptionStateName;
  /** End of full use (the paid or trial period). */
  endsAt: Date;
  /** End of the read-only grace period; after this the school is locked. */
  graceEndsAt: Date;
  /** Whole days (rounded up) until the next change: end of full use, or end of grace. 0 once locked. */
  daysLeft: number;
};

export function graceEnd(currentPeriodEnd: Date): Date {
  return new Date(currentPeriodEnd.getTime() + GRACE_DAYS * DAY_MS);
}

/** The earliest currentPeriodEnd a school may have and still be signed in to (for database queries). */
export function lockCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - GRACE_DAYS * DAY_MS);
}

export function subscriptionState(sub: { isTrial: boolean; currentPeriodEnd: Date } | null, now: Date = new Date()): SubscriptionState | null {
  if (!sub) return null;
  const endsAt = sub.currentPeriodEnd;
  const graceEndsAt = graceEnd(endsAt);
  const days = (until: Date) => Math.max(0, Math.ceil((until.getTime() - now.getTime()) / DAY_MS));
  if (now < endsAt)
    return {
      state: sub.isTrial ? "TRIAL" : "ACTIVE",
      endsAt,
      graceEndsAt,
      daysLeft: days(endsAt),
    };
  if (now < graceEndsAt) return { state: "GRACE", endsAt, graceEndsAt, daysLeft: days(graceEndsAt) };
  return { state: "LOCKED", endsAt, graceEndsAt, daysLeft: 0 };
}

/** Changes are allowed in every state except the read-only grace period (locked schools can't sign in). */
export function canMakeChanges(state: SubscriptionState | null): boolean {
  return state === null || state.state === "TRIAL" || state.state === "ACTIVE";
}

export const SUBSCRIPTION_STATE_LABELS: Record<SubscriptionStateName, string> = {
  TRIAL: "Free trial",
  ACTIVE: "Paid",
  GRACE: "Read-only (grace period)",
  LOCKED: "Locked (ended)",
};

/**
 * `from` moved forward by whole calendar months (UTC). A day that doesn't exist in the target
 * month becomes that month's last day: 31 Jan + 1 month = 28/29 Feb.
 */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

/** Most billing periods one subscription payment may cover. */
export const MAX_PERIODS_PER_PAYMENT = 6;
