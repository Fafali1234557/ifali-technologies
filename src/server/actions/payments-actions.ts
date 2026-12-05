"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/actions/run-action";
import { db } from "@/server/db";
import { listOpenInvoices, recordPayment, reversePayment, searchPaymentStudents } from "@/server/services/payments";
import { ok, type ActionResult } from "@/server/services/result";

/* Server actions for payments. Ids and amounts from the browser are untrusted. */

function done<T>(result: ActionResult<T>): ActionResult<T> {
  if (result.ok) {
    revalidatePath("/payments", "layout");
    revalidatePath("/invoices", "layout");
    revalidatePath("/students", "layout");
  }
  return result;
}

export async function recordPaymentAction(input: unknown) {
  return done(await runAction("payment.record", (ctx) => recordPayment(db, ctx, input)));
}
export async function reversePaymentAction(id: unknown, input: unknown) {
  return done(await runAction("payment.reverse", (ctx) => reversePayment(db, ctx, id, input)));
}
export async function searchPaymentStudentsAction(q: unknown) {
  return runAction("payment.student_search", async (ctx) => ok(await searchPaymentStudents(db, ctx, q)));
}
export async function openInvoicesAction(studentId: unknown) {
  return runAction("payment.open_invoices", async (ctx) => ok(await listOpenInvoices(db, ctx, studentId)));
}
