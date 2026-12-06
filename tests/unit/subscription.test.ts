import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GRACE_DAYS, addMonths, canMakeChanges, lockCutoff, subscriptionState } from "@/lib/subscription";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-06T12:00:00Z");
const at = (days: number) => new Date(now.getTime() + days * DAY);

describe("subscription state", () => {
  it("no subscription means no limits", () => {
    expect(subscriptionState(null, now)).toBeNull();
    expect(canMakeChanges(null)).toBe(true);
  });

  it("full use until the end date: trial or paid", () => {
    const trial = subscriptionState({ isTrial: true, currentPeriodEnd: at(10) }, now)!;
    expect(trial).toMatchObject({ state: "TRIAL", daysLeft: 10 });
    expect(canMakeChanges(trial)).toBe(true);
    expect(subscriptionState({ isTrial: false, currentPeriodEnd: at(0.2) }, now)).toMatchObject({ state: "ACTIVE", daysLeft: 1 });
  });

  it("read-only for 14 days after the end, counting down to the lock", () => {
    const justEnded = subscriptionState({ isTrial: true, currentPeriodEnd: at(0) }, now)!;
    expect(justEnded).toMatchObject({ state: "GRACE", daysLeft: GRACE_DAYS });
    expect(canMakeChanges(justEnded)).toBe(false);
    expect(subscriptionState({ isTrial: false, currentPeriodEnd: at(-13.5) }, now)).toMatchObject({ state: "GRACE", daysLeft: 1 });
  });

  it("locked once the grace period is over", () => {
    const locked = subscriptionState({ isTrial: false, currentPeriodEnd: at(-GRACE_DAYS) }, now)!;
    expect(locked).toMatchObject({ state: "LOCKED", daysLeft: 0 });
    expect(locked.graceEndsAt).toEqual(now);
    expect(canMakeChanges(locked)).toBe(false);
  });

  it("the sign-in cutoff agrees with the state", () => {
    const cutoff = lockCutoff(now);
    expect(subscriptionState({ isTrial: false, currentPeriodEnd: new Date(cutoff.getTime() + 1) }, now)?.state).toBe("GRACE");
    expect(subscriptionState({ isTrial: false, currentPeriodEnd: cutoff }, now)?.state).toBe("LOCKED");
  });
});

describe("read-only mode cannot be bypassed by a new action", () => {
  const dir = path.resolve(import.meta.dirname, "../../src/server/actions");
  const names = readdirSync(dir)
    .filter((f) => f.endsWith(".ts"))
    .flatMap((f) => [...readFileSync(path.join(dir, f), "utf8").matchAll(/runAction\("([^"]+)"/g)].map((m) => m[1]!));

  it("every action that stays open while read-only really exists, and only looks things up", async () => {
    const { READ_ONLY_ACTIONS } = await import("@/server/actions/run-action");
    for (const name of READ_ONLY_ACTIONS) {
      expect(names, name).toContain(name);
      expect(name, "read-only actions are searches and lookups").toMatch(/search|open_invoices/);
    }
    expect(names.length).toBeGreaterThan(40);
  });
});

describe("addMonths", () => {
  it("moves by calendar months and keeps the day where it exists", () => {
    expect(addMonths(new Date("2026-01-15T10:00:00Z"), 4).toISOString()).toBe("2026-05-15T10:00:00.000Z");
    expect(addMonths(new Date("2026-11-30T00:00:00Z"), 3).toISOString()).toBe("2027-02-28T00:00:00.000Z");
    expect(addMonths(new Date("2027-12-31T00:00:00Z"), 2).toISOString()).toBe("2028-02-29T00:00:00.000Z");
    expect(addMonths(new Date("2026-03-31T00:00:00Z"), 12).toISOString()).toBe("2027-03-31T00:00:00.000Z");
  });
});
