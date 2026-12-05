"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/actions/run-action";
import { db } from "@/server/db";
import { fail, type ActionResult } from "@/server/services/result";
import {
  removeSchoolLogo,
  replaceSchoolLogo,
  updateBranding,
  updatePreferences,
  updateSchoolProfile,
} from "@/server/services/school-settings";
import { MAX_LOGO_BYTES } from "@/server/storage/images";
import { getStorage } from "@/server/storage/storage";

/*
 * Server actions for the School settings page. They are thin on purpose: the
 * school comes from the session (runAction), and the rules, permission checks
 * and audit entries live in src/server/services/school-settings.ts.
 */

/** The school's name, colours and logo appear in the app frame on every page. */
function refreshEverywhere() {
  revalidatePath("/", "layout");
}

export async function saveProfileAction(input: unknown): Promise<ActionResult> {
  const result = await runAction("settings.profile", (ctx) => updateSchoolProfile(db, ctx, input));
  if (result.ok) refreshEverywhere();
  return result;
}

export async function saveBrandingAction(input: unknown): Promise<ActionResult> {
  const result = await runAction("settings.branding", (ctx) => updateBranding(db, ctx, input));
  if (result.ok) refreshEverywhere();
  return result;
}

export async function savePreferencesAction(input: unknown): Promise<ActionResult> {
  const result = await runAction("settings.preferences", (ctx) => updatePreferences(db, ctx, input));
  if (result.ok) refreshEverywhere();
  return result;
}

export async function uploadLogoAction(formData: FormData): Promise<ActionResult<{ logoVersion: string | null }>> {
  const result = await runAction("settings.logo.upload", async (ctx) => {
    const file = formData.get("logo");
    if (!(file instanceof File) || file.size === 0) return fail("Choose an image file.", { logo: "Choose an image file." });
    // Cheap early check; processLogo checks the real bytes again.
    if (file.size > MAX_LOGO_BYTES) return fail("The logo must be 2 MB or smaller.", { logo: "The logo must be 2 MB or smaller." });
    const bytes = new Uint8Array(await file.arrayBuffer());
    return replaceSchoolLogo(db, getStorage(), ctx, bytes);
  });
  if (result.ok) refreshEverywhere();
  return result;
}

export async function removeLogoAction(): Promise<ActionResult> {
  const result = await runAction("settings.logo.remove", (ctx) => removeSchoolLogo(db, getStorage(), ctx));
  if (result.ok) refreshEverywhere();
  return result;
}
