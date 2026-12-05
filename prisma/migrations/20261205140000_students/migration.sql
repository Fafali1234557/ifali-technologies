-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE');

-- CreateEnum
CREATE TYPE "AdmissionStatus" AS ENUM ('PENDING', 'ADMITTED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "EnrollmentStatus" AS ENUM ('ACTIVE', 'TRANSFERRED', 'COMPLETED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "school_sequences" (
    "schoolId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "nextValue" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "school_sequences_pkey" PRIMARY KEY ("schoolId","kind")
);

-- CreateTable
CREATE TABLE "students" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "admissionNumber" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "middleName" TEXT,
    "lastName" TEXT NOT NULL,
    "dateOfBirth" DATE NOT NULL,
    "gender" "Gender",
    "address" TEXT,
    "previousSchool" TEXT,
    "admissionDate" DATE NOT NULL,
    "admissionStatus" "AdmissionStatus" NOT NULL DEFAULT 'PENDING',
    "statusChangedAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guardians" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "address" TEXT,
    "occupation" TEXT,
    "membershipId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guardians_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_guardians" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "guardianId" UUID NOT NULL,
    "relationship" TEXT NOT NULL,
    "isPrimaryContact" BOOLEAN NOT NULL DEFAULT false,
    "isEmergencyContact" BOOLEAN NOT NULL DEFAULT false,
    "canViewPortal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_guardians_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_class_enrollments" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "classId" UUID NOT NULL,
    "academicYearId" UUID NOT NULL,
    "status" "EnrollmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_class_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "students_schoolId_admissionStatus_lastName_firstName_idx" ON "students"("schoolId", "admissionStatus", "lastName", "firstName");

-- CreateIndex
CREATE UNIQUE INDEX "students_schoolId_admissionNumber_key" ON "students"("schoolId", "admissionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "students_schoolId_id_key" ON "students"("schoolId", "id");

-- CreateIndex
CREATE INDEX "guardians_schoolId_phone_idx" ON "guardians"("schoolId", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "guardians_schoolId_id_key" ON "guardians"("schoolId", "id");

-- CreateIndex
CREATE INDEX "student_guardians_schoolId_guardianId_idx" ON "student_guardians"("schoolId", "guardianId");

-- CreateIndex
CREATE UNIQUE INDEX "student_guardians_schoolId_studentId_guardianId_key" ON "student_guardians"("schoolId", "studentId", "guardianId");

-- CreateIndex
CREATE UNIQUE INDEX "student_guardians_schoolId_id_key" ON "student_guardians"("schoolId", "id");

-- CreateIndex
CREATE INDEX "student_class_enrollments_schoolId_classId_status_idx" ON "student_class_enrollments"("schoolId", "classId", "status");

-- CreateIndex
CREATE INDEX "student_class_enrollments_schoolId_studentId_idx" ON "student_class_enrollments"("schoolId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "student_class_enrollments_schoolId_id_key" ON "student_class_enrollments"("schoolId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "school_classes_schoolId_academicYearId_id_key" ON "school_classes"("schoolId", "academicYearId", "id");

-- AddForeignKey
ALTER TABLE "school_sequences" ADD CONSTRAINT "school_sequences_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardians" ADD CONSTRAINT "guardians_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardians" ADD CONSTRAINT "guardians_schoolId_membershipId_fkey" FOREIGN KEY ("schoolId", "membershipId") REFERENCES "school_memberships"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_guardians" ADD CONSTRAINT "student_guardians_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_guardians" ADD CONSTRAINT "student_guardians_schoolId_studentId_fkey" FOREIGN KEY ("schoolId", "studentId") REFERENCES "students"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_guardians" ADD CONSTRAINT "student_guardians_schoolId_guardianId_fkey" FOREIGN KEY ("schoolId", "guardianId") REFERENCES "guardians"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_class_enrollments" ADD CONSTRAINT "student_class_enrollments_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_class_enrollments" ADD CONSTRAINT "student_class_enrollments_schoolId_studentId_fkey" FOREIGN KEY ("schoolId", "studentId") REFERENCES "students"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_class_enrollments" ADD CONSTRAINT "student_class_enrollments_schoolId_academicYearId_classId_fkey" FOREIGN KEY ("schoolId", "academicYearId", "classId") REFERENCES "school_classes"("schoolId", "academicYearId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_class_enrollments" ADD CONSTRAINT "student_class_enrollments_schoolId_academicYearId_fkey" FOREIGN KEY ("schoolId", "academicYearId") REFERENCES "academic_years"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────────────────────────────────────────────────────
-- Hand-written rules (Prisma cannot express these in schema.prisma)
-- ─────────────────────────────────────────────────────────────

ALTER TABLE "school_sequences" ADD CONSTRAINT "school_sequences_next_positive" CHECK ("nextValue" >= 1);

-- Students: real names, sensible dates.
ALTER TABLE "students" ADD CONSTRAINT "students_names_not_blank"
  CHECK (length(btrim("firstName")) > 0 AND length(btrim("lastName")) > 0 AND length(btrim("admissionNumber")) > 0);
ALTER TABLE "students" ADD CONSTRAINT "students_birth_before_admission"
  CHECK ("dateOfBirth" >= DATE '1900-01-01' AND "dateOfBirth" < "admissionDate");

-- Guardians need a name and a phone number to be reachable.
ALTER TABLE "guardians" ADD CONSTRAINT "guardians_name_phone_not_blank"
  CHECK (length(btrim("fullName")) > 0 AND length(btrim("phone")) > 0);
ALTER TABLE "student_guardians" ADD CONSTRAINT "student_guardians_relationship_not_blank"
  CHECK (length(btrim("relationship")) > 0);

-- At most ONE primary contact per student.
CREATE UNIQUE INDEX "student_guardians_one_primary_per_student"
  ON "student_guardians" ("studentId") WHERE "isPrimaryContact";

-- Enrollments: dates make sense; an ACTIVE enrollment is open, a closed one has an end date.
ALTER TABLE "student_class_enrollments" ADD CONSTRAINT "enrollments_dates_order"
  CHECK ("endDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "student_class_enrollments" ADD CONSTRAINT "enrollments_active_is_open"
  CHECK (("status" = 'ACTIVE') = ("endDate" IS NULL));

-- At most ONE current (ACTIVE) class per student per academic year.
CREATE UNIQUE INDEX "enrollments_one_active_per_student_year"
  ON "student_class_enrollments" ("studentId", "academicYearId") WHERE "status" = 'ACTIVE';

-- Only an ADMITTED student can be in a class...
CREATE FUNCTION enrollment_requires_admitted_student() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" = 'ACTIVE' AND NOT EXISTS (
    SELECT 1 FROM "students"
     WHERE "id" = NEW."studentId" AND "schoolId" = NEW."schoolId" AND "admissionStatus" = 'ADMITTED'
  ) THEN
    RAISE EXCEPTION 'only an admitted student can be placed in a class'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER student_class_enrollments_require_admitted
  BEFORE INSERT OR UPDATE ON "student_class_enrollments"
  FOR EACH ROW EXECUTE FUNCTION enrollment_requires_admitted_student();

-- ...and a student cannot stop being ADMITTED while still in a class.
CREATE FUNCTION student_status_requires_closed_enrollments() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."admissionStatus" = 'ADMITTED' AND NEW."admissionStatus" <> 'ADMITTED' AND EXISTS (
    SELECT 1 FROM "student_class_enrollments" WHERE "studentId" = OLD."id" AND "status" = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'remove the student from their class before changing their status'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER students_status_requires_closed_enrollments
  BEFORE UPDATE OF "admissionStatus" ON "students"
  FOR EACH ROW EXECUTE FUNCTION student_status_requires_closed_enrollments();
