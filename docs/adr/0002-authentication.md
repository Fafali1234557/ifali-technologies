# 0002: Authentication

**Status:** Accepted (5 December 2026)

## Decision
- **Better Auth 1.7** (open source, self-hosted) with email + password. Password hashes use scrypt.
- **Database sessions** (table `sessions`) in httpOnly cookies. Sessions can be revoked
  instantly; signing out deletes the row. 7-day expiry, extended at most once a day.
- **No public sign-up.** IFALI creates school admins; everyone else will be invited (Phase 4).
- **Rate limiting** stored in the database: at most 5 sign-in attempts per minute per IP.
- **Origin/CSRF checks are forced ON in every environment.** Better Auth turns them off
  automatically when `NODE_ENV=test`; we override that so tests check what production runs.
- Unused endpoints (`/update-user`, `/change-email`, `/delete-user`) are disabled.
- Sign-in success, sign-in failure (with the attempted email) and sign-out are written
  to the append-only audit log.
- Better Auth answers only *who* the person is. *Which school* and *what they may do*
  are decided by our own code (ADR 0001 and src/server/permissions).

## Permissions
`src/server/permissions/roles.ts` is the only place that maps roles to permissions.
Code calls `requirePermission(ctx, "...")`, never `role === "..."`. Admins can view
finance but cannot record or reverse payments (separation of duties).

## Known gaps (planned)
- Email verification and password reset need an email provider (Phase 4, needs approval).
- Two-factor authentication for admins and accountants: to be considered in Phase 10.
- The proxy (src/proxy.ts) only checks that a session cookie exists. It is a convenience
  redirect, not a security check.
