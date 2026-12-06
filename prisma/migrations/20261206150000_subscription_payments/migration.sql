-- CreateTable
CREATE TABLE "subscription_payments" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "receiptNumber" TEXT NOT NULL,
    "planId" UUID NOT NULL,
    "planName" TEXT NOT NULL,
    "periods" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'GHS',
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "paidOn" DATE NOT NULL,
    "note" TEXT,
    "previousPeriodEnd" TIMESTAMP(3) NOT NULL,
    "newPeriodEnd" TIMESTAMP(3) NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "recordedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversedAt" TIMESTAMP(3),
    "reversedById" UUID,
    "reversalReason" TEXT,

    CONSTRAINT "subscription_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscription_payments_receiptNumber_key" ON "subscription_payments"("receiptNumber");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_payments_idempotencyKey_key" ON "subscription_payments"("idempotencyKey");

-- CreateIndex
CREATE INDEX "subscription_payments_schoolId_createdAt_idx" ON "subscription_payments"("schoolId", "createdAt");

-- CreateIndex
CREATE INDEX "subscription_payments_paidOn_idx" ON "subscription_payments"("paidOn");

-- CreateIndex
CREATE INDEX "subscription_payments_reference_idx" ON "subscription_payments"("reference");

-- AddForeignKey
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_reversedById_fkey" FOREIGN KEY ("reversedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Sensible values only (the platform form checks the same).
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_periods_range" CHECK ("periods" BETWEEN 1 AND 6);
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_amount_range" CHECK ("amount" BETWEEN 0 AND 1000000000);
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_dates_forward" CHECK ("newPeriodEnd" > "previousPeriodEnd");
-- A reversal records who, when and why, all together.
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_reversal_complete" CHECK (
  ("reversedAt" IS NULL AND "reversedById" IS NULL AND "reversalReason" IS NULL)
  OR ("reversedAt" IS NOT NULL AND "reversedById" IS NOT NULL AND length(btrim("reversalReason")) >= 5)
);

-- Receipt numbers SUB-000001, SUB-000002, ... across all schools (gaps are possible if a save fails).
CREATE SEQUENCE "subscription_payment_number_seq" START 1;

-- Row-Level Security. A school may READ its own payments to IFALI (shown on its settings page),
-- never change them: only IFALI's platform code, which runs as the table owner, can.
GRANT SELECT ON "subscription_payments" TO ifali_app;
ALTER TABLE "subscription_payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "subscription_payments" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);
