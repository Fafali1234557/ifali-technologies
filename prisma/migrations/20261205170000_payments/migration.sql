-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CHEQUE', 'OTHER');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('RECORDED', 'REVERSED');

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "receiptNumber" TEXT NOT NULL,
    "studentId" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'GHS',
    "method" "PaymentMethod" NOT NULL,
    "transactionRef" TEXT,
    "payerName" TEXT,
    "note" TEXT,
    "paidOn" DATE NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'RECORDED',
    "recordedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_allocations" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_reversals" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "reversedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_reversals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payments_schoolId_studentId_idx" ON "payments"("schoolId", "studentId");

-- CreateIndex
CREATE INDEX "payments_schoolId_paidOn_idx" ON "payments"("schoolId", "paidOn");

-- CreateIndex
CREATE UNIQUE INDEX "payments_schoolId_receiptNumber_key" ON "payments"("schoolId", "receiptNumber");

-- CreateIndex
CREATE UNIQUE INDEX "payments_schoolId_idempotencyKey_key" ON "payments"("schoolId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "payments_schoolId_id_key" ON "payments"("schoolId", "id");

-- CreateIndex
CREATE INDEX "payment_allocations_schoolId_invoiceId_idx" ON "payment_allocations"("schoolId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_allocations_schoolId_paymentId_invoiceId_key" ON "payment_allocations"("schoolId", "paymentId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_reversals_schoolId_paymentId_key" ON "payment_reversals"("schoolId", "paymentId");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_schoolId_studentId_fkey" FOREIGN KEY ("schoolId", "studentId") REFERENCES "students"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_schoolId_paymentId_fkey" FOREIGN KEY ("schoolId", "paymentId") REFERENCES "payments"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_schoolId_invoiceId_fkey" FOREIGN KEY ("schoolId", "invoiceId") REFERENCES "student_invoices"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_reversals" ADD CONSTRAINT "payment_reversals_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_reversals" ADD CONSTRAINT "payment_reversals_schoolId_paymentId_fkey" FOREIGN KEY ("schoolId", "paymentId") REFERENCES "payments"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_reversals" ADD CONSTRAINT "payment_reversals_reversedById_fkey" FOREIGN KEY ("reversedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────────────────────────────────────────────────────
-- Hand-written rules (Prisma cannot express these in schema.prisma)
-- Money is whole pesewas. One payment is at most GHS 1,000,000 (100,000,000 pesewas).
-- Payments are never edited or deleted: a mistake is REVERSED, with a reason.
-- ─────────────────────────────────────────────────────────────

ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_range" CHECK ("amount" BETWEEN 1 AND 100000000);
ALTER TABLE "payments" ADD CONSTRAINT "payments_currency_code" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "payments" ADD CONSTRAINT "payments_receipt_not_blank" CHECK (length(btrim("receiptNumber")) > 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_ref_format"
  CHECK ("transactionRef" IS NULL OR "transactionRef" ~ '^[A-Z0-9][A-Z0-9/._-]{2,39}$');
ALTER TABLE "payments" ADD CONSTRAINT "payments_text_lengths" CHECK (
  ("payerName" IS NULL OR length(btrim("payerName")) BETWEEN 1 AND 100)
  AND ("note" IS NULL OR length(btrim("note")) BETWEEN 1 AND 300)
  AND length("idempotencyKey") BETWEEN 8 AND 100
);
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_amount_range" CHECK ("amount" BETWEEN 1 AND 100000000);
ALTER TABLE "payment_reversals" ADD CONSTRAINT "payment_reversals_reason_not_blank" CHECK (length(btrim("reason")) >= 5);

-- The same mobile money / bank / cheque reference can't be recorded twice for the same method
-- (unless the first payment was reversed, e.g. because it was put on the wrong student).
CREATE UNIQUE INDEX "payments_ref_recorded_once"
  ON "payments" ("schoolId", "method", "transactionRef")
  WHERE "status" = 'RECORDED' AND "transactionRef" IS NOT NULL;

-- A payment is created as RECORDED, never deleted, and its details never change.
-- The only allowed change is RECORDED -> REVERSED, which is final.
CREATE FUNCTION payments_protect() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'RECORDED' THEN
      RAISE EXCEPTION 'a new payment must be RECORDED' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payments cannot be deleted; reverse the payment instead' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" = 'REVERSED' THEN
    RAISE EXCEPTION 'a reversed payment cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."schoolId" <> OLD."schoolId" OR NEW."receiptNumber" <> OLD."receiptNumber"
     OR NEW."studentId" <> OLD."studentId" OR NEW."amount" <> OLD."amount" OR NEW."currency" <> OLD."currency"
     OR NEW."method" <> OLD."method" OR NEW."transactionRef" IS DISTINCT FROM OLD."transactionRef"
     OR NEW."payerName" IS DISTINCT FROM OLD."payerName" OR NEW."note" IS DISTINCT FROM OLD."note"
     OR NEW."paidOn" <> OLD."paidOn" OR NEW."idempotencyKey" <> OLD."idempotencyKey"
     OR NEW."recordedById" <> OLD."recordedById" OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'a recorded payment cannot be edited; reverse it and record a new one' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payments_protect
  BEFORE INSERT OR UPDATE OR DELETE ON "payments"
  FOR EACH ROW EXECUTE FUNCTION payments_protect();

-- Allocations are written once, in the transaction that records the payment, to a
-- non-void invoice of the SAME student in the same currency. Never changed or removed.
CREATE FUNCTION payment_allocations_write_once() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  pay RECORD;
  inv RECORD;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'payment allocations cannot be changed or deleted; reverse the payment instead'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT "studentId", "currency", (xmin = pg_current_xact_id()::xid) AS is_new INTO pay
    FROM "payments" WHERE "id" = NEW."paymentId" AND "schoolId" = NEW."schoolId";
  IF NOT FOUND OR NOT pay.is_new THEN
    RAISE EXCEPTION 'allocations can only be added when the payment is recorded' USING ERRCODE = 'check_violation';
  END IF;
  SELECT "studentId", "currency", "status" INTO inv
    FROM "student_invoices" WHERE "id" = NEW."invoiceId" AND "schoolId" = NEW."schoolId";
  IF NOT FOUND OR inv."studentId" <> pay."studentId" OR inv."currency" <> pay."currency" OR inv."status" = 'VOID' THEN
    RAISE EXCEPTION 'a payment can only go to an open invoice of the same student' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payment_allocations_write_once
  BEFORE INSERT OR UPDATE OR DELETE ON "payment_allocations"
  FOR EACH ROW EXECUTE FUNCTION payment_allocations_write_once();

-- Reversal records are permanent.
CREATE FUNCTION payment_reversals_protect() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'payment reversals cannot be changed or deleted' USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER payment_reversals_protect
  BEFORE UPDATE OR DELETE ON "payment_reversals"
  FOR EACH ROW EXECUTE FUNCTION payment_reversals_protect();

-- Checked at COMMIT (deferred), after all rows of the operation are written:
-- 1. A payment's allocations add up to exactly its amount.
-- 2. A payment is REVERSED exactly when it has a reversal record.
CREATE FUNCTION payment_consistent() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  pay_id uuid;
  pay RECORD;
  allocated bigint;
  has_reversal boolean;
BEGIN
  IF TG_TABLE_NAME = 'payments' THEN pay_id := NEW."id"; ELSE pay_id := NEW."paymentId"; END IF;
  SELECT "amount", "status" INTO pay FROM "payments" WHERE "id" = pay_id;
  SELECT COALESCE(SUM("amount"), 0) INTO allocated FROM "payment_allocations" WHERE "paymentId" = pay_id;
  IF allocated <> pay."amount" THEN
    RAISE EXCEPTION 'a payment must be allocated in full to invoices' USING ERRCODE = 'check_violation';
  END IF;
  SELECT EXISTS (SELECT 1 FROM "payment_reversals" WHERE "paymentId" = pay_id) INTO has_reversal;
  IF has_reversal <> (pay."status" = 'REVERSED') THEN
    RAISE EXCEPTION 'a reversed payment needs a reversal record, and only then' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER payments_consistent
  AFTER INSERT OR UPDATE ON "payments"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION payment_consistent();

CREATE CONSTRAINT TRIGGER payment_allocations_consistent
  AFTER INSERT ON "payment_allocations"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION payment_consistent();

CREATE CONSTRAINT TRIGGER payment_reversals_consistent
  AFTER INSERT ON "payment_reversals"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION payment_consistent();

-- An invoice's amountPaid always equals what its (not reversed) payments put towards it.
-- Checked at COMMIT whenever an invoice, an allocation or a payment's status changes.
CREATE FUNCTION invoice_paid_matches(inv_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  paid bigint;
  received bigint;
BEGIN
  SELECT "amountPaid" INTO paid FROM "student_invoices" WHERE "id" = inv_id;
  SELECT COALESCE(SUM(a."amount"), 0) INTO received
    FROM "payment_allocations" a JOIN "payments" p ON p."id" = a."paymentId"
   WHERE a."invoiceId" = inv_id AND p."status" = 'RECORDED';
  IF paid <> received THEN
    RAISE EXCEPTION 'invoice amountPaid does not match its payments' USING ERRCODE = 'check_violation';
  END IF;
END;
$$;

CREATE FUNCTION invoice_paid_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  inv_id uuid;
BEGIN
  IF TG_TABLE_NAME = 'student_invoices' THEN
    PERFORM invoice_paid_matches(NEW."id");
  ELSIF TG_TABLE_NAME = 'payment_allocations' THEN
    PERFORM invoice_paid_matches(NEW."invoiceId");
  ELSE
    FOR inv_id IN SELECT "invoiceId" FROM "payment_allocations" WHERE "paymentId" = NEW."id" LOOP
      PERFORM invoice_paid_matches(inv_id);
    END LOOP;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER student_invoices_paid_check
  AFTER INSERT OR UPDATE ON "student_invoices"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION invoice_paid_check();

CREATE CONSTRAINT TRIGGER payment_allocations_paid_check
  AFTER INSERT ON "payment_allocations"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION invoice_paid_check();

CREATE CONSTRAINT TRIGGER payments_paid_check
  AFTER UPDATE ON "payments"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION invoice_paid_check();
