"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/actions/run-action";
import { db } from "@/server/db";
import { setGuardianPortalAccess } from "@/server/services/parent-portal";
import { ok, type ActionResult } from "@/server/services/result";
import {
  addGuardian,
  changeAdmissionStatus,
  createAdmission,
  placeStudent,
  removeGuardianLink,
  searchGuardians,
  updateGuardian,
  updateGuardianLink,
  updateStudent,
} from "@/server/services/students";

/*
 * Server actions for Admissions and Students. Ids from the browser are untrusted:
 * the service only ever looks them up inside the session's school, and checks permissions.
 */

function done<T>(result: ActionResult<T>): ActionResult<T> {
  if (result.ok) {
    revalidatePath("/students", "layout");
    revalidatePath("/admissions", "layout");
    revalidatePath("/classes", "layout");
  }
  return result;
}

export async function createAdmissionAction(input: unknown) {
  return done(await runAction("student.register", (ctx) => createAdmission(db, ctx, input)));
}

export async function updateStudentAction(studentId: unknown, input: unknown) {
  return done(await runAction("student.update", (ctx) => updateStudent(db, ctx, studentId, input)));
}

export async function changeStatusAction(studentId: unknown, input: unknown) {
  return done(await runAction("student.status", (ctx) => changeAdmissionStatus(db, ctx, studentId, input)));
}

export async function placeStudentAction(studentId: unknown, classId: unknown) {
  return done(await runAction("student.place", (ctx) => placeStudent(db, ctx, studentId, classId)));
}

export async function addGuardianAction(studentId: unknown, input: unknown) {
  return done(await runAction("guardian.add", (ctx) => addGuardian(db, ctx, studentId, input)));
}

export async function updateGuardianAction(guardianId: unknown, input: unknown) {
  return done(await runAction("guardian.update", (ctx) => updateGuardian(db, ctx, guardianId, input)));
}

export async function updateGuardianLinkAction(linkId: unknown, input: unknown) {
  return done(await runAction("guardian.link.update", (ctx) => updateGuardianLink(db, ctx, linkId, input)));
}

export async function removeGuardianLinkAction(linkId: unknown) {
  return done(await runAction("guardian.unlink", (ctx) => removeGuardianLink(db, ctx, linkId)));
}

/** Read-only search used by the "add an existing guardian" box. */
export async function searchGuardiansAction(q: unknown) {
  return runAction("guardian.search", async (ctx) => ok(await searchGuardians(db, ctx, q)));
}

export async function setGuardianPortalAccessAction(guardianId: unknown, membershipId: unknown) {
  return done(await runAction("guardian.portal", (ctx) => setGuardianPortalAccess(db, ctx, guardianId, membershipId)));
}
