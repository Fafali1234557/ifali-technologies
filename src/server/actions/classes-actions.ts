"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/actions/run-action";
import { db } from "@/server/db";
import {
  assignTeacher,
  createClass,
  removeTeacher,
  setClassArchived,
  setClassTeacher,
  updateClass,
} from "@/server/services/classes";
import type { ActionResult } from "@/server/services/result";

/*
 * Server actions for the Classes pages. Ids from the browser are untrusted: the
 * service only ever looks them up inside the session's school, and checks permissions.
 */

function done<T>(result: ActionResult<T>): ActionResult<T> {
  if (result.ok) revalidatePath("/classes", "layout");
  return result;
}

export async function createClassAction(input: unknown) {
  return done(await runAction("class.create", (ctx) => createClass(db, ctx, input)));
}

export async function updateClassAction(classId: unknown, input: unknown) {
  return done(await runAction("class.update", (ctx) => updateClass(db, ctx, classId, input)));
}

export async function archiveClassAction(classId: unknown) {
  return done(await runAction("class.archive", (ctx) => setClassArchived(db, ctx, classId, true)));
}

export async function restoreClassAction(classId: unknown) {
  return done(await runAction("class.restore", (ctx) => setClassArchived(db, ctx, classId, false)));
}

export async function assignTeacherAction(classId: unknown, input: unknown) {
  return done(await runAction("class.teacher.assign", (ctx) => assignTeacher(db, ctx, classId, input)));
}

export async function removeTeacherAction(classId: unknown, membershipId: unknown) {
  return done(await runAction("class.teacher.remove", (ctx) => removeTeacher(db, ctx, classId, membershipId)));
}

export async function setClassTeacherAction(classId: unknown, membershipId: unknown) {
  return done(await runAction("class.teacher.set", (ctx) => setClassTeacher(db, ctx, classId, membershipId)));
}
