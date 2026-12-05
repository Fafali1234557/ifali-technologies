import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { academicTermSchema, academicYearSchema, idSchema } from "@/features/settings/schemas";
import { writeAudit } from "@/server/audit/audit";
import { NotFoundError } from "@/server/errors";
import { requirePermission } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";
import { fail, fromZodError, ok, type ActionResult } from "./result";

/**
 * Academic years and terms for ONE school (the one in `ctx`).
 *
 * A school can have any number of terms per year (not fixed at three).
 * The database itself enforces the hard rules (see the academic_calendar migration):
 * no overlapping dates, terms inside their year, one current year and term, and a
 * current term inside the current year. This file turns those refusals into plain
 * messages, and does the multi-step changes (like "make this term current") in one
 * transaction so they happen completely or not at all.
 */

const MANAGE = "academic.manage" as const;
const VIEW = "academic.view" as const;

/** Dates are stored as calendar days (no time). "2026-09-01" <-> Date at midnight UTC. */
export const toDbDate = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
export const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);

export type TermView = {
  id: string;
  name: string;
  sequence: number;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
};

export type YearView = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  terms: TermView[];
};

export async function listAcademicCalendar(db: PrismaClient, ctx: TenantContext): Promise<YearView[]> {
  requirePermission(ctx, VIEW);
  const years = await scopedDb(db, ctx.schoolId).academicYear.findMany({
    where: { schoolId: ctx.schoolId },
    orderBy: { startDate: "desc" },
    include: { terms: { orderBy: { sequence: "asc" } } },
  });
  return years.map((y) => ({
    id: y.id,
    name: y.name,
    startDate: fromDbDate(y.startDate),
    endDate: fromDbDate(y.endDate),
    isCurrent: y.isCurrent,
    terms: y.terms.map((t) => ({
      id: t.id,
      name: t.name,
      sequence: t.sequence,
      startDate: fromDbDate(t.startDate),
      endDate: fromDbDate(t.endDate),
      isCurrent: t.isCurrent,
    })),
  }));
}

export type CurrentPeriod = { yearName: string | null; termName: string | null };

/** The current year and term names, for the top bar and dashboards. Not permission-gated: just names. */
export async function getCurrentPeriod(db: PrismaClient, schoolId: string): Promise<CurrentPeriod> {
  const sdb = scopedDb(db, schoolId);
  const [year, term] = await Promise.all([
    sdb.academicYear.findFirst({ where: { schoolId, isCurrent: true }, select: { name: true } }),
    sdb.academicTerm.findFirst({ where: { schoolId, isCurrent: true }, select: { name: true } }),
  ]);
  return { yearName: year?.name ?? null, termName: term?.name ?? null };
}

// ── Error translation ───────────────────────────────────────────

/** Collects the database's own error text, wherever Prisma put it. */
function dbErrorText(error: Prisma.PrismaClientKnownRequestError): string {
  const cause = (error.meta as { driverAdapterError?: { cause?: { originalMessage?: string } } } | undefined)
    ?.driverAdapterError?.cause;
  return `${error.message} ${cause?.originalMessage ?? ""}`;
}

const DB_RULES: { match: string; message: string; field?: string }[] = [
  { match: "academic_years_schoolId_name_key", message: "Another academic year already has this name.", field: "name" },
  { match: "academic_terms_schoolId_academicYearId_name_key", message: "Another term in this year already has this name.", field: "name" },
  { match: "academic_terms_schoolId_academicYearId_sequence_key", message: "Another term in this year already has this position.", field: "sequence" },
  { match: "academic_years_no_overlap", message: "These dates overlap another academic year.", field: "startDate" },
  { match: "academic_terms_no_overlap", message: "These dates overlap another term in this year.", field: "startDate" },
  { match: "dates_order", message: "The end date must be after the start date.", field: "endDate" },
  { match: "must fall within its academic year", message: "The term's dates must be inside its academic year.", field: "startDate" },
  { match: "must contain all of its terms", message: "The year's dates must still include all of its terms. Change those terms first.", field: "startDate" },
  { match: "current term must belong to the current academic year", message: "The current term must be in the current academic year." },
  { match: "one_current_per_school", message: "Someone else changed the current period at the same time. Please try again." },
];

/** Returns a friendly result for a rule the database refused, or rethrows anything unexpected. */
function translateDbError(error: unknown): ActionResult<never> {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2025") throw new NotFoundError();
    if (error.code === "P2003") return fail("This is still in use, so it cannot be deleted.");
    const text = dbErrorText(error);
    const rule = DB_RULES.find((r) => text.includes(r.match));
    if (rule) return fail(rule.message, rule.field ? { [rule.field]: rule.message } : undefined);
  }
  throw error;
}

async function guarded<T>(work: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await work();
  } catch (error) {
    return translateDbError(error);
  }
}

function parseId(id: unknown): string {
  const parsed = idSchema.safeParse(id);
  // A malformed id is treated exactly like an id from another school: "not found".
  if (!parsed.success) throw new NotFoundError();
  return parsed.data;
}

// ── Years ───────────────────────────────────────────────────────

export async function createAcademicYear(
  db: PrismaClient,
  ctx: TenantContext,
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  requirePermission(ctx, MANAGE);
  const parsed = academicYearSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { name, startDate, endDate } = parsed.data;

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const year = await tx.academicYear.create({
        data: { schoolId: ctx.schoolId, name, startDate: toDbDate(startDate), endDate: toDbDate(endDate) },
      });
      await writeAudit(tx, {
        action: "academic.year.created",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "AcademicYear",
        entityId: year.id,
        metadata: { name, startDate, endDate },
      });
      return ok({ id: year.id });
    }),
  );
}

export async function updateAcademicYear(
  db: PrismaClient,
  ctx: TenantContext,
  yearId: unknown,
  input: unknown,
): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseId(yearId);
  const parsed = academicYearSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { name, startDate, endDate } = parsed.data;

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      await tx.academicYear.update({
        where: { id, schoolId: ctx.schoolId },
        data: { name, startDate: toDbDate(startDate), endDate: toDbDate(endDate) },
      });
      await writeAudit(tx, {
        action: "academic.year.updated",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "AcademicYear",
        entityId: id,
        metadata: { name, startDate, endDate },
      });
      return ok();
    }),
  );
}

/** Only an empty year (no terms) can be deleted. Later modules (classes, fees) will also block it. */
export async function deleteAcademicYear(db: PrismaClient, ctx: TenantContext, yearId: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseId(yearId);

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const year = await tx.academicYear.findUnique({
        where: { id, schoolId: ctx.schoolId },
        include: { _count: { select: { terms: true } } },
      });
      if (!year) throw new NotFoundError();
      if (year._count.terms > 0) return fail("Delete this year's terms first.");
      await tx.academicYear.delete({ where: { id, schoolId: ctx.schoolId } });
      await writeAudit(tx, {
        action: "academic.year.deleted",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "AcademicYear",
        entityId: id,
        metadata: { name: year.name, wasCurrent: year.isCurrent },
      });
      return ok();
    }),
  );
}

/**
 * Makes one year the current year. The current term is cleared if it belongs to
 * another year (a current term must be inside the current year).
 */
export async function setCurrentAcademicYear(db: PrismaClient, ctx: TenantContext, yearId: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseId(yearId);

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const year = await tx.academicYear.findUnique({ where: { id, schoolId: ctx.schoolId } });
      if (!year) throw new NotFoundError();
      if (year.isCurrent) return ok();
      await tx.academicTerm.updateMany({
        where: { schoolId: ctx.schoolId, isCurrent: true, academicYearId: { not: id } },
        data: { isCurrent: false },
      });
      await tx.academicYear.updateMany({ where: { schoolId: ctx.schoolId, isCurrent: true }, data: { isCurrent: false } });
      await tx.academicYear.update({ where: { id, schoolId: ctx.schoolId }, data: { isCurrent: true } });
      await writeAudit(tx, {
        action: "academic.year.set_current",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "AcademicYear",
        entityId: id,
        metadata: { name: year.name },
      });
      return ok();
    }),
  );
}

// ── Terms ───────────────────────────────────────────────────────

export async function createAcademicTerm(
  db: PrismaClient,
  ctx: TenantContext,
  yearId: unknown,
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  requirePermission(ctx, MANAGE);
  const academicYearId = parseId(yearId);
  const parsed = academicTermSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { name, sequence, startDate, endDate } = parsed.data;

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      // The year must belong to THIS school. (The composite foreign key would also refuse it.)
      const year = await tx.academicYear.findUnique({ where: { id: academicYearId, schoolId: ctx.schoolId } });
      if (!year) throw new NotFoundError();
      const term = await tx.academicTerm.create({
        data: {
          schoolId: ctx.schoolId,
          academicYearId,
          name,
          sequence,
          startDate: toDbDate(startDate),
          endDate: toDbDate(endDate),
        },
      });
      await writeAudit(tx, {
        action: "academic.term.created",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "AcademicTerm",
        entityId: term.id,
        metadata: { yearName: year.name, name, sequence, startDate, endDate },
      });
      return ok({ id: term.id });
    }),
  );
}

export async function updateAcademicTerm(
  db: PrismaClient,
  ctx: TenantContext,
  termId: unknown,
  input: unknown,
): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseId(termId);
  const parsed = academicTermSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { name, sequence, startDate, endDate } = parsed.data;

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      // A term never moves to another year: academicYearId is not editable.
      await tx.academicTerm.update({
        where: { id, schoolId: ctx.schoolId },
        data: { name, sequence, startDate: toDbDate(startDate), endDate: toDbDate(endDate) },
      });
      await writeAudit(tx, {
        action: "academic.term.updated",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "AcademicTerm",
        entityId: id,
        metadata: { name, sequence, startDate, endDate },
      });
      return ok();
    }),
  );
}

export async function deleteAcademicTerm(db: PrismaClient, ctx: TenantContext, termId: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseId(termId);

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const term = await tx.academicTerm.findUnique({ where: { id, schoolId: ctx.schoolId } });
      if (!term) throw new NotFoundError();
      await tx.academicTerm.delete({ where: { id, schoolId: ctx.schoolId } });
      await writeAudit(tx, {
        action: "academic.term.deleted",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "AcademicTerm",
        entityId: id,
        metadata: { name: term.name, wasCurrent: term.isCurrent },
      });
      return ok();
    }),
  );
}

/** Makes one term current. Its year becomes the current year too, so the two always agree. */
export async function setCurrentAcademicTerm(db: PrismaClient, ctx: TenantContext, termId: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseId(termId);

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const term = await tx.academicTerm.findUnique({
        where: { id, schoolId: ctx.schoolId },
        include: { academicYear: true },
      });
      if (!term) throw new NotFoundError();
      if (term.isCurrent && term.academicYear.isCurrent) return ok();

      await tx.academicTerm.updateMany({ where: { schoolId: ctx.schoolId, isCurrent: true }, data: { isCurrent: false } });
      if (!term.academicYear.isCurrent) {
        await tx.academicYear.updateMany({ where: { schoolId: ctx.schoolId, isCurrent: true }, data: { isCurrent: false } });
        await tx.academicYear.update({ where: { id: term.academicYearId, schoolId: ctx.schoolId }, data: { isCurrent: true } });
      }
      await tx.academicTerm.update({ where: { id, schoolId: ctx.schoolId }, data: { isCurrent: true } });
      await writeAudit(tx, {
        action: "academic.term.set_current",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "AcademicTerm",
        entityId: id,
        metadata: { name: term.name, yearName: term.academicYear.name, yearMadeCurrent: !term.academicYear.isCurrent },
      });
      return ok();
    }),
  );
}
