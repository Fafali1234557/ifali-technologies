import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { TenantScopeError } from "@/server/errors";
import { APP_DB_ROLE, scopedDb } from "@/server/tenant/scoped-db";
import { createSchoolWithStaff } from "../support/factories";

/**
 * Layer 4 of tenant isolation: PostgreSQL Row-Level Security.
 * These tests deliberately write queries WITHOUT a school filter (raw SQL) to prove that the
 * database itself, not just our code, keeps schools apart.
 */
let A: Awaited<ReturnType<typeof createSchoolWithStaff>>;
let B: Awaited<ReturnType<typeof createSchoolWithStaff>>;

beforeAll(async () => {
  A = await createSchoolWithStaff(db);
  B = await createSchoolWithStaff(db);
});
afterAll(async () => {
  await db.$disconnect();
});

describe("every school-owned table is protected", () => {
  it("has Row-Level Security switched on with a policy for the app role", async () => {
    const rows = await db.$queryRaw<{ table: string; rls: boolean; policies: number }[]>`
      SELECT c.relname AS "table", c.relrowsecurity AS rls,
             (SELECT count(*)::int FROM pg_policies p WHERE p.tablename = c.relname AND ${APP_DB_ROLE} = ANY (p.roles)) AS policies
      FROM information_schema.columns col
      JOIN pg_class c ON c.relname = col.table_name AND c.relkind = 'r'
      JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
      WHERE col.table_schema = 'public' AND col.column_name = 'schoolId'`;
    expect(rows.length).toBeGreaterThanOrEqual(20);
    for (const r of rows) expect(r, r.table).toMatchObject({ rls: true, policies: 1 });
  });

  it("the app role cannot read passwords, sessions or sign-in tokens", async () => {
    const rows = await db.$queryRaw<{ t: string; ok: boolean }[]>`
      SELECT t, has_table_privilege(${APP_DB_ROLE}, t, 'SELECT') AS ok
      FROM unnest(ARRAY['accounts', 'sessions', 'verifications', 'rate_limits']) AS t`;
    expect(rows.every((r) => !r.ok)).toBe(true);
  });
});

describe("inside a scoped transaction", () => {
  it("runs as the restricted role, for one school", async () => {
    const [who] = await scopedDb(db, A.school.id).$transaction(
      (tx) => tx.$queryRaw<{ role: string; school: string }[]>`SELECT current_user AS role, current_setting('app.school_id') AS school`,
    );
    expect(who).toEqual({ role: APP_DB_ROLE, school: A.school.id });
  });

  it("an unfiltered query only sees this school's rows", async () => {
    const seen = await scopedDb(db, A.school.id).$transaction(
      (tx) => tx.$queryRaw<{ schoolId: string }[]>`SELECT DISTINCT "schoolId" FROM "school_memberships"`,
    );
    expect(seen.map((r) => r.schoolId)).toEqual([A.school.id]);
    const schools = await scopedDb(db, A.school.id).$transaction((tx) => tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "schools"`);
    expect(schools.map((s) => s.id)).toEqual([A.school.id]);
  });

  it("cannot update or delete another school's rows, even by id", async () => {
    const target = B.members.TEACHER.membership.id;
    const changed = await scopedDb(db, A.school.id).$transaction(
      (tx) => tx.$executeRaw`UPDATE "school_memberships" SET "status" = 'SUSPENDED' WHERE "id" = ${target}::uuid`,
    );
    expect(changed).toBe(0);
    const deleted = await scopedDb(db, A.school.id).$transaction(
      (tx) => tx.$executeRaw`DELETE FROM "school_memberships" WHERE "id" = ${target}::uuid`,
    );
    expect(deleted).toBe(0);
    expect((await db.schoolMembership.findUniqueOrThrow({ where: { id: target } })).status).toBe("ACTIVE");
  });

  it("cannot insert a row for another school", async () => {
    await expect(
      scopedDb(db, A.school.id).$transaction(
        (tx) => tx.$executeRaw`INSERT INTO "fee_categories" ("id", "schoolId", "name", "updatedAt") VALUES (gen_random_uuid(), ${B.school.id}::uuid, 'Sneaky', now())`,
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("the role and school end with the transaction", async () => {
    await scopedDb(db, A.school.id).$transaction((tx) => tx.$queryRaw`SELECT 1`);
    const [after] = await db.$queryRaw<{ role: string; school: string | null }[]>`
      SELECT current_user AS role, NULLIF(current_setting('app.school_id', true), '') AS school`;
    expect(after!.role).not.toBe(APP_DB_ROLE);
    expect(after!.school).toBeNull();
  });
});

describe("single scoped queries", () => {
  it("each runs as the restricted role too", async () => {
    // A single query is its own transaction under RLS; the app filter and the database agree.
    const members = await scopedDb(db, A.school.id).schoolMembership.findMany({ where: { schoolId: A.school.id } });
    expect(members.length).toBeGreaterThan(0);
    expect(new Set(members.map((m) => m.schoolId))).toEqual(new Set([A.school.id]));
  });

  it("raw SQL outside a transaction is refused", () => {
    expect(() => scopedDb(db, A.school.id).$queryRaw`SELECT 1`).toThrow(TenantScopeError);
    expect(() => scopedDb(db, A.school.id).$executeRawUnsafe("SELECT 1")).toThrow(TenantScopeError);
  });
});

describe("with no school set", () => {
  it("the restricted role sees nothing (fails closed)", async () => {
    const count = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('role', ${APP_DB_ROLE}, true)`;
      return tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "students"`;
    });
    expect(count[0]!.n).toBe(0);
  });
});
