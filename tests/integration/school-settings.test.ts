import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError } from "@/server/errors";
import {
  getSchoolSettings,
  removeSchoolLogo,
  replaceSchoolLogo,
  updateBranding,
  updatePreferences,
  updateSchoolProfile,
} from "@/server/services/school-settings";
import { LocalDiskStorage } from "@/server/storage/storage";
import { contextFor, createSchoolWithStaff } from "../support/factories";

let A: Awaited<ReturnType<typeof createSchoolWithStaff>>;
let B: Awaited<ReturnType<typeof createSchoolWithStaff>>;
let root: string;
let storage: LocalDiskStorage;

const profile = (name: string) => ({ name, address: "1 Ring Road, Accra", phone: "+233 24 000 0000", email: "", description: "" });
const smallPng = () =>
  sharp({ create: { width: 64, height: 64, channels: 3, background: "#22aa55" } }).png().toBuffer().then((b) => new Uint8Array(b));

beforeAll(async () => {
  A = await createSchoolWithStaff(db);
  B = await createSchoolWithStaff(db);
  root = await mkdtemp(path.join(tmpdir(), "ifali-settings-"));
  storage = new LocalDiskStorage(root);
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
  await db.$disconnect();
});

describe("school profile", () => {
  it("lets an admin update their own school and records it", async () => {
    const result = await updateSchoolProfile(db, contextFor(A, "SCHOOL_ADMIN"), profile("Renamed A"));
    expect(result.ok).toBe(true);
    const school = await db.school.findUniqueOrThrow({ where: { id: A.school.id } });
    expect(school.name).toBe("Renamed A");
    expect(school.email).toBeNull();
    const audit = await db.auditLog.findFirst({ where: { schoolId: A.school.id, action: "school.profile.updated" } });
    expect(audit?.actorUserId).toBe(A.members.SCHOOL_ADMIN.user.id);
  });

  it("never touches another school, even if the input names one", async () => {
    const before = await db.school.findUniqueOrThrow({ where: { id: B.school.id } });
    await updateSchoolProfile(db, contextFor(A, "SCHOOL_ADMIN"), { ...profile("Sneaky"), id: B.school.id, schoolId: B.school.id });
    const after = await db.school.findUniqueOrThrow({ where: { id: B.school.id } });
    expect(after.name).toBe(before.name);
    expect(after.updatedAt).toEqual(before.updatedAt);
  });

  it.each(["TEACHER", "ACCOUNTANT", "PARENT"] as const)("refuses a %s", async (role) => {
    await expect(updateSchoolProfile(db, contextFor(A, role), profile("Hacked"))).rejects.toThrow(ForbiddenError);
    await expect(getSchoolSettings(db, contextFor(A, role))).rejects.toThrow(ForbiddenError);
    expect((await db.school.findUniqueOrThrow({ where: { id: A.school.id } })).name).not.toBe("Hacked");
  });

  it("returns field errors for bad input and saves nothing", async () => {
    const result = await updateSchoolProfile(db, contextFor(A, "SCHOOL_ADMIN"), { ...profile(""), phone: "abc" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.fieldErrors ?? {})).toEqual(expect.arrayContaining(["name", "phone"]));
  });
});

describe("branding and preferences", () => {
  it("saves valid colours and refuses anything else", async () => {
    const ctx = contextFor(A, "SCHOOL_ADMIN");
    expect((await updateBranding(db, ctx, { primaryColor: "#0f766e", secondaryColor: "#F59E0B" })).ok).toBe(true);
    const bad = await updateBranding(db, ctx, { primaryColor: "red;}body{display:none", secondaryColor: "" });
    expect(bad.ok).toBe(false);
    const school = await db.school.findUniqueOrThrow({ where: { id: A.school.id } });
    expect([school.primaryColor, school.secondaryColor]).toEqual(["#0F766E", "#F59E0B"]);
  });

  it("saves preferences and refuses unknown time zones", async () => {
    const ctx = contextFor(A, "SCHOOL_ADMIN");
    expect((await updatePreferences(db, ctx, { currency: "GHS", dateFormat: "d MMM yyyy", timeZone: "Africa/Lagos" })).ok).toBe(true);
    expect((await updatePreferences(db, ctx, { currency: "GHS", dateFormat: "d MMM yyyy", timeZone: "Nowhere/City" })).ok).toBe(false);
    const school = await db.school.findUniqueOrThrow({ where: { id: A.school.id } });
    expect([school.dateFormat, school.timeZone]).toEqual(["d MMM yyyy", "Africa/Lagos"]);
  });

  it("refuses an accountant", async () => {
    await expect(
      updatePreferences(db, contextFor(A, "ACCOUNTANT"), { currency: "GHS", dateFormat: "dd/MM/yyyy", timeZone: "Africa/Accra" }),
    ).rejects.toThrow(ForbiddenError);
  });
});

describe("logo", () => {
  it("stores the logo under the school's own folder, and replacing it removes the old file", async () => {
    const ctx = contextFor(B, "SCHOOL_ADMIN");
    const first = await replaceSchoolLogo(db, storage, ctx, await smallPng());
    expect(first.ok).toBe(true);
    const key1 = (await db.school.findUniqueOrThrow({ where: { id: B.school.id } })).logoFileKey;
    expect(key1).toMatch(new RegExp(`^schools/${B.school.id}/logo-[0-9a-f-]{36}\\.webp$`));

    await replaceSchoolLogo(db, storage, ctx, await smallPng());
    const key2 = (await db.school.findUniqueOrThrow({ where: { id: B.school.id } })).logoFileKey;
    expect(key2).not.toBe(key1);
    expect(await storage.get(key1!)).toBeNull();
    expect(await storage.get(key2!)).not.toBeNull();
    expect(await readdir(path.join(root, "schools", B.school.id))).toHaveLength(1);
  });

  it("refuses a fake image and keeps the current logo", async () => {
    const ctx = contextFor(B, "SCHOOL_ADMIN");
    const before = (await db.school.findUniqueOrThrow({ where: { id: B.school.id } })).logoFileKey;
    const result = await replaceSchoolLogo(db, storage, ctx, new TextEncoder().encode("<svg onload=alert(1)>"));
    expect(result.ok).toBe(false);
    expect((await db.school.findUniqueOrThrow({ where: { id: B.school.id } })).logoFileKey).toBe(before);
  });

  it("refuses a teacher's upload and writes no file", async () => {
    const count = async () => (await readdir(path.join(root, "schools", B.school.id))).length;
    const before = await count();
    await expect(replaceSchoolLogo(db, storage, contextFor(B, "TEACHER"), await smallPng())).rejects.toThrow(ForbiddenError);
    expect(await count()).toBe(before);
  });

  it("removes the logo and its file", async () => {
    const ctx = contextFor(B, "SCHOOL_ADMIN");
    const key = (await db.school.findUniqueOrThrow({ where: { id: B.school.id } })).logoFileKey!;
    expect((await removeSchoolLogo(db, storage, ctx)).ok).toBe(true);
    expect((await db.school.findUniqueOrThrow({ where: { id: B.school.id } })).logoFileKey).toBeNull();
    expect(await storage.get(key)).toBeNull();
    expect(await db.auditLog.findFirst({ where: { schoolId: B.school.id, action: "school.logo.removed" } })).not.toBeNull();
  });
});
