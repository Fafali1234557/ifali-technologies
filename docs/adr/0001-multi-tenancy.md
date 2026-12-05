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
4. **PostgreSQL Row-Level Security**, planned for Phase 10.
5. **Tests** (tests/integration/tenant-isolation.test.ts) that try to read, update,
   delete and create across schools, and must fail.

Records looked up by id return "not found" whether they are missing or belong to
another school, so an attacker cannot learn that another school's record exists.

## Consequences
- Every new school-owned model must be added to `TENANT_MODELS`. A unit test fails if
  a model with `schoolId` is missing from that list.
- The scoped client does not rewrite raw SQL or nested writes made *through* a
  non-school model. Layers 3 and 4 cover those; code review must watch for them.
- A user can hold several memberships (several schools, or two roles in one school).
  The session stores the active membership id; it is re-validated on every request.
