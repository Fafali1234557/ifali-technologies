import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { writeAuditSafely } from "@/server/audit/audit";
import { getCurrentSession } from "@/server/auth/session";
import { db } from "@/server/db";
import { EmailNotConfiguredError } from "@/server/email/email";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import type { ActionResult } from "@/server/services/result";
import { findPlatformActor, type PlatformActor } from "./access";

/** The signed-in platform admin, or null (signed out, or not a platform admin). One lookup per request. */
export const getPlatformActor = cache(async (): Promise<PlatformActor | null> => {
  const session = await getCurrentSession();
  if (!session) return null;
  return findPlatformActor(db, session.user.id);
});

/**
 * For every page in /platform. Signed out -> sign-in. Signed in but not a platform admin ->
 * "page not found" (no data, no actions), and the attempt is recorded.
 */
export async function requirePlatformAdmin(page: string): Promise<PlatformActor> {
  const session = await getCurrentSession();
  if (!session) redirect("/sign-in");
  const actor = await getPlatformActor();
  if (!actor) {
    await writeAuditSafely(db, {
      action: "access.denied.page",
      actorUserId: session.user.id,
      entityType: "Page",
      entityId: page,
      metadata: { area: "platform" },
    });
    notFound();
  }
  return actor;
}

/**
 * Runs a platform server action: checks (fresh from the database) that the caller is a platform
 * admin, never shows internal errors to the browser, and records refused attempts.
 */
export async function runPlatformAction<T>(name: string, work: (actor: PlatformActor) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  const session = await getCurrentSession();
  if (!session) redirect("/sign-in");
  const refuse = async (): Promise<ActionResult<T>> => {
    await writeAuditSafely(db, {
      action: "access.denied.action",
      actorUserId: session.user.id,
      entityType: "Action",
      entityId: name,
      metadata: { area: "platform" },
    });
    return { ok: false, error: "You do not have permission to do this." };
  };
  try {
    const actor = await findPlatformActor(db, session.user.id);
    if (!actor) return await refuse();
    return await work(actor);
  } catch (error) {
    if (error instanceof ForbiddenError) return refuse();
    if (error instanceof NotFoundError) return { ok: false, error: "That item no longer exists. Refresh the page and try again." };
    if (error instanceof EmailNotConfiguredError) {
      console.error(`[action ${name}] email is not configured`);
      return { ok: false, error: "Email sending isn't set up yet." };
    }
    console.error(`[action ${name}] failed`, error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}
