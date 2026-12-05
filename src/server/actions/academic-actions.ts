"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/actions/run-action";
import { db } from "@/server/db";
import {
  createAcademicTerm,
  createAcademicYear,
  deleteAcademicTerm,
  deleteAcademicYear,
  setCurrentAcademicTerm,
  setCurrentAcademicYear,
  updateAcademicTerm,
  updateAcademicYear,
} from "@/server/services/academic-calendar";
import type { ActionResult } from "@/server/services/result";

/*
 * Server actions for the Academic calendar page. Ids from the browser are
 * untrusted: the service only ever looks them up inside the session's school.
 */

/** The current year and term are shown in the app frame, so refresh every page. */
function done<T>(result: ActionResult<T>): ActionResult<T> {
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function createYearAction(input: unknown) {
  return done(await runAction("academic.year.create", (ctx) => createAcademicYear(db, ctx, input)));
}

export async function updateYearAction(yearId: unknown, input: unknown) {
  return done(await runAction("academic.year.update", (ctx) => updateAcademicYear(db, ctx, yearId, input)));
}

export async function deleteYearAction(yearId: unknown) {
  return done(await runAction("academic.year.delete", (ctx) => deleteAcademicYear(db, ctx, yearId)));
}

export async function setCurrentYearAction(yearId: unknown) {
  return done(await runAction("academic.year.set_current", (ctx) => setCurrentAcademicYear(db, ctx, yearId)));
}

export async function createTermAction(yearId: unknown, input: unknown) {
  return done(await runAction("academic.term.create", (ctx) => createAcademicTerm(db, ctx, yearId, input)));
}

export async function updateTermAction(termId: unknown, input: unknown) {
  return done(await runAction("academic.term.update", (ctx) => updateAcademicTerm(db, ctx, termId, input)));
}

export async function deleteTermAction(termId: unknown) {
  return done(await runAction("academic.term.delete", (ctx) => deleteAcademicTerm(db, ctx, termId)));
}

export async function setCurrentTermAction(termId: unknown) {
  return done(await runAction("academic.term.set_current", (ctx) => setCurrentAcademicTerm(db, ctx, termId)));
}
