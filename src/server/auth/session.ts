import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { auth } from "./auth";

/** Reads the session from the cookie and the database, with no caching at all. */
export async function readSessionUncached() {
  return auth.api.getSession({ headers: await headers() });
}

/**
 * The current session, read from the cookie and checked against the database.
 * Returns null when signed out, expired or revoked.
 *
 * Wrapped in React's cache() so several components in one request share one lookup.
 * This cache lasts for a single request only; it is never shared between users.
 *
 * CAUTION: a server action that CHANGES the session and then redirects renders the
 * next page in the same request. Such actions must use readSessionUncached(), so
 * this cache is not filled with the old session before the change.
 */
export const getCurrentSession = cache(readSessionUncached);
