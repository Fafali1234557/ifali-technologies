"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/actions/run-action";
import { db } from "@/server/db";
import {
  createFeeCategory,
  createFeeStructure,
  duplicateFeeStructure,
  setFeeCategoryArchived,
  setFeeStructureStatus,
  updateFeeCategory,
  updateFeeStructure,
} from "@/server/services/fees";
import type { ActionResult } from "@/server/services/result";

/* Server actions for fee categories and structures. Ids from the browser are untrusted. */

function done<T>(result: ActionResult<T>): ActionResult<T> {
  if (result.ok) revalidatePath("/fees", "layout");
  return result;
}

export async function createFeeCategoryAction(input: unknown) {
  return done(await runAction("fee.category.create", (ctx) => createFeeCategory(db, ctx, input)));
}
export async function updateFeeCategoryAction(id: unknown, input: unknown) {
  return done(await runAction("fee.category.update", (ctx) => updateFeeCategory(db, ctx, id, input)));
}
export async function setFeeCategoryArchivedAction(id: unknown, archived: boolean) {
  return done(await runAction("fee.category.archive", (ctx) => setFeeCategoryArchived(db, ctx, id, archived === true)));
}
export async function createFeeStructureAction(input: unknown) {
  return done(await runAction("fee.structure.create", (ctx) => createFeeStructure(db, ctx, input)));
}
export async function updateFeeStructureAction(id: unknown, input: unknown) {
  return done(await runAction("fee.structure.update", (ctx) => updateFeeStructure(db, ctx, id, input)));
}
export async function setFeeStructureStatusAction(id: unknown, status: unknown) {
  return done(await runAction("fee.structure.status", (ctx) => setFeeStructureStatus(db, ctx, id, status)));
}
export async function duplicateFeeStructureAction(id: unknown) {
  return done(await runAction("fee.structure.duplicate", (ctx) => duplicateFeeStructure(db, ctx, id)));
}
