-- CreateTable
CREATE TABLE "plans" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "studentLimit" INTEGER NOT NULL,
    "price" INTEGER NOT NULL,
    "periodMonths" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_subscriptions" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "isTrial" BOOLEAN NOT NULL DEFAULT true,
    "currentPeriodEnd" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "school_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "plans_name_key" ON "plans"("name");

-- CreateIndex
CREATE UNIQUE INDEX "school_subscriptions_schoolId_key" ON "school_subscriptions"("schoolId");

-- CreateIndex
CREATE INDEX "school_subscriptions_currentPeriodEnd_idx" ON "school_subscriptions"("currentPeriodEnd");

-- AddForeignKey
ALTER TABLE "school_subscriptions" ADD CONSTRAINT "school_subscriptions_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_subscriptions" ADD CONSTRAINT "school_subscriptions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Sensible values only (the platform forms check the same).
ALTER TABLE "plans" ADD CONSTRAINT "plans_student_limit_positive" CHECK ("studentLimit" BETWEEN 1 AND 100000);
ALTER TABLE "plans" ADD CONSTRAINT "plans_price_range" CHECK ("price" BETWEEN 0 AND 1000000000);
ALTER TABLE "plans" ADD CONSTRAINT "plans_period_months_range" CHECK ("periodMonths" BETWEEN 1 AND 24);
ALTER TABLE "plans" ADD CONSTRAINT "plans_name_not_blank" CHECK (length(btrim("name")) > 0);

-- Row-Level Security (see 20261206090000_row_level_security). Schools may READ their own
-- subscription and the plans (to show their limit and dates), never change them: only IFALI's
-- platform code, which runs as the table owner, can.
GRANT SELECT ON "plans" TO ifali_app;

GRANT SELECT ON "school_subscriptions" TO ifali_app;
ALTER TABLE "school_subscriptions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "school_subscriptions" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);
