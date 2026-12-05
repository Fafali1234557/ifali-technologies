-- CreateEnum
CREATE TYPE "FeeStructureStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID');

-- CreateEnum
CREATE TYPE "InvoiceItemKind" AS ENUM ('CHARGE', 'DISCOUNT');

-- CreateTable
CREATE TABLE "fee_categories" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fee_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_structures" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "academicYearId" UUID NOT NULL,
    "academicTermId" UUID,
    "classId" UUID,
    "name" TEXT NOT NULL,
    "status" "FeeStructureStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fee_structures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_structure_items" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "feeStructureId" UUID NOT NULL,
    "feeCategoryId" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fee_structure_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_invoices" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "studentId" UUID NOT NULL,
    "feeStructureId" UUID,
    "academicTermId" UUID,
    "title" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'GHS',
    "issueDate" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "subtotal" INTEGER NOT NULL,
    "discountTotal" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL,
    "amountPaid" INTEGER NOT NULL DEFAULT 0,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'ISSUED',
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "voidedById" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_items" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "feeCategoryId" UUID,
    "description" TEXT NOT NULL,
    "kind" "InvoiceItemKind" NOT NULL,
    "amount" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fee_categories_schoolId_name_key" ON "fee_categories"("schoolId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "fee_categories_schoolId_id_key" ON "fee_categories"("schoolId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_structures_schoolId_academicYearId_name_key" ON "fee_structures"("schoolId", "academicYearId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "fee_structures_schoolId_id_key" ON "fee_structures"("schoolId", "id");

-- CreateIndex
CREATE INDEX "fee_structure_items_schoolId_feeStructureId_idx" ON "fee_structure_items"("schoolId", "feeStructureId");

-- CreateIndex
CREATE UNIQUE INDEX "fee_structure_items_schoolId_id_key" ON "fee_structure_items"("schoolId", "id");

-- CreateIndex
CREATE INDEX "student_invoices_schoolId_studentId_idx" ON "student_invoices"("schoolId", "studentId");

-- CreateIndex
CREATE INDEX "student_invoices_schoolId_status_issueDate_idx" ON "student_invoices"("schoolId", "status", "issueDate");

-- CreateIndex
CREATE UNIQUE INDEX "student_invoices_schoolId_invoiceNumber_key" ON "student_invoices"("schoolId", "invoiceNumber");

-- CreateIndex
CREATE UNIQUE INDEX "student_invoices_schoolId_id_key" ON "student_invoices"("schoolId", "id");

-- CreateIndex
CREATE INDEX "invoice_items_schoolId_invoiceId_idx" ON "invoice_items"("schoolId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_items_schoolId_id_key" ON "invoice_items"("schoolId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "academic_terms_schoolId_academicYearId_id_key" ON "academic_terms"("schoolId", "academicYearId", "id");

-- AddForeignKey
ALTER TABLE "fee_categories" ADD CONSTRAINT "fee_categories_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_structures" ADD CONSTRAINT "fee_structures_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_structures" ADD CONSTRAINT "fee_structures_schoolId_academicYearId_fkey" FOREIGN KEY ("schoolId", "academicYearId") REFERENCES "academic_years"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_structures" ADD CONSTRAINT "fee_structures_schoolId_academicYearId_academicTermId_fkey" FOREIGN KEY ("schoolId", "academicYearId", "academicTermId") REFERENCES "academic_terms"("schoolId", "academicYearId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_structures" ADD CONSTRAINT "fee_structures_schoolId_academicYearId_classId_fkey" FOREIGN KEY ("schoolId", "academicYearId", "classId") REFERENCES "school_classes"("schoolId", "academicYearId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_structure_items" ADD CONSTRAINT "fee_structure_items_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_structure_items" ADD CONSTRAINT "fee_structure_items_schoolId_feeStructureId_fkey" FOREIGN KEY ("schoolId", "feeStructureId") REFERENCES "fee_structures"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_structure_items" ADD CONSTRAINT "fee_structure_items_schoolId_feeCategoryId_fkey" FOREIGN KEY ("schoolId", "feeCategoryId") REFERENCES "fee_categories"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_invoices" ADD CONSTRAINT "student_invoices_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_invoices" ADD CONSTRAINT "student_invoices_schoolId_studentId_fkey" FOREIGN KEY ("schoolId", "studentId") REFERENCES "students"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_invoices" ADD CONSTRAINT "student_invoices_schoolId_feeStructureId_fkey" FOREIGN KEY ("schoolId", "feeStructureId") REFERENCES "fee_structures"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_invoices" ADD CONSTRAINT "student_invoices_schoolId_academicTermId_fkey" FOREIGN KEY ("schoolId", "academicTermId") REFERENCES "academic_terms"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_invoices" ADD CONSTRAINT "student_invoices_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_invoices" ADD CONSTRAINT "student_invoices_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_schoolId_invoiceId_fkey" FOREIGN KEY ("schoolId", "invoiceId") REFERENCES "student_invoices"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_schoolId_feeCategoryId_fkey" FOREIGN KEY ("schoolId", "feeCategoryId") REFERENCES "fee_categories"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────────────────────────────────────────────────────
-- Hand-written rules (Prisma cannot express these in schema.prisma)
-- All money is whole pesewas. One line is at most GHS 100,000 (10,000,000 pesewas).
-- ─────────────────────────────────────────────────────────────

ALTER TABLE "fee_categories" ADD CONSTRAINT "fee_categories_name_not_blank" CHECK (length(btrim("name")) > 0);
ALTER TABLE "fee_structures" ADD CONSTRAINT "fee_structures_name_not_blank" CHECK (length(btrim("name")) > 0);
ALTER TABLE "fee_structure_items" ADD CONSTRAINT "fee_structure_items_amount_range" CHECK ("amount" BETWEEN 1 AND 10000000);
ALTER TABLE "fee_structure_items" ADD CONSTRAINT "fee_structure_items_description_not_blank" CHECK (length(btrim("description")) > 0);

ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_amount_range" CHECK ("amount" BETWEEN 1 AND 10000000);
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_description_not_blank" CHECK (length(btrim("description")) > 0);

-- Invoice arithmetic and status must always be consistent.
ALTER TABLE "student_invoices" ADD CONSTRAINT "invoices_money_consistent" CHECK (
  "subtotal" >= 0 AND "discountTotal" >= 0 AND "discountTotal" <= "subtotal"
  AND "total" = "subtotal" - "discountTotal"
  AND "amountPaid" >= 0 AND "amountPaid" <= "total"
);
ALTER TABLE "student_invoices" ADD CONSTRAINT "invoices_due_after_issue" CHECK ("dueDate" >= "issueDate");
ALTER TABLE "student_invoices" ADD CONSTRAINT "invoices_currency_code" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "student_invoices" ADD CONSTRAINT "invoices_text_not_blank"
  CHECK (length(btrim("invoiceNumber")) > 0 AND length(btrim("title")) > 0);
ALTER TABLE "student_invoices" ADD CONSTRAINT "invoices_status_consistent" CHECK (
  CASE "status"
    WHEN 'ISSUED'         THEN "amountPaid" = 0 AND "voidedAt" IS NULL
    WHEN 'PARTIALLY_PAID' THEN "amountPaid" > 0 AND "amountPaid" < "total" AND "voidedAt" IS NULL
    WHEN 'PAID'           THEN "amountPaid" = "total" AND "voidedAt" IS NULL
    WHEN 'VOID'           THEN "amountPaid" = 0 AND "voidedAt" IS NOT NULL AND length(btrim(coalesce("voidReason", ''))) > 0
  END
);

-- A student gets at most one (non-void) invoice per fee structure, so "invoice the whole class"
-- can safely be run twice.
CREATE UNIQUE INDEX "invoices_one_per_student_structure"
  ON "student_invoices" ("studentId", "feeStructureId")
  WHERE "status" <> 'VOID' AND "feeStructureId" IS NOT NULL;

-- Totals must equal the sum of the lines. Checked at COMMIT (deferred), after all lines are in.
CREATE FUNCTION invoice_totals_match() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  inv_id uuid;
  charges bigint;
  discounts bigint;
  inv RECORD;
BEGIN
  IF TG_TABLE_NAME = 'invoice_items' THEN inv_id := NEW."invoiceId"; ELSE inv_id := NEW."id"; END IF;
  SELECT "subtotal", "discountTotal" INTO inv FROM "student_invoices" WHERE "id" = inv_id;
  SELECT COALESCE(SUM("amount") FILTER (WHERE "kind" = 'CHARGE'), 0),
         COALESCE(SUM("amount") FILTER (WHERE "kind" = 'DISCOUNT'), 0)
    INTO charges, discounts
    FROM "invoice_items" WHERE "invoiceId" = inv_id;
  IF charges <> inv."subtotal" OR discounts <> inv."discountTotal" THEN
    RAISE EXCEPTION 'invoice totals do not match its lines'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER student_invoices_totals_match
  AFTER INSERT OR UPDATE ON "student_invoices"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION invoice_totals_match();

CREATE CONSTRAINT TRIGGER invoice_items_totals_match
  AFTER INSERT ON "invoice_items"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION invoice_totals_match();

-- Invoice lines are written once, in the same transaction that creates the invoice,
-- and never changed or removed afterwards.
CREATE FUNCTION invoice_items_write_once() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM "student_invoices"
       WHERE "id" = NEW."invoiceId" AND "schoolId" = NEW."schoolId" AND xmin = pg_current_xact_id()::xid
    ) THEN
      RAISE EXCEPTION 'invoice lines can only be added when the invoice is created'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'invoice lines cannot be changed or deleted; void the invoice instead'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER invoice_items_write_once
  BEFORE INSERT OR UPDATE OR DELETE ON "invoice_items"
  FOR EACH ROW EXECUTE FUNCTION invoice_items_write_once();

-- An issued invoice is never deleted, and its amounts and details never change.
-- Only payment progress (amountPaid, status) and voiding may change; a VOID invoice is final.
CREATE FUNCTION invoices_protect() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'invoices cannot be deleted; void the invoice instead'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" = 'VOID' THEN
    RAISE EXCEPTION 'a void invoice cannot be changed'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."schoolId" <> OLD."schoolId" OR NEW."invoiceNumber" <> OLD."invoiceNumber"
     OR NEW."studentId" <> OLD."studentId"
     OR NEW."feeStructureId" IS DISTINCT FROM OLD."feeStructureId"
     OR NEW."academicTermId" IS DISTINCT FROM OLD."academicTermId"
     OR NEW."title" <> OLD."title" OR NEW."currency" <> OLD."currency"
     OR NEW."issueDate" <> OLD."issueDate" OR NEW."dueDate" <> OLD."dueDate"
     OR NEW."subtotal" <> OLD."subtotal" OR NEW."discountTotal" <> OLD."discountTotal" OR NEW."total" <> OLD."total"
     OR NEW."createdById" <> OLD."createdById" OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'an issued invoice cannot be edited; void it and issue a new one'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER student_invoices_protect
  BEFORE UPDATE OR DELETE ON "student_invoices"
  FOR EACH ROW EXECUTE FUNCTION invoices_protect();
