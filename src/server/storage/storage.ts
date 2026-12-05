import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Where uploaded files (logos, later photos) are kept. NEVER in PostgreSQL.
 *
 * The app only talks to this small interface, so the backing service can change
 * without touching any feature code:
 * - development: LocalDiskStorage (a git-ignored ./storage folder)
 * - production: an S3-compatible service such as Cloudflare R2 (to be added
 *   once the founder approves and creates the account; see docs/adr/0004-file-storage.md)
 *
 * Files are private: they are served only through our own route handlers, after
 * the same session and school checks as every page.
 */
export interface FileStorage {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
}

/** Keys look like "schools/<uuid>/logo-<uuid>.webp". Anything else is refused. */
const SAFE_KEY = /^[a-z0-9][a-z0-9/_.-]{0,200}$/;

export function assertSafeKey(key: string): void {
  if (!SAFE_KEY.test(key) || key.includes("..") || key.includes("//")) {
    throw new Error("Unsafe storage key");
  }
}

export class LocalDiskStorage implements FileStorage {
  private readonly root: string;

  constructor(rootDir: string) {
    this.root = path.resolve(rootDir);
  }

  private pathFor(key: string): string {
    assertSafeKey(key);
    const full = path.resolve(this.root, key);
    // Defence in depth: the resolved path must stay inside the storage folder.
    if (!full.startsWith(this.root + path.sep)) throw new Error("Unsafe storage key");
    return full;
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    const full = this.pathFor(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, bytes);
  }

  async get(key: string): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(this.pathFor(key)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }
}

let instance: FileStorage | undefined;

export function getStorage(): FileStorage {
  if (instance) return instance;
  const driver = process.env.STORAGE_DRIVER ?? "local";
  if (driver !== "local") {
    throw new Error(`Unsupported STORAGE_DRIVER "${driver}". Only "local" is available yet.`);
  }
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_LOCAL_STORAGE_IN_PRODUCTION !== "true") {
    // Local disk is lost when a cloud server is replaced; refuse rather than lose school logos.
    throw new Error("Local file storage is for development only. Configure object storage for production.");
  }
  instance = new LocalDiskStorage(process.env.LOCAL_STORAGE_DIR ?? path.join(process.cwd(), "storage"));
  return instance;
}
