-- CreateTable
CREATE TABLE "school_classes" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "academicYearId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "level" TEXT,
    "section" TEXT,
    "capacity" INTEGER,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "school_classes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_teachers" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "classId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "isClassTeacher" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "class_teachers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "school_classes_schoolId_academicYearId_idx" ON "school_classes"("schoolId", "academicYearId");

-- CreateIndex
CREATE UNIQUE INDEX "school_classes_schoolId_academicYearId_name_key" ON "school_classes"("schoolId", "academicYearId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "school_classes_schoolId_id_key" ON "school_classes"("schoolId", "id");

-- CreateIndex
CREATE INDEX "class_teachers_schoolId_membershipId_idx" ON "class_teachers"("schoolId", "membershipId");

-- CreateIndex
CREATE UNIQUE INDEX "class_teachers_schoolId_classId_membershipId_key" ON "class_teachers"("schoolId", "classId", "membershipId");

-- CreateIndex
CREATE UNIQUE INDEX "class_teachers_schoolId_id_key" ON "class_teachers"("schoolId", "id");

-- AddForeignKey
ALTER TABLE "school_classes" ADD CONSTRAINT "school_classes_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_classes" ADD CONSTRAINT "school_classes_schoolId_academicYearId_fkey" FOREIGN KEY ("schoolId", "academicYearId") REFERENCES "academic_years"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_teachers" ADD CONSTRAINT "class_teachers_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_teachers" ADD CONSTRAINT "class_teachers_schoolId_classId_fkey" FOREIGN KEY ("schoolId", "classId") REFERENCES "school_classes"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_teachers" ADD CONSTRAINT "class_teachers_schoolId_membershipId_fkey" FOREIGN KEY ("schoolId", "membershipId") REFERENCES "school_memberships"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─────────────────────────────────────────────────────────────
-- Hand-written rules (Prisma cannot express these in schema.prisma)
-- ─────────────────────────────────────────────────────────────

-- A class has a real name, and a capacity (if set) between 1 and 1000.
ALTER TABLE "school_classes" ADD CONSTRAINT "school_classes_name_not_blank"
  CHECK (length(btrim("name")) > 0);
ALTER TABLE "school_classes" ADD CONSTRAINT "school_classes_capacity_range"
  CHECK ("capacity" IS NULL OR ("capacity" BETWEEN 1 AND 1000));

-- At most ONE class teacher (form master) per class.
CREATE UNIQUE INDEX "class_teachers_one_class_teacher_per_class"
  ON "class_teachers" ("classId") WHERE "isClassTeacher";

-- Only people with the TEACHER role in this school can be assigned to a class.
-- (The composite foreign key already guarantees the membership is in the same school.)
CREATE FUNCTION class_teacher_must_be_teacher() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "school_memberships"
     WHERE "id" = NEW."membershipId" AND "schoolId" = NEW."schoolId" AND "role" = 'TEACHER'
  ) THEN
    RAISE EXCEPTION 'only a teacher can be assigned to a class'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER class_teachers_must_be_teacher
  BEFORE INSERT OR UPDATE ON "class_teachers"
  FOR EACH ROW EXECUTE FUNCTION class_teacher_must_be_teacher();

-- A membership's role cannot be changed while it is assigned to classes
-- (otherwise a non-teacher could end up assigned).
CREATE FUNCTION membership_role_locked_while_assigned() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."role" <> OLD."role" AND EXISTS (
    SELECT 1 FROM "class_teachers" WHERE "membershipId" = OLD."id"
  ) THEN
    RAISE EXCEPTION 'remove this teacher from their classes before changing the role'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER school_memberships_role_locked_while_assigned
  BEFORE UPDATE OF "role" ON "school_memberships"
  FOR EACH ROW EXECUTE FUNCTION membership_role_locked_while_assigned();
