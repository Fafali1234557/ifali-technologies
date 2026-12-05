import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getServerEnv } from "@/lib/env";

/**
 * The single, unscoped database client.
 *
 * IMPORTANT: this client can read every school's data. Only code inside
 * src/server/ may import it (an ESLint rule enforces this). Code that works with
 * school data must use the tenant-scoped client from src/server/tenant/scoped-db.ts.
 */
export function createPrismaClient(connectionString: string): PrismaClient {
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter });
}

// In development, Next.js reloads modules on every change. Keep one client on
// globalThis so we don't open a new connection pool on each reload.
const globalForPrisma = globalThis as unknown as { __ifaliPrisma?: PrismaClient };

export const db: PrismaClient =
  globalForPrisma.__ifaliPrisma ?? createPrismaClient(getServerEnv().DATABASE_URL);

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__ifaliPrisma = db;
}

export type Db = PrismaClient;
