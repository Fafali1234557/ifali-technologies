/**
 * DEVELOPMENT-ONLY demo data: two fictional schools with one account per role,
 * plus one parent who belongs to both schools (to exercise school switching).
 *
 * Safety:
 * - Refuses to run when NODE_ENV=production.
 * - Refuses to run against any database that is not on this computer.
 * - All names, emails and schools are fictional (.test email domain, reserved for testing).
 *
 * Passwords: every demo account uses SEED_DEMO_PASSWORD from your local .env file.
 *
 * Run with:  npm run db:seed
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { hashPassword } from "better-auth/crypto";
import { PrismaClient } from "../src/generated/prisma/client";
import type { SchoolRole } from "../src/generated/prisma/enums";

function fail(message: string): never {
  console.error(`\n[seed] ${message}\n`);
  process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL ?? fail("DATABASE_URL is not set.");
if (process.env.NODE_ENV === "production") fail("Refusing to seed demo data in production.");
const host = new URL(databaseUrl).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
  fail(`Refusing to seed a database that is not on this computer (host: ${host}).`);
}

const demoPassword = process.env.SEED_DEMO_PASSWORD ?? "";
if (demoPassword.length < 10) {
  fail("Set SEED_DEMO_PASSWORD (at least 10 characters) in .env before seeding.");
}

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

type DemoUser = { name: string; email: string; role: SchoolRole };

const schools: { slug: string; name: string; users: DemoUser[] }[] = [
  {
    slug: "demo-school-a",
    name: "Demo School A",
    users: [
      { name: "Ama Admin (Demo A)", email: "admin@school-a.ifali-demo.test", role: "SCHOOL_ADMIN" },
      { name: "Kofi Teacher (Demo A)", email: "teacher@school-a.ifali-demo.test", role: "TEACHER" },
      { name: "Efua Accountant (Demo A)", email: "accountant@school-a.ifali-demo.test", role: "ACCOUNTANT" },
      { name: "Yaw Parent (Demo A)", email: "parent@school-a.ifali-demo.test", role: "PARENT" },
    ],
  },
  {
    slug: "demo-school-b",
    name: "Demo School B",
    users: [
      { name: "Akosua Admin (Demo B)", email: "admin@school-b.ifali-demo.test", role: "SCHOOL_ADMIN" },
      { name: "Kwame Teacher (Demo B)", email: "teacher@school-b.ifali-demo.test", role: "TEACHER" },
      { name: "Abena Accountant (Demo B)", email: "accountant@school-b.ifali-demo.test", role: "ACCOUNTANT" },
      { name: "Kojo Parent (Demo B)", email: "parent@school-b.ifali-demo.test", role: "PARENT" },
    ],
  },
];

/** A parent with children at both schools. */
const multiSchoolParent = {
  name: "Esi Two-Schools Parent (Demo)",
  email: "parent@both-schools.ifali-demo.test",
};

/** IFALI staff: manages schools in /platform, and has no school of its own. */
const platformAdmin = { name: "Ifeoma Platform Admin (IFALI Demo)", email: "platform@ifali-demo.test" };

async function upsertUserWithPassword(name: string, email: string, passwordHash: string) {
  const user = await db.user.upsert({
    where: { email },
    update: { name },
    create: { name, email, emailVerified: true },
  });
  const existing = await db.account.findFirst({
    where: { userId: user.id, providerId: "credential" },
  });
  if (existing) {
    await db.account.update({ where: { id: existing.id }, data: { password: passwordHash } });
  } else {
    await db.account.create({
      data: { userId: user.id, providerId: "credential", accountId: user.id, password: passwordHash },
    });
  }
  return user;
}

async function ensureMembership(schoolId: string, userId: string, role: SchoolRole) {
  await db.schoolMembership.upsert({
    where: { schoolId_userId_role: { schoolId, userId, role } },
    update: { status: "ACTIVE" },
    create: { schoolId, userId, role, status: "ACTIVE" },
  });
}

async function main() {
  const passwordHash = await hashPassword(demoPassword);
  const schoolIds: string[] = [];

  for (const s of schools) {
    const school = await db.school.upsert({
      where: { slug: s.slug },
      update: { name: s.name },
      create: { slug: s.slug, name: s.name },
    });
    schoolIds.push(school.id);
    for (const u of s.users) {
      const user = await upsertUserWithPassword(u.name, u.email, passwordHash);
      await ensureMembership(school.id, user.id, u.role);
    }
    console.log(`[seed] ${s.name}: ${s.users.length} accounts`);
  }

  const both = await upsertUserWithPassword(multiSchoolParent.name, multiSchoolParent.email, passwordHash);
  for (const schoolId of schoolIds) await ensureMembership(schoolId, both.id, "PARENT");
  console.log("[seed] 1 parent linked to both schools");

  const staff = await upsertUserWithPassword(platformAdmin.name, platformAdmin.email, passwordHash);
  await db.user.update({ where: { id: staff.id }, data: { platformRole: "PLATFORM_ADMIN" } });
  console.log("[seed] 1 IFALI platform admin (no school access)");

  // Demo plans with made-up prices (development only; real prices are entered by IFALI).
  const day = 24 * 60 * 60 * 1000;
  const plans = [
    { name: "Starter (demo)", description: "Demo plan for small schools", studentLimit: 150, price: 150000, periodMonths: 4 },
    { name: "Standard (demo)", description: "Demo plan for most schools", studentLimit: 500, price: 300000, periodMonths: 4 },
  ];
  const planIds: string[] = [];
  for (const p of plans) {
    planIds.push((await db.plan.upsert({ where: { name: p.name }, update: p, create: p })).id);
  }
  // School A: on a free trial ending soon (shows the trial notice). School B: paid for 90 days.
  const subs = [
    { schoolId: schoolIds[0]!, planId: planIds[0]!, isTrial: true, currentPeriodEnd: new Date(Date.now() + 10 * day) },
    { schoolId: schoolIds[1]!, planId: planIds[1]!, isTrial: false, currentPeriodEnd: new Date(Date.now() + 90 * day) },
  ];
  for (const s of subs) {
    await db.schoolSubscription.upsert({ where: { schoolId: s.schoolId }, update: s, create: s });
  }
  console.log("[seed] 2 demo plans; Demo School A on a trial, Demo School B paid");
  console.log("[seed] Done. Sign in with any demo email and the SEED_DEMO_PASSWORD from .env.");
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
