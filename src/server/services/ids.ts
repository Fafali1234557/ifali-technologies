import { z } from "zod";
import { NotFoundError } from "@/server/errors";

const uuid = z.uuid();

/**
 * Checks the shape of a record id sent by the browser.
 * A malformed id is treated exactly like an id from another school: "not found".
 */
export function parseIdOrNotFound(id: unknown): string {
  const parsed = uuid.safeParse(id);
  if (!parsed.success) throw new NotFoundError();
  return parsed.data;
}
