import "server-only";
import type { FeeStructureStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { can, requirePermission } from "@/server/permissions/guard";
import { getFeeStructure, listFeeCategories, listFeeStructures } from "@/server/services/fees";
import { fullName, getInvoice, getStudentAccount, listInvoices, type InvoiceFilter } from "@/server/services/invoices";
import { scopedDb } from "@/server/tenant/scoped-db";
import type { TenantContext } from "@/server/tenant/resolve";
import { todayIn } from "@/server/services/sequences";

/** Read-only loaders for the fee and invoice pages (pages may not import the db). */

export const loadFeeCategories = (ctx: TenantContext, includeArchived: boolean) => listFeeCategories(db, ctx, { includeArchived });

export const loadFeeStructures = (ctx: TenantContext, opts: { academicYearId: string | null; statuses: FeeStructureStatus[] }) =>
  listFeeStructures(db, ctx, opts);

export const loadFeeStructure = (ctx: TenantContext, id: unknown) => getFeeStructure(db, ctx, id);

export const loadInvoices = (ctx: TenantContext, opts: { page: number; pageSize: number; q: string; filter: InvoiceFilter }) =>
  listInvoices(db, ctx, opts);

export const loadInvoice = (ctx: TenantContext, id: unknown) => getInvoice(db, ctx, id);

/** The student's invoices, or null if this person may not see invoices. */
export function loadStudentAccount(ctx: TenantContext, studentId: string) {
  return can(ctx, "invoices.view") || can(ctx, "invoices.manage") ? getStudentAccount(db, ctx, studentId) : Promise.resolve(null);
}

/**
 * Choices for the fee structure form: years with their terms and classes, and categories.
 * Names only, for people who can manage fees.
 */
export async function loadFeeFormOptions(ctx: TenantContext) {
  requirePermission(ctx, "fees.manage");
  const sdb = scopedDb(db, ctx.schoolId);
  const [years, categories, school] = await Promise.all([
    sdb.academicYear.findMany({
      where: { schoolId: ctx.schoolId },
      orderBy: { startDate: "desc" },
      select: {
        id: true,
        name: true,
        isCurrent: true,
        terms: { orderBy: { sequence: "asc" }, select: { id: true, name: true } },
        classes: { where: { archivedAt: null }, orderBy: [{ level: "asc" }, { name: "asc" }], select: { id: true, name: true } },
      },
    }),
    listFeeCategories(db, ctx, { includeArchived: false }),
    sdb.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timeZone: true, currency: true } }),
  ]);
  return { years, categories: categories.map((c) => ({ id: c.id, name: c.name })), today: todayIn(school.timeZone), currency: school.currency };
}

/** Choices for the invoice forms: active fee structures (with their lines) and categories. */
export async function loadInvoiceFormOptions(ctx: TenantContext) {
  requirePermission(ctx, "invoices.manage");
  const sdb = scopedDb(db, ctx.schoolId);
  const [structures, categories, school, classes] = await Promise.all([
    sdb.feeStructure.findMany({
      where: { schoolId: ctx.schoolId, status: "ACTIVE" },
      orderBy: [{ academicYear: { startDate: "desc" } }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        academicYearId: true,
        classId: true,
        academicYear: { select: { name: true } },
        items: { orderBy: { sortOrder: "asc" }, select: { description: true, amount: true } },
      },
    }),
    listFeeCategories(db, ctx, { includeArchived: false }),
    sdb.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timeZone: true, currency: true } }),
    sdb.schoolClass.findMany({
      where: { schoolId: ctx.schoolId, archivedAt: null },
      orderBy: [{ academicYear: { startDate: "desc" } }, { name: "asc" }],
      select: { id: true, name: true, academicYearId: true, academicYear: { select: { name: true } }, _count: { select: { enrollments: { where: { status: "ACTIVE" } } } } },
    }),
  ]);
  return {
    structures: structures.map((s) => ({
      id: s.id,
      name: s.name,
      academicYearId: s.academicYearId,
      classId: s.classId,
      yearName: s.academicYear.name,
      items: s.items,
      total: s.items.reduce((sum, i) => sum + i.amount, 0),
    })),
    classes: classes.map((c) => ({ id: c.id, name: c.name, academicYearId: c.academicYearId, yearName: c.academicYear.name, students: c._count.enrollments })),
    categories: categories.map((c) => ({ id: c.id, name: c.name })),
    today: todayIn(school.timeZone),
    currency: school.currency,
  };
}

/** The school's currency and date format, for showing money and dates. */
export async function loadMoneyDisplay(ctx: TenantContext) {
  const school = await scopedDb(db, ctx.schoolId).school.findUniqueOrThrow({
    where: { id: ctx.schoolId },
    select: { currency: true, dateFormat: true },
  });
  return school;
}

/** A current student to pre-fill the new-invoice form (from ?student=), or null if not found. */
export async function loadInvoiceStudent(ctx: TenantContext, studentId: string) {
  requirePermission(ctx, "invoices.manage");
  if (!/^[0-9a-f-]{36}$/i.test(studentId)) return null;
  const s = await scopedDb(db, ctx.schoolId).student.findFirst({
    where: { schoolId: ctx.schoolId, id: studentId, admissionStatus: "ADMITTED" },
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      admissionNumber: true,
      enrollments: { where: { status: "ACTIVE" }, orderBy: { startDate: "desc" }, take: 1, select: { class: { select: { name: true } } } },
    },
  });
  if (!s) return null;
  return {
    id: s.id,
    name: fullName(s),
    admissionNumber: s.admissionNumber,
    className: s.enrollments[0]?.class.name ?? null,
  };
}
