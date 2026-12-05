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

/**
 * Returns a database client that can only see and change ONE school's rows.
 *
 * For every school-owned model it:
 * - adds `schoolId = <this school>` to every read, update, delete and count;
 * - sets `schoolId` on every create;
 * - refuses any attempt to use or move to a different school.
 *
 * This is a safety net (layer 2 of 5, see docs/adr/0001-multi-tenancy.md). Data
 * functions should still write `schoolId` explicitly so the intent is visible.
 *
 * Limitations: nested writes into school-owned models *through a non-school model*
 * are not rewritten, and raw SQL ($queryRaw) is not scoped. Composite foreign keys
 * (layer 3) and Row-Level Security (layer 4, Phase 10) cover those.
 */
export function scopedDb(db: PrismaClient, schoolId: string) {
  if (!schoolId) throw new TenantScopeError("scopedDb called without a schoolId");
  return db.$extends({
    name: "ifali-tenant-scope",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!TENANT_MODELS.has(model)) return query(args);
          return query(applyTenantScope(model, operation, args, schoolId) as typeof args);
        },
      },
    },
  });
}

export type ScopedDb = ReturnType<typeof scopedDb>;
