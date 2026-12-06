import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { getCurrentPeriod } from "@/server/services/academic-calendar";
import { getAdminDashboard, getFinanceDashboard, getTeacherDashboard } from "@/server/services/dashboards";
import { createAcademicYear, setCurrentAcademicYear } from "@/server/services/academic-calendar";
import { createClass } from "@/server/services/classes";
import { contextFor, createSchoolWithStaff } from "../support/factories";

/**
 * Regression test for "Transaction API error: Unable to start a transaction in the given time"
 * on the dashboard. Each school-scoped query borrows a database connection for its transaction
 * (Row-Level Security), and the dashboard used to fire about 11 of them at once, 7 connections
 * for one page view. A few dashboards together emptied the pool of 10.
 *
 * Uses a client with Prisma's DEFAULT limits (wait 2 s for a connection, 5 s per transaction),
 * so a regression shows up here even though the app itself allows a little more.
 */
type Staff = Awaited<ReturnType<typeof createSchoolWithStaff>>;
let A: Staff;
let B: Staff;
let strict: PrismaClient;

/** The most connections busy at once (other than our own watcher) while `work` runs. */
async function peakConnections<T>(work: () => Promise<T>): Promise<{ result: T; peak: number }> {
  let peak = 0;
  let done = false;
  const watcher = (async () => {
    while (!done) {
      const [r] = await db.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND state <> 'idle' AND pid <> pg_backend_pid()`;
      peak = Math.max(peak, r!.n);
      await new Promise((res) => setTimeout(res, 2));
    }
  })();
  try {
    const result = await work();
    return { result, peak };
  } finally {
    done = true;
    await watcher;
  }
}

beforeAll(async () => {
  strict = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL!, max: 10 }) });
  A = await createSchoolWithStaff(db);
  B = await createSchoolWithStaff(db);
  const admin = contextFor(A, "SCHOOL_ADMIN");
  const year = await createAcademicYear(db, admin, { name: "2026/2027", startDate: "2026-09-01", endDate: "2027-07-31" });
  if (!year.ok) throw new Error(year.error);
  await setCurrentAcademicYear(db, admin, year.data.id);
  await createClass(db, admin, { academicYearId: year.data.id, name: "Load test class" });
});
afterAll(async () => {
  await strict.$disconnect();
  await db.$disconnect();
});

describe("dashboard database load", () => {
  it("one dashboard uses one database connection", async () => {
    const { peak } = await peakConnections(() => getAdminDashboard(strict, contextFor(A, "SCHOOL_ADMIN")));
    // Was 7 before the fix. The watcher can only under-count, never over-count.
    expect(peak).toBeLessThanOrEqual(1);
  });

  it("the top bar's year and term lookup uses one connection", async () => {
    const { result, peak } = await peakConnections(() => getCurrentPeriod(strict, A.school.id));
    expect(result.yearName).toBe("2026/2027");
    expect(peak).toBeLessThanOrEqual(1);
  });

  it("30 dashboards at once, across two schools and three roles, all succeed with correct numbers", async () => {
    const jobs = Array.from({ length: 30 }, (_, i) => {
      const school = i % 2 === 0 ? A : B;
      switch (i % 3) {
        case 0:
          return getAdminDashboard(strict, contextFor(school, "SCHOOL_ADMIN")).then((d) => ({ school, kind: "admin", d }) as const);
        case 1:
          return getFinanceDashboard(strict, contextFor(school, "ACCOUNTANT")).then((d) => ({ school, kind: "finance", d }) as const);
        default:
          return getTeacherDashboard(strict, contextFor(school, "TEACHER")).then((d) => ({ school, kind: "teacher", d }) as const);
      }
    });
    const results = await Promise.allSettled(jobs);
    const failures = results.filter((r) => r.status === "rejected");
    expect(failures).toEqual([]);

    // Each school still sees only its own figures.
    for (const r of results) {
      if (r.status !== "fulfilled") continue;
      const { school, kind, d } = r.value;
      if (kind === "admin") {
        expect(d.classes).toEqual(school === A ? { current: 1, withoutClassTeacher: 1 } : null);
        expect(d.staff).toMatchObject({ teachers: 1, accountants: 1, parents: 1, admins: 1 });
      }
      if (kind === "finance") expect(d.period?.yearName ?? null).toBe(school === A ? "2026/2027" : null);
      if (kind === "teacher") expect(d.classes).toEqual([]);
    }
  });
});
