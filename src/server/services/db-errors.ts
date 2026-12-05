import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { NotFoundError } from "@/server/errors";
import { fail, type ActionResult } from "./result";

/**
 * The database enforces the hard rules (unique names, date clashes, who may be assigned).
 * When it refuses a change, these helpers turn its technical error into a plain message
 * shown next to the right field. Anything not listed is a real bug and is re-thrown.
 */
export type DbRule = { match: string; message: string; field?: string };

/** Collects the database's own error text, wherever Prisma put it. */
function dbErrorText(error: Prisma.PrismaClientKnownRequestError): string {
  const cause = (error.meta as { driverAdapterError?: { cause?: { originalMessage?: string } } } | undefined)
    ?.driverAdapterError?.cause;
  const target = (error.meta as { target?: unknown } | undefined)?.target;
  return `${error.message} ${cause?.originalMessage ?? ""} ${target ? JSON.stringify(target) : ""}`;
}

/** Returns a friendly result for a rule the database refused, or rethrows anything unexpected. */
export function translateKnownDbError(error: unknown, rules: readonly DbRule[]): ActionResult<never> {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2025") throw new NotFoundError();
    const text = dbErrorText(error);
    const rule = rules.find((r) => text.includes(r.match));
    if (rule) return fail(rule.message, rule.field ? { [rule.field]: rule.message } : undefined);
    if (error.code === "P2003") return fail("This is still in use, so it cannot be deleted.");
  }
  throw error;
}

export async function guardDbRules<T>(work: () => Promise<ActionResult<T>>, rules: readonly DbRule[]): Promise<ActionResult<T>> {
  try {
    return await work();
  } catch (error) {
    return translateKnownDbError(error, rules);
  }
}
