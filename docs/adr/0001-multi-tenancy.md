# 0001: Multi-tenancy

**Status:** Accepted (5 December 2026)

## Context
Many private schools share one IFALI SMS installation. A user of School A must never
see or change School B's data. This is the product's most important security promise.

## Decision
One shared PostgreSQL database. Every school-owned table has a `schoolId` column.
Isolation is enforced in five independent layers:

1. **School comes from the session.** `requireTenantContext()` (src/server/tenant/context.ts)
   resolves the user's membership from the server-side session. Any school or
   membership id sent by the browser is ignored or re-checked against the user's own
   ACTIVE memberships. URLs never contain the school.
2. **Scoped data access.** Database access lives in `src/server`. `scopedDb(db, schoolId)`
   (src/server/tenant/scoped-db.ts) adds `schoolId` to every read, write, count and
   delete on school-owned models, and fails closed on unknown operations. An ESLint
   rule stops pages and components from importing the unscoped client.
3. **Composite foreign keys** (from Phase 3 onwards): child tables reference
   `(schoolId, parentId)`, so the database itself rejects cross-school links.
4. **PostgreSQL Row-Level Security** (Phase 10, migration `20261206090000_row_level_security`).
   Every school-owned table, and `schools` itself, has RLS switched on with a policy for the
   restricted role `ifali_app`: only rows whose `schoolId` equals the transaction setting
   `app.school_id`. `scopedDb` runs every query as `ifali_app` with that setting (`SET LOCAL`, so it
   ends with the transaction): a single query becomes a small transaction, and
   `scopedDb(...).$transaction(...)` sets it once for the whole transaction, raw SQL included.
   With no school set, `ifali_app` sees nothing. It has no access to passwords (`accounts`),
   `sessions` or sign-in tokens. Tests: tests/integration/row-level-security.test.ts.
5. **Tests** (tests/integration/tenant-isolation.test.ts) that try to read, update,
   delete and create across schools, and must fail.

Records looked up by id return "not found" whether they are missing or belong to
another school, so an attacker cannot learn that another school's record exists.

## Consequences
- Every new school-owned model must be added to `TENANT_MODELS`. A unit test fails if
  a model with `schoolId` is missing from that list.
- The scoped client does not rewrite raw SQL or nested writes made *through* a
  non-school model; Row-Level Security covers those. Raw SQL through the scoped client is only
  allowed inside `$transaction`, where the role is set.
- Work that is not inside one school (sign-in, choosing a school, accepting an invitation,
  updating the school's own settings) uses the unscoped owner connection and is not covered by
  RLS. Keep that code small and reviewed; it lives in src/server only.
- Every new school-owned table needs, in its migration, a GRANT to `ifali_app`, `ENABLE ROW LEVEL
  SECURITY` and the `tenant_isolation` policy. The RLS test fails if one is missing.
- The database role that runs migrations must be allowed to create roles (`CREATE ROLE`) the first
  time. Check this with the hosting provider before production.
- A user can hold several memberships (several schools, or two roles in one school).
  The session stores the active membership id; it is re-validated on every request.
