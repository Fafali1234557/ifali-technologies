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
  // At most 10 open connections per app process (the pg default, written down so it is visible).
  // Every school-scoped query borrows one for its whole transaction (Row-Level Security), so
  // pages read their figures in ONE transaction (scopedRead) instead of many parallel queries.
  const adapter = new PrismaPg({ connectionString, max: 10 });
  return new PrismaClient({
    adapter,
    transactionOptions: {
      // How long one transaction may run. Prisma's default (5 s) made a payment fail with
      // "expired transaction" when the computer was busy (seen in the browser tests). A payment
      // takes row locks and runs database checks, so it is slower than a read. Locks and checks
      // still keep each save all-or-nothing.
      timeout: 15_000,
      // How long to wait for a free connection. Prisma's default is 2 s; 5 s rides out a short
      // burst of page loads instead of failing it.
      maxWait: 5_000,
    },
  });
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
