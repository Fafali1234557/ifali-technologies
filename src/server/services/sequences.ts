import "server-only";

/**
 * Safe per-school numbering (admission numbers, invoice numbers, later receipts).
 *
 * The counter row is created or increased with one INSERT ... ON CONFLICT statement,
 * which locks that row until the surrounding transaction ends. Two people creating a
 * record at the same moment therefore always get different numbers. If the transaction
 * is rolled back, the number is not used (numbers may have gaps; they never repeat).
 */

type RawCapable = {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): PromiseLike<T>;
};

export async function nextSequenceValue(tx: RawCapable, schoolId: string, kind: string): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "school_sequences" ("schoolId", "kind", "nextValue") VALUES (${schoolId}::uuid, ${kind}, 2)
    ON CONFLICT ("schoolId", "kind") DO UPDATE SET "nextValue" = "school_sequences"."nextValue" + 1
    RETURNING "nextValue" - 1 AS value`;
  const value = Number(rows[0]?.value);
  if (!Number.isInteger(value) || value < 1) throw new Error(`sequence ${kind} returned no value`);
  return value;
}

/** Today's calendar date (YYYY-MM-DD) in a time zone. */
export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
