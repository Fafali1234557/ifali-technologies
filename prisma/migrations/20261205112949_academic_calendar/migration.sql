-- CreateTable
CREATE TABLE "academic_years" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "academic_years_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academic_terms" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "academicYearId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "academic_terms_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "academic_years_schoolId_startDate_idx" ON "academic_years"("schoolId", "startDate");

-- CreateIndex
CREATE UNIQUE INDEX "academic_years_schoolId_name_key" ON "academic_years"("schoolId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "academic_years_schoolId_id_key" ON "academic_years"("schoolId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "academic_terms_schoolId_academicYearId_sequence_key" ON "academic_terms"("schoolId", "academicYearId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "academic_terms_schoolId_academicYearId_name_key" ON "academic_terms"("schoolId", "academicYearId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "academic_terms_schoolId_id_key" ON "academic_terms"("schoolId", "id");

-- AddForeignKey
ALTER TABLE "academic_years" ADD CONSTRAINT "academic_years_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_terms" ADD CONSTRAINT "academic_terms_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_terms" ADD CONSTRAINT "academic_terms_schoolId_academicYearId_fkey" FOREIGN KEY ("schoolId", "academicYearId") REFERENCES "academic_years"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─────────────────────────────────────────────────────────────
-- Hand-written rules (Prisma cannot express these in schema.prisma)
-- ─────────────────────────────────────────────────────────────

-- Dates must make sense.
ALTER TABLE "academic_years" ADD CONSTRAINT "academic_years_dates_order"
  CHECK ("endDate" > "startDate");
ALTER TABLE "academic_terms" ADD CONSTRAINT "academic_terms_dates_order"
  CHECK ("endDate" > "startDate");
ALTER TABLE "academic_terms" ADD CONSTRAINT "academic_terms_sequence_positive"
  CHECK ("sequence" >= 1);

-- At most ONE current year per school, and ONE current term per school.
CREATE UNIQUE INDEX "academic_years_one_current_per_school"
  ON "academic_years" ("schoolId") WHERE "isCurrent";
CREATE UNIQUE INDEX "academic_terms_one_current_per_school"
  ON "academic_terms" ("schoolId") WHERE "isCurrent";

-- No overlapping dates: years of one school, and terms of one year, may not overlap.
-- btree_gist is a standard, trusted PostgreSQL extension that allows these rules.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "academic_years" ADD CONSTRAINT "academic_years_no_overlap"
  EXCLUDE USING gist ("schoolId" WITH =, daterange("startDate", "endDate", '[]') WITH &&);

ALTER TABLE "academic_terms" ADD CONSTRAINT "academic_terms_no_overlap"
  EXCLUDE USING gist ("academicYearId" WITH =, daterange("startDate", "endDate", '[]') WITH &&);

-- A term must fall inside its academic year, and a year cannot be shortened
-- so that one of its terms falls outside it.
CREATE FUNCTION academic_term_within_year() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE y RECORD;
BEGIN
  SELECT "startDate", "endDate" INTO y FROM "academic_years"
   WHERE "id" = NEW."academicYearId" AND "schoolId" = NEW."schoolId";
  IF NEW."startDate" < y."startDate" OR NEW."endDate" > y."endDate" THEN
    RAISE EXCEPTION 'academic term must fall within its academic year'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER academic_terms_within_year
  BEFORE INSERT OR UPDATE ON "academic_terms"
  FOR EACH ROW EXECUTE FUNCTION academic_term_within_year();

CREATE FUNCTION academic_year_contains_terms() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "academic_terms"
     WHERE "academicYearId" = NEW."id"
       AND ("startDate" < NEW."startDate" OR "endDate" > NEW."endDate")
  ) THEN
    RAISE EXCEPTION 'academic year dates must contain all of its terms'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER academic_years_contain_terms
  BEFORE UPDATE OF "startDate", "endDate" ON "academic_years"
  FOR EACH ROW EXECUTE FUNCTION academic_year_contains_terms();

-- A current term must belong to the current year.
CREATE FUNCTION academic_current_term_in_current_year() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."isCurrent" AND NOT EXISTS (
    SELECT 1 FROM "academic_years"
     WHERE "id" = NEW."academicYearId" AND "isCurrent"
  ) THEN
    RAISE EXCEPTION 'the current term must belong to the current academic year'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER academic_terms_current_in_current_year
  BEFORE INSERT OR UPDATE OF "isCurrent", "academicYearId" ON "academic_terms"
  FOR EACH ROW EXECUTE FUNCTION academic_current_term_in_current_year();
