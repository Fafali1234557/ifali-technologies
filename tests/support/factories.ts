import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import type { MembershipStatus, SchoolRole, SchoolStatus } from "@/generated/prisma/enums";

/**
 * Test data builders. Every call uses fresh random names and emails, so tests never
 * collide with each other or with leftovers from earlier runs (the audit log is
 * append-only, so old test rows are kept rather than deleted).
 */
export const TEST_PASSWORD = "correct-horse-battery-staple";

const suffix = () => randomUUID().slice(0, 8);

export async function createSchool(db: PrismaClient, opts: { status?: SchoolStatus } = {}) {
  const s = suffix();
  return db.school.create({
    data: { name: `Test School ${s}`, slug: `test-school-${s}`, status: opts.status ?? "ACTIVE" },
  });
}

let cachedHash: string | undefined;

export async function createUser(db: PrismaClient, opts: { password?: string } = {}) {
  const s = suffix();
  const password = opts.password ?? TEST_PASSWORD;
  const hash =
    password === TEST_PASSWORD
      ? (cachedHash ??= await hashPassword(TEST_PASSWORD))
      : await hashPassword(password);
  const user = await db.user.create({
    data: { name: `Test User ${s}`, email: `user-${s}@ifali-tests.test`, emailVerified: true },
  });
  await db.account.create({
    data: { userId: user.id, providerId: "credential", accountId: user.id, password: hash },
  });
  return user;
}

export async function createMembership(
  db: PrismaClient,
  opts: { schoolId: string; userId: string; role: SchoolRole; status?: MembershipStatus },
) {
  return db.schoolMembership.create({
    data: {
      schoolId: opts.schoolId,
      userId: opts.userId,
      role: opts.role,
      status: opts.status ?? "ACTIVE",
    },
  });
}

/** A school with one user per role. */
export async function createSchoolWithStaff(db: PrismaClient) {
  const school = await createSchool(db);
  const roles: SchoolRole[] = ["SCHOOL_ADMIN", "TEACHER", "ACCOUNTANT", "PARENT"];
  const members = Object.fromEntries(
    await Promise.all(
      roles.map(async (role) => {
        const user = await createUser(db);
        const membership = await createMembership(db, { schoolId: school.id, userId: user.id, role });
        return [role, { user, membership }] as const;
      }),
    ),
  ) as Record<SchoolRole, { user: Awaited<ReturnType<typeof createUser>>; membership: Awaited<ReturnType<typeof createMembership>> }>;
  return { school, members };
}

/** The server-side context for one member of a school made by createSchoolWithStaff. */
export function contextFor(
  staff: Awaited<ReturnType<typeof createSchoolWithStaff>>,
  role: SchoolRole,
  schoolOverrides: Partial<{ primaryColor: string | null; secondaryColor: string | null; logoFileKey: string | null }> = {},
) {
  const m = staff.members[role];
  return {
    userId: m.user.id,
    membershipId: m.membership.id,
    schoolId: staff.school.id,
    role,
    school: {
      id: staff.school.id,
      name: staff.school.name,
      primaryColor: null,
      secondaryColor: null,
      logoFileKey: null,
      ...schoolOverrides,
    },
  };
}
