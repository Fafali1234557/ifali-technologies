import type { PrismaClient, Prisma } from "@/generated/prisma/client";
import { TenantScopeError } from "@/server/errors";

/**
 * Every model that belongs to a school (has a `schoolId` column).
 * A test (tests/unit/tenant-models.test.ts) fails if a model with `schoolId`
 * is added to schema.prisma but forgotten here.
 */
export const TENANT_MODELS: ReadonlySet<Prisma.ModelName> = new Set<Prisma.ModelName>([
  "SchoolMembership",
  "AuditLog",
  "AcademicYear",
  "AcademicTerm",
  "Invitation",
  "SchoolClass",
  "ClassTeacher",
  "SchoolSequence",
  "Student",
  "Guardian",
  "StudentGuardian",
  "StudentClassEnrollment",
  "FeeCategory",
  "FeeStructure",
  "FeeStructureItem",
  "StudentInvoice",
  "InvoiceItem",
  "Payment",
  "PaymentAllocation",
  "PaymentReversal",
  "SchoolSubscription",
  "SubscriptionPayment",
]);

/** Operations that take a `where` filter. */
const WHERE_OPERATIONS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
]);

const CREATE_OPERATIONS = new Set(["create", "createMany", "createManyAndReturn"]);

type Args = Record<string, unknown>;

function isRecord(value: unknown): value is Args {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function scopeWhere(model: string, where: unknown, schoolId: string): Args {
  const base: Args = isRecord(where) ? { ...where } : {};
  if ("schoolId" in base && base.schoolId !== schoolId) {
    throw new TenantScopeError(`${model}: query tried to use a different schoolId`);
  }
  base.schoolId = schoolId;
  return base;
}

function scopeCreateData(model: string, data: unknown, schoolId: string): Args {
  if (!isRecord(data)) throw new TenantScopeError(`${model}: create without data`);
  if ("school" in data) {
    // `school: { connect: ... }` could point at another school. Use schoolId (set automatically).
    throw new TenantScopeError(`${model}: set the school through the scoped client, not 'school'`);
  }
  if ("schoolId" in data && data.schoolId !== schoolId) {
    throw new TenantScopeError(`${model}: create tried to use a different schoolId`);
  }
  return { ...data, schoolId };
}

function guardUpdateData(model: string, data: unknown, schoolId: string): void {
  if (!isRecord(data)) return;
  if ("school" in data) {
    throw new TenantScopeError(`${model}: records cannot be moved to another school`);
  }
  if ("schoolId" in data && data.schoolId !== schoolId) {
    throw new TenantScopeError(`${model}: records cannot be moved to another school`);
  }
}

/** Adds the school filter/value to one Prisma operation. Exported for unit tests. */
export function applyTenantScope(
  model: string,
  operation: string,
  rawArgs: unknown,
  schoolId: string,
): Args {
  const args: Args = isRecord(rawArgs) ? { ...rawArgs } : {};

  if (WHERE_OPERATIONS.has(operation)) {
    args.where = scopeWhere(model, args.where, schoolId);
    if (operation.startsWith("update")) guardUpdateData(model, args.data, schoolId);
    return args;
  }

  if (CREATE_OPERATIONS.has(operation)) {
    args.data = Array.isArray(args.data)
      ? args.data.map((row) => scopeCreateData(model, row, schoolId))
      : scopeCreateData(model, args.data, schoolId);
    return args;
  }

  if (operation === "upsert") {
    args.where = scopeWhere(model, args.where, schoolId);
    args.create = scopeCreateData(model, args.create, schoolId);
    guardUpdateData(model, args.update, schoolId);
    return args;
  }

  // Fail closed: an operation we have not reviewed is refused rather than run unscoped.
  throw new TenantScopeError(`${model}.${operation} is not allowed through the scoped client`);
}

/** The locked-down database role school data runs as (created in the row_level_security migration). */
export const APP_DB_ROLE = "ifali_app";

/**
 * Switches the current transaction to the restricted role and the given school. Both settings are
 * LOCAL: they end with the transaction, so a pooled connection never carries them to another request.
 */
function enterSchool(client: Pick<PrismaClient, "$executeRaw">, schoolId: string) {
  return client.$executeRaw`SELECT set_config('role', ${APP_DB_ROLE}, true), set_config('app.school_id', ${schoolId}, true)`;
}

function tenantScope(schoolId: string) {
  return {
    name: "ifali-tenant-scope",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }: { model: string; operation: string; args: unknown; query: (a: unknown) => Promise<unknown> }) {
          if (!TENANT_MODELS.has(model as Prisma.ModelName)) return query(args);
          return query(applyTenantScope(model, operation, args, schoolId));
        },
      },
    },
  } as const;
}

/**
 * Returns a database client that can only see and change ONE school's rows.
 *
 * Two independent guards (layers 2 and 4, see docs/adr/0001-multi-tenancy.md):
 *
 * 1. In the app: for every school-owned model it adds `schoolId = <this school>` to every read,
 *    update, delete and count, sets `schoolId` on every create, and refuses any attempt to use or
 *    move to a different school.
 * 2. In PostgreSQL: every query runs in a transaction as the restricted role `ifali_app` with
 *    `app.school_id` set, so Row-Level Security hides and refuses other schools' rows, including
 *    raw SQL, nested writes and joins.
 *
 * A single query becomes its own small transaction. `$transaction(async (tx) => ...)` sets the
 * role and school once at the start, and every query inside it (raw SQL too) is covered.
 */
export function scopedDb(db: PrismaClient, schoolId: string) {
  if (!schoolId) throw new TenantScopeError("scopedDb called without a schoolId");

  // Used inside $transaction: the role/school are already set for the whole transaction.
  const inner = db.$extends(tenantScope(schoolId));

  // Used for single queries: wrap each one in [enter school, query].
  const outer = db.$extends({
    name: "ifali-tenant-scope-rls",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const scoped = TENANT_MODELS.has(model) ? (applyTenantScope(model, operation, args, schoolId) as typeof args) : args;
          const [, result] = await db.$transaction([enterSchool(db, schoolId), query(scoped)]);
          return result;
        },
      },
    },
  });

  const transaction = ((fn: unknown, options?: unknown) => {
    if (typeof fn !== "function") {
      throw new TenantScopeError("Use $transaction(async (tx) => ...) with the scoped client; the array form is not supported");
    }
    return inner.$transaction(async (tx) => {
      await enterSchool(tx, schoolId);
      return (fn as (t: typeof tx) => Promise<unknown>)(tx);
    }, options as Parameters<typeof inner.$transaction>[1]);
  }) as typeof outer.$transaction;

  return new Proxy(outer, {
    get(target, prop, receiver) {
      if (prop === "$transaction") return transaction;
      // Raw SQL outside a transaction would skip the role switch. Use it inside $transaction.
      if (typeof prop === "string" && /^\$(query|execute)Raw/.test(prop)) {
        throw new TenantScopeError(`${prop} is only allowed inside scopedDb(...).$transaction`);
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

export type ScopedDb = ReturnType<typeof scopedDb>;

/** The client inside `scopedDb(...).$transaction(async (tx) => ...)`. */
export type ScopedTx = Omit<ScopedDb, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;

/**
 * Runs several READS for one school in a single transaction: one database connection, the role
 * and school set once, and every figure taken from the same moment (REPEATABLE READ).
 *
 * Use it when a page needs many numbers at once (dashboards). Firing them in parallel instead
 * would make each one its own small transaction on its own connection, and a few such pages at
 * the same time can use up the connection pool. Inside, await the queries one after another:
 * a transaction has only one connection, so Promise.all would not make it faster.
 */
export function scopedRead<T>(db: PrismaClient, schoolId: string, fn: (tx: ScopedTx) => Promise<T>): Promise<T> {
  return scopedDb(db, schoolId).$transaction((tx) => fn(tx), { isolationLevel: "RepeatableRead" });
}
