import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { TenantResolution } from "@/server/tenant/resolve";

// The route reads the signed-in session through getTenantResolution; tests hand it one.
const current: { resolution: TenantResolution | null } = { resolution: null };
vi.mock("@/server/tenant/context", () => ({ getTenantResolution: async () => current.resolution }));

let root: string;
beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "ifali-logo-route-"));
  process.env.LOCAL_STORAGE_DIR = root;
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

const { GET } = await import("@/app/api/files/logo/route");
const { getStorage } = await import("@/server/storage/storage");

function signedInTo(schoolId: string, logoFileKey: string | null): TenantResolution {
  return {
    kind: "ok",
    choices: [],
    context: {
      userId: "u",
      membershipId: "m",
      schoolId,
      role: "PARENT",
      school: { id: schoolId, name: "S", primaryColor: null, secondaryColor: null, logoFileKey },
    },
  };
}

describe("GET /api/files/logo", () => {
  it("refuses visitors who are not signed in", async () => {
    current.resolution = null;
    expect((await GET()).status).toBe(401);
  });

  it("refuses users with no active school", async () => {
    current.resolution = { kind: "no-access" };
    expect((await GET()).status).toBe(403);
  });

  it("returns 404 when the school has no logo", async () => {
    current.resolution = signedInTo("s1", null);
    expect((await GET()).status).toBe(404);
  });

  it("serves the signed-in school's logo with safe headers", async () => {
    const key = "schools/s2/logo-0190c3b2-1234-7abc-8def-0123456789ab.webp";
    await getStorage().put(key, new Uint8Array([1, 2, 3]));
    current.resolution = signedInTo("s2", key);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cache-control")).toContain("private");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });
});
