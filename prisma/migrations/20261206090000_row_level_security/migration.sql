-- Phase 10a: PostgreSQL Row-Level Security (layer 4 of tenant isolation, docs/adr/0001-multi-tenancy.md).
--
-- School data is read and written through a locked-down role, "ifali_app". The app switches to it
-- inside each scoped transaction (SET LOCAL ROLE) and sets "app.school_id" for that transaction.
-- Then PostgreSQL itself only shows and accepts rows of that one school, even if a query forgets
-- the filter. With no school set, ifali_app sees nothing (fail closed).
--
-- The table owner (the role that runs migrations) is not affected; sign-in, choosing a school and
-- other system work keep using it.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ifali_app') THEN
    CREATE ROLE ifali_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

-- The connecting role must be allowed to SET ROLE ifali_app.
GRANT ifali_app TO CURRENT_USER;

GRANT USAGE ON SCHEMA public TO ifali_app;

-- The school row itself: read-only, only the current school.
GRANT SELECT ON "schools" TO ifali_app;
ALTER TABLE "schools" ENABLE ROW LEVEL SECURITY;
CREATE POLICY school_self ON "schools" TO ifali_app
  USING ("id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

-- People's names and emails are shown next to school records (read-only). Passwords live in
-- "accounts", and sessions in "sessions": ifali_app has no access to either.
GRANT SELECT ON "users" TO ifali_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON "academic_terms" TO ifali_app;
ALTER TABLE "academic_terms" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "academic_terms" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "academic_years" TO ifali_app;
ALTER TABLE "academic_years" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "academic_years" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "audit_logs" TO ifali_app;
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "audit_logs" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "class_teachers" TO ifali_app;
ALTER TABLE "class_teachers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "class_teachers" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "fee_categories" TO ifali_app;
ALTER TABLE "fee_categories" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "fee_categories" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "fee_structure_items" TO ifali_app;
ALTER TABLE "fee_structure_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "fee_structure_items" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "fee_structures" TO ifali_app;
ALTER TABLE "fee_structures" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "fee_structures" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "guardians" TO ifali_app;
ALTER TABLE "guardians" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "guardians" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "invitations" TO ifali_app;
ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "invitations" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "invoice_items" TO ifali_app;
ALTER TABLE "invoice_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "invoice_items" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "payment_allocations" TO ifali_app;
ALTER TABLE "payment_allocations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "payment_allocations" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "payment_reversals" TO ifali_app;
ALTER TABLE "payment_reversals" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "payment_reversals" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "payments" TO ifali_app;
ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "payments" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "school_classes" TO ifali_app;
ALTER TABLE "school_classes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "school_classes" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "school_memberships" TO ifali_app;
ALTER TABLE "school_memberships" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "school_memberships" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "school_sequences" TO ifali_app;
ALTER TABLE "school_sequences" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "school_sequences" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "student_class_enrollments" TO ifali_app;
ALTER TABLE "student_class_enrollments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "student_class_enrollments" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "student_guardians" TO ifali_app;
ALTER TABLE "student_guardians" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "student_guardians" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "student_invoices" TO ifali_app;
ALTER TABLE "student_invoices" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "student_invoices" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "students" TO ifali_app;
ALTER TABLE "students" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "students" TO ifali_app
  USING ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("schoolId" = NULLIF(current_setting('app.school_id', true), '')::uuid);
