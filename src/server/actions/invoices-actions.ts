"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/actions/run-action";
import { db } from "@/server/db";
import { createInvoice, issueClassInvoices, searchInvoiceStudents, voidInvoice } from "@/server/services/invoices";
import { ok, type ActionResult } from "@/server/services/result";

/* Server actions for invoices. Ids from the browser are untrusted. */

function done<T>(result: ActionResult<T>): ActionResult<T> {
  if (result.ok) {
    revalidatePath("/invoices", "layout");
    revalidatePath("/fees", "layout");
    revalidatePath("/students", "layout");
  }
  return result;
}

export async function createInvoiceAction(input: unknown) {
  return done(await runAction("invoice.create", (ctx) => createInvoice(db, ctx, input)));
}
export async function issueClassInvoicesAction(input: unknown) {
  return done(await runAction("invoice.class", (ctx) => issueClassInvoices(db, ctx, input)));
}
export async function voidInvoiceAction(id: unknown, input: unknown) {
  return done(await runAction("invoice.void", (ctx) => voidInvoice(db, ctx, id, input)));
}
export async function searchInvoiceStudentsAction(q: unknown) {
  return runAction("invoice.student_search", async (ctx) => ok(await searchInvoiceStudents(db, ctx, q)));
}
