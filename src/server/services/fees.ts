import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { FeeStructureStatus } from "@/generated/prisma/enums";
import { feeCategorySchema, feeStructureSchema, type FeeStructureOutput } from "@/features/fees/schemas";
import { writeAudit } from "@/server/audit/audit";
import { NotFoundError } from "@/server/errors";
import { can, requirePermission } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";
import { guardDbRules, type DbRule } from "./db-errors";
import { parseIdOrNotFound } from "./ids";
import { fail, fromZodError, ok, type ActionResult } from "./result";

/**
 * Fee categories ("Tuition", "PTA dues") and fee structures (priced packages such as
 * "Basic 4 – Term 1") for ONE school. All amounts are whole pesewas.
 *
 * A structure is DRAFT while being prepared, ACTIVE when it can be used for invoices,
 * and ARCHIVED when no longer used. Invoices COPY a structure's lines, so changing a
 * structure never changes an invoice already issued. To keep things clear, a structure
 * that already has (non-void) invoices cannot be edited: duplicate it instead.
 */

const MANAGE = "fees.manage" as const;

type ScopedClient = ReturnType<typeof scopedDb>;
type Tx = Omit<ScopedClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;

const DB_RULES: DbRule[] = [
  { match: "fee_categories_schoolId_name_key", message: "Another fee category already has this name.", field: "name" },
  { match: "fee_structures_schoolId_academicYearId_name_key", message: "Another fee structure in this year already has this name.", field: "name" },
  { match: "fee_structures_schoolId_academicYearId_academicTermId_fkey", message: "Choose a term in the selected academic year.", field: "academicTermId" },
  { match: "fee_structures_schoolId_academicYearId_classId_fkey", message: "Choose a class in the selected academic year.", field: "classId" },
  { match: "fee_structure_items_amount_range", message: "Each amount must be from 0.01 to 100,000.00.", field: "items" },
];

const guarded = <T,>(work: () => Promise<ActionResult<T>>) => guardDbRules(work, DB_RULES);

function requireView(ctx: TenantContext) {
  if (!can(ctx, MANAGE)) requirePermission(ctx, "fees.view");
}

// ── Categories ──────────────────────────────────────────────────

export type FeeCategoryView = { id: string; name: string; description: string | null; archived: boolean; usedIn: number };

export async function listFeeCategories(db: PrismaClient, ctx: TenantContext, opts: { includeArchived: boolean }): Promise<FeeCategoryView[]> {
  requireView(ctx);
  const rows = await scopedDb(db, ctx.schoolId).feeCategory.findMany({
    where: { schoolId: ctx.schoolId, ...(opts.includeArchived ? {} : { archivedAt: null }) },
    orderBy: [{ archivedAt: { sort: "asc", nulls: "first" } }, { name: "asc" }],
    include: { _count: { select: { structureItems: true } } },
  });
  return rows.map((c) => ({ id: c.id, name: c.name, description: c.description, archived: c.archivedAt !== null, usedIn: c._count.structureItems }));
}

export async function createFeeCategory(db: PrismaClient, ctx: TenantContext, input: unknown): Promise<ActionResult<{ id: string }>> {
  requirePermission(ctx, MANAGE);
  const parsed = feeCategorySchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const c = await tx.feeCategory.create({ data: { schoolId: ctx.schoolId, ...parsed.data } });
      await writeAudit(tx, {
        action: "fee.category.created",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "FeeCategory",
        entityId: c.id,
        metadata: { name: c.name },
      });
      return ok({ id: c.id });
    }),
  );
}

export async function updateFeeCategory(db: PrismaClient, ctx: TenantContext, categoryId: unknown, input: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(categoryId);
  const parsed = feeCategorySchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const before = await tx.feeCategory.findUnique({ where: { id, schoolId: ctx.schoolId } });
      if (!before) throw new NotFoundError();
      await tx.feeCategory.update({ where: { id, schoolId: ctx.schoolId }, data: parsed.data });
      await writeAudit(tx, {
        action: "fee.category.updated",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "FeeCategory",
        entityId: id,
        metadata: { before: before.name, after: parsed.data.name },
      });
      return ok();
    }),
  );
}

/** Archived categories can't be used for new fees; existing structures and invoices keep them. */
export async function setFeeCategoryArchived(db: PrismaClient, ctx: TenantContext, categoryId: unknown, archived: boolean): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(categoryId);
  return scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
    const c = await tx.feeCategory.findUnique({ where: { id, schoolId: ctx.schoolId } });
    if (!c) throw new NotFoundError();
    if ((c.archivedAt !== null) === archived) return ok();
    await tx.feeCategory.update({ where: { id, schoolId: ctx.schoolId }, data: { archivedAt: archived ? new Date() : null } });
    await writeAudit(tx, {
      action: archived ? "fee.category.archived" : "fee.category.restored",
      schoolId: ctx.schoolId,
      actorUserId: ctx.userId,
      entityType: "FeeCategory",
      entityId: id,
      metadata: { name: c.name },
    });
    return ok();
  });
}

// ── Structures ──────────────────────────────────────────────────

export type FeeStructureSummary = {
  id: string;
  name: string;
  status: FeeStructureStatus;
  academicYear: { id: string; name: string };
  term: { id: string; name: string } | null;
  class: { id: string; name: string } | null;
  total: number;
  itemCount: number;
  invoiceCount: number;
};

export type FeeStructureDetail = FeeStructureSummary & {
  items: { id: string; feeCategoryId: string; categoryName: string; description: string; amount: number }[];
  canManage: boolean;
  /** Editing is allowed only while no (non-void) invoice was issued from it. */
  editable: boolean;
};

const structureInclude = {
  academicYear: { select: { id: true, name: true } },
  academicTerm: { select: { id: true, name: true } },
  class: { select: { id: true, name: true } },
  items: { orderBy: { sortOrder: "asc" as const }, include: { feeCategory: { select: { name: true } } } },
  _count: { select: { invoices: { where: { status: { not: "VOID" as const } } } } },
};

export async function listFeeStructures(
  db: PrismaClient,
  ctx: TenantContext,
  opts: { academicYearId: string | null; statuses: FeeStructureStatus[] },
): Promise<FeeStructureSummary[]> {
  requireView(ctx);
  const rows = await scopedDb(db, ctx.schoolId).feeStructure.findMany({
    where: { schoolId: ctx.schoolId, status: { in: opts.statuses }, ...(opts.academicYearId ? { academicYearId: opts.academicYearId } : {}) },
    orderBy: [{ academicYear: { startDate: "desc" } }, { name: "asc" }],
    include: structureInclude,
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    status: r.status,
    academicYear: r.academicYear,
    term: r.academicTerm,
    class: r.class,
    total: r.items.reduce((sum, i) => sum + i.amount, 0),
    itemCount: r.items.length,
    invoiceCount: r._count.invoices,
  }));
}

export async function getFeeStructure(db: PrismaClient, ctx: TenantContext, structureId: unknown): Promise<FeeStructureDetail> {
  requireView(ctx);
  const id = parseIdOrNotFound(structureId);
  const r = await scopedDb(db, ctx.schoolId).feeStructure.findFirst({ where: { schoolId: ctx.schoolId, id }, include: structureInclude });
  if (!r) throw new NotFoundError();
  const canManage = can(ctx, MANAGE);
  return {
    id: r.id,
    name: r.name,
    status: r.status,
    academicYear: r.academicYear,
    term: r.academicTerm,
    class: r.class,
    total: r.items.reduce((sum, i) => sum + i.amount, 0),
    itemCount: r.items.length,
    invoiceCount: r._count.invoices,
    items: r.items.map((i) => ({ id: i.id, feeCategoryId: i.feeCategoryId, categoryName: i.feeCategory.name, description: i.description, amount: i.amount })),
    canManage,
    editable: canManage && r._count.invoices === 0 && r.status !== "ARCHIVED",
  };
}

/** Checks that the year, term, class and categories all belong to this school (and fit together). */
async function checkStructureRefs(tx: Tx, ctx: TenantContext, v: FeeStructureOutput): Promise<ActionResult> {
  const year = await tx.academicYear.findUnique({ where: { id: v.academicYearId, schoolId: ctx.schoolId } });
  if (!year) return fail("Choose an academic year.", { academicYearId: "Choose an academic year." });
  if (v.academicTermId) {
    const term = await tx.academicTerm.findUnique({ where: { id: v.academicTermId, schoolId: ctx.schoolId } });
    if (!term || term.academicYearId !== year.id) return fail("Choose a term in the selected academic year.", { academicTermId: "Choose a term in the selected academic year." });
  }
  if (v.classId) {
    const cls = await tx.schoolClass.findUnique({ where: { id: v.classId, schoolId: ctx.schoolId } });
    if (!cls || cls.academicYearId !== year.id || cls.archivedAt) return fail("Choose a class in the selected academic year.", { classId: "Choose a class in the selected academic year." });
  }
  const categoryIds = [...new Set(v.items.map((i) => i.feeCategoryId))];
  const found = await tx.feeCategory.count({ where: { schoolId: ctx.schoolId, id: { in: categoryIds }, archivedAt: null } });
  if (found !== categoryIds.length) return fail("Choose a current fee category for every fee.", { items: "Choose a current fee category for every fee." });
  return ok();
}

const itemRows = (ctx: TenantContext, structureId: string, v: FeeStructureOutput) =>
  v.items.map((i, index) => ({
    schoolId: ctx.schoolId,
    feeStructureId: structureId,
    feeCategoryId: i.feeCategoryId,
    description: i.description,
    amount: i.amount,
    sortOrder: index,
  }));

export async function createFeeStructure(db: PrismaClient, ctx: TenantContext, input: unknown): Promise<ActionResult<{ id: string }>> {
  requirePermission(ctx, MANAGE);
  const parsed = feeStructureSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;
  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const refs = await checkStructureRefs(tx, ctx, v);
      if (!refs.ok) return refs;
      const s = await tx.feeStructure.create({
        data: { schoolId: ctx.schoolId, name: v.name, academicYearId: v.academicYearId, academicTermId: v.academicTermId, classId: v.classId },
      });
      await tx.feeStructureItem.createMany({ data: itemRows(ctx, s.id, v) });
      await writeAudit(tx, {
        action: "fee.structure.created",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "FeeStructure",
        entityId: s.id,
        metadata: { name: v.name, total: v.items.reduce((sum, i) => sum + i.amount, 0), items: v.items.length },
      });
      return ok({ id: s.id });
    }),
  );
}

export async function updateFeeStructure(db: PrismaClient, ctx: TenantContext, structureId: unknown, input: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(structureId);
  const parsed = feeStructureSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;
  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      // Lock the structure so an invoice can't be issued from it while it is being changed.
      await tx.$queryRaw`SELECT 1 FROM "fee_structures" WHERE "id" = ${id}::uuid AND "schoolId" = ${ctx.schoolId}::uuid FOR UPDATE`;
      const before = await tx.feeStructure.findUnique({ where: { id, schoolId: ctx.schoolId }, include: { items: true } });
      if (!before) throw new NotFoundError();
      if (before.status === "ARCHIVED") return fail("This fee structure is archived. Restore it before editing.");
      const invoices = await tx.studentInvoice.count({ where: { schoolId: ctx.schoolId, feeStructureId: id, status: { not: "VOID" } } });
      if (invoices > 0) return fail("Invoices were already issued from this fee structure, so it can't be changed. Duplicate it and edit the copy.");
      const refs = await checkStructureRefs(tx, ctx, v);
      if (!refs.ok) return refs;

      await tx.feeStructure.update({
        where: { id, schoolId: ctx.schoolId },
        data: { name: v.name, academicYearId: v.academicYearId, academicTermId: v.academicTermId, classId: v.classId },
      });
      await tx.feeStructureItem.deleteMany({ where: { schoolId: ctx.schoolId, feeStructureId: id } });
      await tx.feeStructureItem.createMany({ data: itemRows(ctx, id, v) });
      await writeAudit(tx, {
        action: "fee.structure.updated",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "FeeStructure",
        entityId: id,
        metadata: {
          name: v.name,
          totalBefore: before.items.reduce((sum, i) => sum + i.amount, 0),
          totalAfter: v.items.reduce((sum, i) => sum + i.amount, 0),
        },
      });
      return ok();
    }),
  );
}

const STRUCTURE_STATUS_CHANGES: Record<FeeStructureStatus, readonly FeeStructureStatus[]> = {
  DRAFT: ["ACTIVE"],
  ACTIVE: ["ARCHIVED", "DRAFT"],
  ARCHIVED: ["ACTIVE"],
};

export async function setFeeStructureStatus(db: PrismaClient, ctx: TenantContext, structureId: unknown, status: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(structureId);
  if (status !== "DRAFT" && status !== "ACTIVE" && status !== "ARCHIVED") return fail("Unknown status.");
  return scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "fee_structures" WHERE "id" = ${id}::uuid AND "schoolId" = ${ctx.schoolId}::uuid FOR UPDATE`;
    const s = await tx.feeStructure.findUnique({ where: { id, schoolId: ctx.schoolId } });
    if (!s) throw new NotFoundError();
    if (s.status === status) return ok();
    if (!STRUCTURE_STATUS_CHANGES[s.status].includes(status)) return fail("This change isn't allowed. Refresh the page and try again.");
    if (status === "DRAFT") {
      const invoices = await tx.studentInvoice.count({ where: { schoolId: ctx.schoolId, feeStructureId: id, status: { not: "VOID" } } });
      if (invoices > 0) return fail("Invoices were already issued from this fee structure, so it can't go back to draft.");
    }
    await tx.feeStructure.update({ where: { id, schoolId: ctx.schoolId }, data: { status } });
    await writeAudit(tx, {
      action: "fee.structure.status_changed",
      schoolId: ctx.schoolId,
      actorUserId: ctx.userId,
      entityType: "FeeStructure",
      entityId: id,
      metadata: { name: s.name, from: s.status, to: status },
    });
    return ok();
  });
}

/** Copies a structure (e.g. last term's fees) into a new DRAFT, to adjust and reuse. */
export async function duplicateFeeStructure(db: PrismaClient, ctx: TenantContext, structureId: unknown): Promise<ActionResult<{ id: string }>> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(structureId);
  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const s = await tx.feeStructure.findUnique({ where: { id, schoolId: ctx.schoolId }, include: { items: { orderBy: { sortOrder: "asc" } } } });
      if (!s) throw new NotFoundError();
      // Find a free name: "X (copy)", "X (copy 2)", ...
      let name = `${s.name} (copy)`.slice(0, 80);
      for (let n = 2; await tx.feeStructure.findFirst({ where: { schoolId: ctx.schoolId, academicYearId: s.academicYearId, name } }); n++) {
        name = `${s.name} (copy ${n})`.slice(0, 80);
      }
      const copy = await tx.feeStructure.create({
        data: { schoolId: ctx.schoolId, name, academicYearId: s.academicYearId, academicTermId: s.academicTermId, classId: s.classId },
      });
      await tx.feeStructureItem.createMany({
        data: s.items.map((i) => ({
          schoolId: ctx.schoolId,
          feeStructureId: copy.id,
          feeCategoryId: i.feeCategoryId,
          description: i.description,
          amount: i.amount,
          sortOrder: i.sortOrder,
        })),
      });
      await writeAudit(tx, {
        action: "fee.structure.duplicated",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "FeeStructure",
        entityId: copy.id,
        metadata: { from: s.id, name },
      });
      return ok({ id: copy.id });
    }),
  );
}
