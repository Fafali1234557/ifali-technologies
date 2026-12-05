import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { InvoiceItemKind, InvoiceStatus } from "@/generated/prisma/enums";
import { classInvoiceSchema, createInvoiceSchema, voidInvoiceSchema } from "@/features/invoices/schemas";
import { percentOf } from "@/lib/money";
import { writeAudit } from "@/server/audit/audit";
import { NotFoundError } from "@/server/errors";
import { can, requirePermission } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";
import { fromDbDate, toDbDate } from "./academic-calendar";
import { guardDbRules, type DbRule } from "./db-errors";
import { parseIdOrNotFound } from "./ids";
import { fail, fromZodError, ok, type ActionResult } from "./result";
import { nextSequenceValue, todayIn } from "./sequences";

/**
 * Student invoices for ONE school. All amounts are whole pesewas.
 *
 * - An invoice is issued once and never edited or deleted. The database enforces this:
 *   its lines can only be written in the transaction that creates it, its amounts can't
 *   change, and the totals must equal the sum of the lines.
 * - A mistake is fixed by VOIDING the invoice (with a reason) and issuing a new one.
 * - Invoice numbers (INV-2026-000001) come from a per-school, per-year counter.
 * - A student gets at most one (non-void) invoice per fee structure, so "invoice the
 *   whole class" can safely be run again later to pick up newly admitted students.
 * - Payments (services/payments.ts) update `amountPaid` and the PARTIALLY_PAID / PAID status.
 */

const MANAGE = "invoices.manage" as const;

type ScopedClient = ReturnType<typeof scopedDb>;
type Tx = Omit<ScopedClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;
type Failure = { ok: false; error: string; fieldErrors?: Record<string, string> };

const DB_RULES: DbRule[] = [
  { match: "invoices_one_per_student_structure", message: "This student already has an invoice for this fee structure. Void it first to issue a new one.", field: "feeStructureId" },
  { match: "student_invoices_schoolId_invoiceNumber_key", message: "Another invoice was issued at the same moment. Please try again." },
  { match: "invoices_due_after_issue", message: "The due date can't be before the issue date.", field: "dueDate" },
  { match: "invoice_items_amount_range", message: "Each amount must be from 0.01 to 100,000.00.", field: "lines" },
];

/** Thrown inside a transaction to undo everything and return a friendly result instead. */
class RollbackWith extends Error {
  constructor(readonly result: Failure) {
    super(result.error);
  }
}

async function guarded<T>(work: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await guardDbRules(work, DB_RULES);
  } catch (error) {
    if (error instanceof RollbackWith) return error.result;
    throw error;
  }
}

function requireView(ctx: TenantContext) {
  if (!can(ctx, MANAGE)) requirePermission(ctx, "invoices.view");
}

export const fullName = (s: { firstName: string; middleName: string | null; lastName: string }) =>
  [s.firstName, s.middleName, s.lastName].filter(Boolean).join(" ");

export const formatInvoiceNumber = (year: number, n: number) => `INV-${year}-${String(n).padStart(6, "0")}`;

type Line = { kind: InvoiceItemKind; description: string; amount: number; feeCategoryId: string | null };

/**
 * Writes one invoice and its lines. Must run inside a transaction.
 * The caller has already checked the student, structure and lines.
 */
async function writeInvoice(
  tx: Tx,
  ctx: TenantContext,
  args: {
    studentId: string;
    feeStructureId: string | null;
    academicTermId: string | null;
    title: string;
    currency: string;
    issueDate: string;
    dueDate: string;
    lines: Line[];
  },
): Promise<{ id: string; invoiceNumber: string; total: number }> {
  const subtotal = args.lines.filter((l) => l.kind === "CHARGE").reduce((s, l) => s + l.amount, 0);
  const discountTotal = args.lines.filter((l) => l.kind === "DISCOUNT").reduce((s, l) => s + l.amount, 0);
  const total = subtotal - discountTotal;
  const year = Number(args.issueDate.slice(0, 4));
  const invoiceNumber = formatInvoiceNumber(year, await nextSequenceValue(tx, ctx.schoolId, `INVOICE:${year}`));
  const invoice = await tx.studentInvoice.create({
    data: {
      schoolId: ctx.schoolId,
      invoiceNumber,
      studentId: args.studentId,
      feeStructureId: args.feeStructureId,
      academicTermId: args.academicTermId,
      title: args.title,
      currency: args.currency,
      issueDate: toDbDate(args.issueDate),
      dueDate: toDbDate(args.dueDate),
      subtotal,
      discountTotal,
      total,
      // Nothing to pay (e.g. a full scholarship) counts as settled.
      status: total === 0 ? "PAID" : "ISSUED",
      createdById: ctx.userId,
    },
  });
  await tx.invoiceItem.createMany({
    data: args.lines.map((l, i) => ({
      schoolId: ctx.schoolId,
      invoiceId: invoice.id,
      feeCategoryId: l.feeCategoryId,
      description: l.description,
      kind: l.kind,
      amount: l.amount,
      sortOrder: i,
    })),
  });
  return { id: invoice.id, invoiceNumber, total };
}

/** Loads an ACTIVE fee structure of this school, locked against edits while invoicing. */
async function activeStructure(tx: Tx, ctx: TenantContext, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "fee_structures" WHERE "id" = ${id}::uuid AND "schoolId" = ${ctx.schoolId}::uuid FOR SHARE`;
  const s = await tx.feeStructure.findUnique({ where: { id, schoolId: ctx.schoolId }, include: { items: { orderBy: { sortOrder: "asc" } } } });
  if (!s) return null;
  return s;
}

async function schoolMoneySettings(tx: Tx, schoolId: string) {
  return tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { currency: true, timeZone: true } });
}

// ── Issuing ─────────────────────────────────────────────────────

export async function createInvoice(
  db: PrismaClient,
  ctx: TenantContext,
  input: unknown,
): Promise<ActionResult<{ id: string; invoiceNumber: string }>> {
  requirePermission(ctx, MANAGE);
  const parsed = createInvoiceSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      const student = await tx.student.findUnique({ where: { id: v.studentId, schoolId: ctx.schoolId } });
      // Another school's student looks exactly like one that does not exist.
      if (!student || student.admissionStatus !== "ADMITTED") {
        return fail("Choose a current (admitted) student.", { studentId: "Choose a current (admitted) student." });
      }

      const lines: Line[] = [];
      let academicTermId: string | null = null;
      if (v.feeStructureId) {
        const s = await activeStructure(tx, ctx, v.feeStructureId);
        if (!s || s.status !== "ACTIVE") return fail("Choose an active fee structure.", { feeStructureId: "Choose an active fee structure." });
        academicTermId = s.academicTermId;
        for (const i of s.items) lines.push({ kind: "CHARGE", description: i.description, amount: i.amount, feeCategoryId: i.feeCategoryId });
      }

      const extraCategories = [...new Set(v.lines.map((l) => l.feeCategoryId).filter((c): c is string => c !== null))];
      if (extraCategories.length > 0) {
        const found = await tx.feeCategory.count({ where: { schoolId: ctx.schoolId, id: { in: extraCategories }, archivedAt: null } });
        if (found !== extraCategories.length) return fail("Choose a current fee category for every line.", { lines: "Choose a current fee category for every line." });
      }
      for (const l of v.lines) lines.push({ kind: "CHARGE", description: l.description, amount: l.amount, feeCategoryId: l.feeCategoryId });

      const subtotal = lines.reduce((s, l) => s + l.amount, 0);
      if (lines.length > 60) return fail("An invoice can have at most 60 lines.", { lines: "An invoice can have at most 60 lines." });
      if (v.discount.type !== "none") {
        const discount = v.discount.type === "amount" ? v.discount.amount : percentOf(subtotal, v.discount.percent);
        if (discount > subtotal) return fail("The discount can't be more than the charges.", { discount: "The discount can't be more than the charges." });
        if (discount > 0) {
          const label = v.discount.type === "percent" ? `${v.discount.reason} (${v.discount.percent}%)` : v.discount.reason;
          lines.push({ kind: "DISCOUNT", description: label.slice(0, 120), amount: discount, feeCategoryId: null });
        }
      }

      const school = await schoolMoneySettings(tx, ctx.schoolId);
      const invoice = await writeInvoice(tx, ctx, {
        studentId: student.id,
        feeStructureId: v.feeStructureId,
        academicTermId,
        title: v.title,
        currency: school.currency,
        issueDate: v.issueDate,
        dueDate: v.dueDate,
        lines,
      });
      await writeAudit(tx, {
        action: "invoice.issued",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "StudentInvoice",
        entityId: invoice.id,
        metadata: { invoiceNumber: invoice.invoiceNumber, student: student.admissionNumber, total: invoice.total, discount: v.discount.type },
      });
      return ok({ id: invoice.id, invoiceNumber: invoice.invoiceNumber });
    }),
  );
}

export type ClassInvoiceResult = { created: number; skipped: number; totalBilled: number };

/**
 * Issues an invoice from one fee structure to every current student of a class.
 * Students who already have a (non-void) invoice for that structure are skipped, so it is
 * safe to run again after more students join. All-or-nothing: one transaction.
 */
export async function issueClassInvoices(db: PrismaClient, ctx: TenantContext, input: unknown): Promise<ActionResult<ClassInvoiceResult>> {
  requirePermission(ctx, MANAGE);
  const parsed = classInvoiceSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(
      async (tx) => {
        const s = await activeStructure(tx, ctx, v.feeStructureId);
        if (!s || s.status !== "ACTIVE") return fail("Choose an active fee structure.", { feeStructureId: "Choose an active fee structure." });
        if (s.items.length === 0) return fail("This fee structure has no fees.");
        const cls = await tx.schoolClass.findUnique({ where: { id: v.classId, schoolId: ctx.schoolId } });
        if (!cls || cls.archivedAt || cls.academicYearId !== s.academicYearId || (s.classId && s.classId !== cls.id)) {
          const message = s.classId ? "This fee structure is for a different class." : "Choose a class in the fee structure's academic year.";
          return fail(message, { classId: message });
        }

        const enrolled = await tx.studentClassEnrollment.findMany({
          where: { schoolId: ctx.schoolId, classId: cls.id, status: "ACTIVE", student: { admissionStatus: "ADMITTED" } },
          select: { studentId: true },
        });
        const already = new Set(
          (
            await tx.studentInvoice.findMany({
              where: { schoolId: ctx.schoolId, feeStructureId: s.id, status: { not: "VOID" }, studentId: { in: enrolled.map((e) => e.studentId) } },
              select: { studentId: true },
            })
          ).map((i) => i.studentId),
        );
        const toInvoice = enrolled.filter((e) => !already.has(e.studentId));
        const school = await schoolMoneySettings(tx, ctx.schoolId);
        const lines: Line[] = s.items.map((i) => ({ kind: "CHARGE", description: i.description, amount: i.amount, feeCategoryId: i.feeCategoryId }));

        let totalBilled = 0;
        for (const e of toInvoice) {
          const invoice = await writeInvoice(tx, ctx, {
            studentId: e.studentId,
            feeStructureId: s.id,
            academicTermId: s.academicTermId,
            title: s.name,
            currency: school.currency,
            issueDate: v.issueDate,
            dueDate: v.dueDate,
            lines,
          });
          totalBilled += invoice.total;
          await writeAudit(tx, {
            action: "invoice.issued",
            schoolId: ctx.schoolId,
            actorUserId: ctx.userId,
            entityType: "StudentInvoice",
            entityId: invoice.id,
            metadata: { invoiceNumber: invoice.invoiceNumber, total: invoice.total, viaClass: cls.name },
          });
        }
        await writeAudit(tx, {
          action: "invoice.class_issued",
          schoolId: ctx.schoolId,
          actorUserId: ctx.userId,
          entityType: "FeeStructure",
          entityId: s.id,
          metadata: { class: cls.name, created: toInvoice.length, skipped: already.size, totalBilled },
        });
        return ok({ created: toInvoice.length, skipped: already.size, totalBilled });
      },
      // A large class means many rows; allow more than the default 5 seconds.
      { timeout: 60_000, maxWait: 10_000 },
    ),
  );
}

/** Cancels an unpaid invoice, keeping it on record with the reason. */
export async function voidInvoice(db: PrismaClient, ctx: TenantContext, invoiceId: unknown, input: unknown): Promise<ActionResult> {
  requirePermission(ctx, MANAGE);
  const id = parseIdOrNotFound(invoiceId);
  const parsed = voidInvoiceSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);

  return guarded(() =>
    scopedDb(db, ctx.schoolId).$transaction(async (tx) => {
      // Lock the invoice: a payment can't be recorded against it while it is being voided.
      await tx.$queryRaw`SELECT 1 FROM "student_invoices" WHERE "id" = ${id}::uuid AND "schoolId" = ${ctx.schoolId}::uuid FOR UPDATE`;
      const inv = await tx.studentInvoice.findUnique({ where: { id, schoolId: ctx.schoolId } });
      if (!inv) throw new NotFoundError();
      if (inv.status === "VOID") return ok();
      if (inv.amountPaid > 0) return fail("Payments were recorded on this invoice. Reverse them before voiding it.");
      await tx.studentInvoice.update({
        where: { id, schoolId: ctx.schoolId },
        data: { status: "VOID", voidedAt: new Date(), voidReason: parsed.data.reason, voidedById: ctx.userId },
      });
      await writeAudit(tx, {
        action: "invoice.voided",
        schoolId: ctx.schoolId,
        actorUserId: ctx.userId,
        entityType: "StudentInvoice",
        entityId: id,
        metadata: { invoiceNumber: inv.invoiceNumber, total: inv.total, reason: parsed.data.reason },
      });
      return ok();
    }),
  );
}

// ── Reading ─────────────────────────────────────────────────────

export const INVOICE_FILTERS = ["outstanding", "overdue", "paid", "void", "all"] as const;
export type InvoiceFilter = (typeof INVOICE_FILTERS)[number];

export type InvoiceListItem = {
  id: string;
  invoiceNumber: string;
  title: string;
  student: { id: string; name: string; admissionNumber: string };
  issueDate: string;
  dueDate: string;
  currency: string;
  total: number;
  amountPaid: number;
  balance: number;
  status: InvoiceStatus;
  overdue: boolean;
};

const OPEN: InvoiceStatus[] = ["ISSUED", "PARTIALLY_PAID"];

function filterWhere(filter: InvoiceFilter, today: string): Prisma.StudentInvoiceWhereInput {
  switch (filter) {
    case "outstanding":
      return { status: { in: OPEN } };
    case "overdue":
      return { status: { in: OPEN }, dueDate: { lt: toDbDate(today) } };
    case "paid":
      return { status: "PAID" };
    case "void":
      return { status: "VOID" };
    default:
      return {};
  }
}

function toListItem(
  i: Prisma.StudentInvoiceGetPayload<{ include: { student: { select: { id: true; firstName: true; middleName: true; lastName: true; admissionNumber: true } } } }>,
  today: string,
): InvoiceListItem {
  const open = OPEN.includes(i.status);
  return {
    id: i.id,
    invoiceNumber: i.invoiceNumber,
    title: i.title,
    student: { id: i.student.id, name: fullName(i.student), admissionNumber: i.student.admissionNumber },
    issueDate: fromDbDate(i.issueDate),
    dueDate: fromDbDate(i.dueDate),
    currency: i.currency,
    total: i.total,
    amountPaid: i.amountPaid,
    balance: open ? i.total - i.amountPaid : 0,
    status: i.status,
    overdue: open && fromDbDate(i.dueDate) < today,
  };
}

const studentSelect = { id: true, firstName: true, middleName: true, lastName: true, admissionNumber: true } as const;

export async function listInvoices(
  db: PrismaClient,
  ctx: TenantContext,
  opts: { page: number; pageSize: number; q: string; filter: InvoiceFilter },
): Promise<{ invoices: InvoiceListItem[]; total: number; outstanding: number }> {
  requireView(ctx);
  const sdb = scopedDb(db, ctx.schoolId);
  const school = await sdb.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timeZone: true } });
  const today = todayIn(school.timeZone);
  const and: Prisma.StudentInvoiceWhereInput[] = [filterWhere(opts.filter, today)];
  for (const word of opts.q.split(/\s+/).filter(Boolean).slice(0, 5)) {
    and.push({
      OR: [
        { invoiceNumber: { contains: word, mode: "insensitive" } },
        { title: { contains: word, mode: "insensitive" } },
        { student: { firstName: { contains: word, mode: "insensitive" } } },
        { student: { lastName: { contains: word, mode: "insensitive" } } },
        { student: { admissionNumber: { contains: word, mode: "insensitive" } } },
      ],
    });
  }
  const where: Prisma.StudentInvoiceWhereInput = { schoolId: ctx.schoolId, AND: and };
  const [rows, total, sums] = await Promise.all([
    sdb.studentInvoice.findMany({
      where,
      orderBy: [{ issueDate: "desc" }, { invoiceNumber: "desc" }],
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
      include: { student: { select: studentSelect } },
    }),
    sdb.studentInvoice.count({ where }),
    sdb.studentInvoice.aggregate({ where: { AND: [where, { status: { in: OPEN } }] }, _sum: { total: true, amountPaid: true } }),
  ]);
  return {
    invoices: rows.map((r) => toListItem(r, today)),
    total,
    outstanding: (sums._sum.total ?? 0) - (sums._sum.amountPaid ?? 0),
  };
}

export type InvoiceDetail = InvoiceListItem & {
  subtotal: number;
  discountTotal: number;
  items: { id: string; kind: InvoiceItemKind; description: string; amount: number; category: string | null }[];
  term: string | null;
  className: string | null;
  createdBy: string;
  createdAt: string;
  voided: { at: string; reason: string; by: string | null } | null;
  school: { name: string; address: string | null; phone: string | null; email: string | null };
  canManage: boolean;
};

export async function getInvoice(db: PrismaClient, ctx: TenantContext, invoiceId: unknown): Promise<InvoiceDetail> {
  requireView(ctx);
  return readInvoiceDetail(db, ctx, { id: parseIdOrNotFound(invoiceId) });
}

/**
 * Loads one invoice of this school matching `where`, or throws NotFoundError.
 * NO permission check: the caller must check permission and add any row scope
 * (e.g. the parent portal adds "a child linked to this parent").
 */
export async function readInvoiceDetail(db: PrismaClient, ctx: TenantContext, where: Prisma.StudentInvoiceWhereInput): Promise<InvoiceDetail> {
  const sdb = scopedDb(db, ctx.schoolId);
  const i = await sdb.studentInvoice.findFirst({
    where: { ...where, schoolId: ctx.schoolId },
    include: {
      student: {
        select: {
          ...studentSelect,
          enrollments: { where: { status: "ACTIVE" }, orderBy: { startDate: "desc" }, take: 1, select: { class: { select: { name: true } } } },
        },
      },
      items: { orderBy: { sortOrder: "asc" }, include: { feeCategory: { select: { name: true } } } },
      academicTerm: { select: { name: true } },
      createdBy: { select: { name: true } },
      voidedBy: { select: { name: true } },
      school: { select: { name: true, address: true, phone: true, email: true, timeZone: true } },
    },
  });
  if (!i) throw new NotFoundError();
  const today = todayIn(i.school.timeZone);
  return {
    ...toListItem(i, today),
    subtotal: i.subtotal,
    discountTotal: i.discountTotal,
    items: i.items.map((it) => ({ id: it.id, kind: it.kind, description: it.description, amount: it.amount, category: it.feeCategory?.name ?? null })),
    term: i.academicTerm?.name ?? null,
    className: i.student.enrollments[0]?.class.name ?? null,
    createdBy: i.createdBy.name,
    createdAt: i.createdAt.toISOString(),
    voided: i.voidedAt ? { at: i.voidedAt.toISOString(), reason: i.voidReason ?? "", by: i.voidedBy?.name ?? null } : null,
    school: { name: i.school.name, address: i.school.address, phone: i.school.phone, email: i.school.email },
    canManage: can(ctx, MANAGE),
  };
}

export type StudentAccount = { invoices: InvoiceListItem[]; billed: number; paid: number; balance: number; currency: string };

/** A student's invoices and balance (for the student page). */
export async function getStudentAccount(db: PrismaClient, ctx: TenantContext, studentId: unknown): Promise<StudentAccount> {
  requireView(ctx);
  const id = parseIdOrNotFound(studentId);
  const sdb = scopedDb(db, ctx.schoolId);
  const student = await sdb.student.findUnique({ where: { id, schoolId: ctx.schoolId }, select: { id: true } });
  if (!student) throw new NotFoundError();
  const school = await sdb.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timeZone: true, currency: true } });
  const today = todayIn(school.timeZone);
  const rows = await sdb.studentInvoice.findMany({
    where: { schoolId: ctx.schoolId, studentId: id },
    orderBy: [{ issueDate: "desc" }, { invoiceNumber: "desc" }],
    include: { student: { select: studentSelect } },
  });
  const invoices = rows.map((r) => toListItem(r, today));
  const live = rows.filter((r) => r.status !== "VOID");
  const billed = live.reduce((s, r) => s + r.total, 0);
  const paid = live.reduce((s, r) => s + r.amountPaid, 0);
  return { invoices, billed, paid, balance: billed - paid, currency: school.currency };
}

export type InvoiceStudentOption = { id: string; name: string; admissionNumber: string; className: string | null };

/** Find a current student to invoice, by name or admission number. */
export async function searchInvoiceStudents(db: PrismaClient, ctx: TenantContext, q: unknown): Promise<InvoiceStudentOption[]> {
  requirePermission(ctx, MANAGE);
  const term = typeof q === "string" ? q.trim().slice(0, 60) : "";
  if (term.length < 2) return [];
  const words = term.split(/\s+/).filter(Boolean).slice(0, 4);
  const rows = await scopedDb(db, ctx.schoolId).student.findMany({
    where: {
      schoolId: ctx.schoolId,
      admissionStatus: "ADMITTED",
      AND: words.map((w) => ({
        OR: [
          { firstName: { contains: w, mode: "insensitive" as const } },
          { lastName: { contains: w, mode: "insensitive" as const } },
          { admissionNumber: { contains: w, mode: "insensitive" as const } },
        ],
      })),
    },
    take: 10,
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: {
      ...studentSelect,
      enrollments: { where: { status: "ACTIVE" }, orderBy: { startDate: "desc" }, take: 1, select: { class: { select: { name: true } } } },
    },
  });
  return rows.map((s) => ({ id: s.id, name: fullName(s), admissionNumber: s.admissionNumber, className: s.enrollments[0]?.class.name ?? null }));
}
