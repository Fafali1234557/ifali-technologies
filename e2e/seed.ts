/**
 * Creates a fresh, fictional school in the TEST database for the browser tests, and writes the
 * sign-in details and record ids to e2e/.data/fixture.json (git-ignored).
 *
 * Run by e2e/global-setup.ts in its own Node process, using the app's real services, so the
 * data is exactly what the app itself would create. Never touches the development database.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { applyTestDatabaseEnv } from "../tests/support/test-env";
import { TEST_PASSWORD, contextFor, createMembership, createSchoolWithStaff, createUser } from "../tests/support/factories";

async function must<T>(p: Promise<{ ok: true; data: T } | { ok: false; error: string; fieldErrors?: Record<string, string> }>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.fieldErrors ?? {})}`);
  return r.data;
}

async function main() {
  const url = applyTestDatabaseEnv();
  process.env.BETTER_AUTH_URL = process.env.E2E_BASE_URL ?? "http://localhost:3100";
  const { createPrismaClient } = await import("../src/server/db");
  const { createAcademicYear, setCurrentAcademicYear } = await import("../src/server/services/academic-calendar");
  const { assignTeacher, createClass } = await import("../src/server/services/classes");
  const { createAdmission, getStudent } = await import("../src/server/services/students");
  const { setGuardianPortalAccess } = await import("../src/server/services/parent-portal");
  const { createInvoice } = await import("../src/server/services/invoices");
  const db = createPrismaClient(url);

  const staff = await createSchoolWithStaff(db);
  const admin = contextFor(staff, "SCHOOL_ADMIN");
  const acc = contextFor(staff, "ACCOUNTANT");
  const otherUser = await createUser(db);
  const otherParent = await createMembership(db, { schoolId: staff.school.id, userId: otherUser.id, role: "PARENT" });

  const year = (await must(createAcademicYear(db, admin, { name: "2026/2027", startDate: "2026-09-01", endDate: "2027-07-31" }))).id;
  await must(setCurrentAcademicYear(db, admin, year));
  const classId = (await must(createClass(db, admin, { academicYearId: year, name: "Basic 5 E2E" }))).id;
  await must(assignTeacher(db, admin, classId, { membershipId: staff.members.TEACHER.membership.id, isClassTeacher: true }));

  async function family(firstName: string, membershipId: string, cedis: string) {
    const id = (
      await must(
        createAdmission(db, admin, {
          firstName,
          lastName: "Mensah",
          dateOfBirth: "2016-03-01",
          admissionDate: "2026-09-01",
          guardian: { fullName: `${firstName}'s father`, phone: "0240000001", relationship: "Father" },
          admitNow: true,
          classId,
        }),
      )
    ).id;
    const guardian = (await getStudent(db, admin, id)).guardians[0]!.guardianId;
    await must(setGuardianPortalAccess(db, admin, guardian, membershipId));
    const invoice = await must(
      createInvoice(db, acc, {
        studentId: id,
        feeStructureId: "",
        title: "Term 1 fees",
        lines: [{ feeCategoryId: "", description: "Tuition", amount: cedis }],
        discount: { type: "none" },
        issueDate: "2026-09-07",
        dueDate: "2027-01-15",
      }),
    );
    const inv = await db.studentInvoice.findUniqueOrThrow({ where: { id: invoice.id }, select: { invoiceNumber: true } });
    return { id, name: `${firstName} Mensah`, invoiceId: invoice.id, invoiceNumber: inv.invoiceNumber };
  }

  const mine = await family("Kojo", staff.members.PARENT.membership.id, "1200");
  const theirs = await family("Adjoa", otherParent.id, "900");

  // IFALI staff with no school of their own.
  const platformUser = await createUser(db);
  await db.user.update({ where: { id: platformUser.id }, data: { platformRole: "PLATFORM_ADMIN" } });

  const fixture = {
    password: TEST_PASSWORD,
    schoolName: staff.school.name,
    className: "Basic 5 E2E",
    admin: staff.members.SCHOOL_ADMIN.user.email,
    accountant: staff.members.ACCOUNTANT.user.email,
    teacher: staff.members.TEACHER.user.email,
    parent: staff.members.PARENT.user.email,
    platform: platformUser.email,
    schoolId: staff.school.id,
    mine,
    theirs,
  };
  const dir = path.join(process.cwd(), "e2e", ".data");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "fixture.json"), JSON.stringify(fixture, null, 2));
  await db.$disconnect();
  console.log(`[e2e] seeded ${staff.school.name}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
