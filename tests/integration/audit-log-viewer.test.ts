import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeAudit } from "@/server/audit/audit";
import { db } from "@/server/db";
import { ForbiddenError } from "@/server/errors";
import { listAuditLog, listAuditPeople } from "@/server/services/audit-log";
import { contextFor, createSchoolWithStaff } from "../support/factories";

type Staff = Awaited<ReturnType<typeof createSchoolWithStaff>>;
let A: Staff;
let B: Staff;
const all = { page: 1, pageSize: 50, category: null, actorUserId: null };

beforeAll(async () => {
  A = await createSchoolWithStaff(db);
  B = await createSchoolWithStaff(db);
  const admin = A.members.SCHOOL_ADMIN.user.id;
  const acc = A.members.ACCOUNTANT.user.id;
  await writeAudit(db, { action: "student.registered", schoolId: A.school.id, actorUserId: admin, entityType: "Student", entityId: A.school.id, metadata: { admissionNumber: "ADM-1" } });
  await writeAudit(db, { action: "payment.recorded", schoolId: A.school.id, actorUserId: acc, entityType: "Payment", entityId: A.school.id, metadata: { amount: 5000 } });
  await writeAudit(db, { action: "payment.recorded", schoolId: B.school.id, actorUserId: B.members.ACCOUNTANT.user.id, metadata: { amount: 999 } });
  await writeAudit(db, { action: "auth.sign_in.failed", metadata: { attemptedEmail: "nobody@ifali-tests.test" } });
});
afterAll(async () => {
  await db.$disconnect();
});

describe("audit log page", () => {
  it("shows only this school's entries, newest first, with who did it", async () => {
    const { rows, total } = await listAuditLog(db, contextFor(A, "SCHOOL_ADMIN"), all);
    expect(total).toBe(2);
    expect(rows.map((r) => r.action)).toEqual(["payment.recorded", "student.registered"]);
    expect(rows[0]!.actor?.email).toBe(A.members.ACCOUNTANT.user.email);
    expect(rows[0]!.details).toEqual([["amount", expect.stringMatching(/^[A-Z]{3} 50\.00$/)]]);
    expect(rows[1]!.details).toEqual([["admission number", "ADM-1"]]);
  });

  it("filters by kind of event and by person", async () => {
    const ctx = contextFor(A, "SCHOOL_ADMIN");
    expect((await listAuditLog(db, ctx, { ...all, category: "finance" })).rows.map((r) => r.action)).toEqual(["payment.recorded"]);
    expect((await listAuditLog(db, ctx, { ...all, actorUserId: A.members.SCHOOL_ADMIN.user.id })).rows.map((r) => r.action)).toEqual(["student.registered"]);
    // Another school's person matches nothing here; a malformed id is ignored safely.
    expect((await listAuditLog(db, ctx, { ...all, actorUserId: B.members.ACCOUNTANT.user.id })).total).toBe(0);
    expect((await listAuditLog(db, ctx, { ...all, actorUserId: "' OR 1=1 --" })).total).toBe(2);
    const people = await listAuditPeople(db, ctx);
    expect(people.map((p) => p.id)).toContain(A.members.TEACHER.user.id);
    expect(people.map((p) => p.id)).not.toContain(B.members.TEACHER.user.id);
  });

  it("is for school admins only", async () => {
    for (const role of ["ACCOUNTANT", "TEACHER", "PARENT"] as const) {
      await expect(listAuditLog(db, contextFor(A, role), all)).rejects.toThrow(ForbiddenError);
    }
  });
});
