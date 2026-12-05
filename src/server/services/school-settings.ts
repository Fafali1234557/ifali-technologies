import "server-only";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { brandingSchema, preferencesSchema, schoolProfileSchema } from "@/features/settings/schemas";
import { writeAudit } from "@/server/audit/audit";
import { requirePermission } from "@/server/permissions/guard";
import type { FileStorage } from "@/server/storage/storage";
import { LOGO_ERROR_MESSAGES, processLogo } from "@/server/storage/images";
import type { TenantContext } from "@/server/tenant/resolve";
import { fail, fromZodError, ok, type ActionResult } from "./result";

/**
 * School settings: profile, branding and preferences.
 *
 * Every function:
 * - checks the permission itself (never trusts that the button was hidden);
 * - changes ONLY the school in `ctx` (from the session), never a school id from the browser;
 * - validates the input again on the server;
 * - saves the change and its audit entry in one transaction.
 *
 * The School row is the tenant itself, so it is addressed by `ctx.schoolId` directly.
 */

const SETTINGS_PERMISSION = "school.settings.manage" as const;

export type SchoolSettings = {
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  description: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  hasLogo: boolean;
  /** Changes whenever the logo changes, for refreshing browser caches. */
  logoVersion: string | null;
  currency: string;
  timeZone: string;
  dateFormat: string;
};

export async function getSchoolSettings(db: PrismaClient, ctx: TenantContext): Promise<SchoolSettings> {
  requirePermission(ctx, SETTINGS_PERMISSION);
  const s = await db.school.findUniqueOrThrow({ where: { id: ctx.schoolId } });
  return {
    name: s.name,
    address: s.address,
    phone: s.phone,
    email: s.email,
    description: s.description,
    primaryColor: s.primaryColor,
    secondaryColor: s.secondaryColor,
    hasLogo: s.logoFileKey !== null,
    logoVersion: logoVersionFromKey(s.logoFileKey),
    currency: s.currency,
    timeZone: s.timeZone,
    dateFormat: s.dateFormat,
  };
}

/** The random part of the logo's storage key: safe to show, and new for every upload. */
export function logoVersionFromKey(key: string | null): string | null {
  if (!key) return null;
  const match = /logo-([0-9a-f-]{36})\.webp$/.exec(key);
  return match ? match[1].slice(0, 8) : null;
}

function changedFields<T extends Record<string, unknown>>(before: T, after: Partial<T>): string[] {
  return Object.keys(after).filter((k) => before[k] !== after[k]);
}

export async function updateSchoolProfile(
  db: PrismaClient,
  ctx: TenantContext,
  input: unknown,
): Promise<ActionResult> {
  requirePermission(ctx, SETTINGS_PERMISSION);
  const parsed = schoolProfileSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);

  await db.$transaction(async (tx) => {
    const before = await tx.school.findUniqueOrThrow({ where: { id: ctx.schoolId } });
    const changed = changedFields(before, parsed.data);
    if (changed.length === 0) return;
    await tx.school.update({ where: { id: ctx.schoolId }, data: parsed.data });
    await writeAudit(tx, {
      action: "school.profile.updated",
      schoolId: ctx.schoolId,
      actorUserId: ctx.userId,
      entityType: "School",
      entityId: ctx.schoolId,
      metadata: { changed },
    });
  });
  return ok();
}

export async function updateBranding(db: PrismaClient, ctx: TenantContext, input: unknown): Promise<ActionResult> {
  requirePermission(ctx, SETTINGS_PERMISSION);
  const parsed = brandingSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);

  await db.$transaction(async (tx) => {
    const before = await tx.school.findUniqueOrThrow({ where: { id: ctx.schoolId } });
    const changed = changedFields(before, parsed.data);
    if (changed.length === 0) return;
    await tx.school.update({ where: { id: ctx.schoolId }, data: parsed.data });
    await writeAudit(tx, {
      action: "school.branding.updated",
      schoolId: ctx.schoolId,
      actorUserId: ctx.userId,
      entityType: "School",
      entityId: ctx.schoolId,
      metadata: { changed, primaryColor: parsed.data.primaryColor, secondaryColor: parsed.data.secondaryColor },
    });
  });
  return ok();
}

export async function updatePreferences(db: PrismaClient, ctx: TenantContext, input: unknown): Promise<ActionResult> {
  requirePermission(ctx, SETTINGS_PERMISSION);
  const parsed = preferencesSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);

  await db.$transaction(async (tx) => {
    const before = await tx.school.findUniqueOrThrow({ where: { id: ctx.schoolId } });
    const changed = changedFields(before, parsed.data);
    if (changed.length === 0) return;
    await tx.school.update({ where: { id: ctx.schoolId }, data: parsed.data });
    await writeAudit(tx, {
      action: "school.preferences.updated",
      schoolId: ctx.schoolId,
      actorUserId: ctx.userId,
      entityType: "School",
      entityId: ctx.schoolId,
      metadata: { changed, ...parsed.data },
    });
  });
  return ok();
}

/**
 * Replaces the school's logo.
 * Order matters: save the new file, then point the school at it (with the audit
 * entry), and only then delete the old file. A failure at any step never leaves
 * the school pointing at a missing file.
 */
export async function replaceSchoolLogo(
  db: PrismaClient,
  storage: FileStorage,
  ctx: TenantContext,
  upload: Uint8Array,
): Promise<ActionResult<{ logoVersion: string | null }>> {
  requirePermission(ctx, SETTINGS_PERMISSION);
  const image = await processLogo(upload);
  if (!image.ok) return fail(LOGO_ERROR_MESSAGES[image.reason], { logo: LOGO_ERROR_MESSAGES[image.reason] });

  const newKey = `schools/${ctx.schoolId}/logo-${randomUUID()}.webp`;
  await storage.put(newKey, image.bytes);

  let oldKey: string | null;
  try {
    oldKey = await db.$transaction(async (tx) => {
      const before = await tx.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { logoFileKey: true } });
      await tx.school.update({ where: { id: ctx.schoolId }, data: { logoFileKey: newKey } });
      await writeAudit(tx, {
        action: "school.logo.updated",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "School",
        entityId: ctx.schoolId,
        metadata: { bytes: image.bytes.byteLength, replaced: before.logoFileKey !== null },
      });
      return before.logoFileKey;
    });
  } catch (error) {
    await storage.delete(newKey).catch(() => undefined);
    throw error;
  }

  if (oldKey) await deleteQuietly(storage, oldKey);
  return ok({ logoVersion: logoVersionFromKey(newKey) });
}

export async function removeSchoolLogo(
  db: PrismaClient,
  storage: FileStorage,
  ctx: TenantContext,
): Promise<ActionResult> {
  requirePermission(ctx, SETTINGS_PERMISSION);
  const oldKey = await db.$transaction(async (tx) => {
    const before = await tx.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { logoFileKey: true } });
    if (!before.logoFileKey) return null;
    await tx.school.update({ where: { id: ctx.schoolId }, data: { logoFileKey: null } });
    await writeAudit(tx, {
      action: "school.logo.removed",
      schoolId: ctx.schoolId,
      actorUserId: ctx.userId,
      entityType: "School",
      entityId: ctx.schoolId,
    });
    return before.logoFileKey;
  });
  if (oldKey) await deleteQuietly(storage, oldKey);
  return ok();
}

/** A leftover old file wastes a little space but harms nobody, so a failed delete is only logged. */
async function deleteQuietly(storage: FileStorage, key: string) {
  try {
    await storage.delete(key);
  } catch (error) {
    console.error("[storage] could not delete old file", key, error);
  }
}
