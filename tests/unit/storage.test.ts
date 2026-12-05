import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LocalDiskStorage, assertSafeKey } from "@/server/storage/storage";

describe("storage keys", () => {
  it("accepts the keys the app generates", () => {
    expect(() => assertSafeKey("schools/0190c3b2-1234-7abc-8def-0123456789ab/logo-0190c3b2-1234-7abc-8def-0123456789ab.webp")).not.toThrow();
  });

  it.each([
    "../secrets.txt",
    "schools/../../etc/passwd",
    "/etc/passwd",
    "C:\\Windows\\win.ini",
    "schools//x.webp",
    "Schools/X.webp",
    "",
    ".hidden",
    "schools/a b.webp",
  ])("refuses %j", (key) => {
    expect(() => assertSafeKey(key)).toThrow("Unsafe storage key");
  });
});

describe("LocalDiskStorage", () => {
  let root: string;
  let storage: LocalDiskStorage;

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "ifali-storage-"));
    storage = new LocalDiskStorage(root);
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("saves, reads and deletes a file inside its folder", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    await storage.put("schools/s1/logo-a.webp", bytes);
    expect(await storage.get("schools/s1/logo-a.webp")).toEqual(bytes);
    expect(await readdir(path.join(root, "schools", "s1"))).toEqual(["logo-a.webp"]);
    await storage.delete("schools/s1/logo-a.webp");
    expect(await storage.get("schools/s1/logo-a.webp")).toBeNull();
  });

  it("returns null for a missing file and ignores deleting one", async () => {
    expect(await storage.get("schools/none/logo.webp")).toBeNull();
    await expect(storage.delete("schools/none/logo.webp")).resolves.toBeUndefined();
  });

  it("refuses to read outside its folder", async () => {
    await expect(storage.get("../outside.txt")).rejects.toThrow("Unsafe storage key");
  });
});
