# IFALI SMS

IFALI School Management System: a secure, multi-school (multi-tenant) platform for
private schools, built by IFALI Technologies.

**Current stage:** Phase 6 (admissions and students) complete. See
[docs/00-audit-and-architecture-proposal.md](docs/00-audit-and-architecture-proposal.md)
for the full plan, and [docs/adr](docs/adr) for the key design decisions.

## What you need installed

| Tool | Check it with | Notes |
|---|---|---|
| Node.js 24 | `node -v` | |
| npm 11 | `npm -v` | Comes with Node.js |
| Docker Desktop | `docker info` | Must be **open and running** whenever you work on the app |

## First-time setup

1. Copy the settings template, then replace every `change-me` value with a long random value:
   ```powershell
   Copy-Item .env.example .env
   ```
   To generate a random value:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```
   Use the **same** password in `POSTGRES_PASSWORD` and inside both database URLs.
2. Install packages:
   ```powershell
   npm install
   ```
3. Start the database (Docker Desktop must be running):
   ```powershell
   npm run db:up
   ```
4. Create the database tables:
   ```powershell
   npm run db:migrate
   ```
5. Add demo data (two fictional schools; development only):
   ```powershell
   npm run db:seed
   ```

## Everyday commands

| Command | What it does |
|---|---|
| `npm run db:up` | Starts the local PostgreSQL database in Docker |
| `npm run dev` | Runs the app at http://localhost:3000 |
| `npm test` | Runs all automated tests (uses the separate test database) |
| `npm run lint` | Checks code for mistakes and broken rules |
| `npm run typecheck` | Checks TypeScript types |
| `npm run build` | Builds the production version |
| `npm run db:migrate` | Applies database changes (after editing `prisma/schema.prisma`) |
| `npm run db:studio` | Opens a browser view of the database (development only) |
| `npm run db:down` | Stops the database (your data is kept) |

## Demo accounts (development only)

`npm run db:seed` creates these fictional accounts. They all use the password in
`SEED_DEMO_PASSWORD` in your `.env` file.

| School | Role | Email |
|---|---|---|
| Demo School A | School admin | admin@school-a.ifali-demo.test |
| Demo School A | Teacher | teacher@school-a.ifali-demo.test |
| Demo School A | Accountant | accountant@school-a.ifali-demo.test |
| Demo School A | Parent | parent@school-a.ifali-demo.test |
| Demo School B | (same four roles) | admin@school-b.ifali-demo.test, etc. |
| Both schools | Parent | parent@both-schools.ifali-demo.test |

## Project layout

```
prisma/            Database schema, migrations and demo seed
src/app/           Pages and routes
src/components/    Reusable interface pieces
src/features/      Per-module code (validation schemas, forms)
src/server/        Server-only code: database, auth, tenant isolation, permissions, audit
tests/             Automated tests (unit + integration against the test database)
docs/              Plan and architecture decisions
```

## Building screens

- Shared components live in `src/components/ui` (buttons, fields, tables, dialogs, toasts...).
  In development, sign in and open **UI kit** in the menu (http://localhost:3000/ui-kit) to see them all.
- The menu is defined once in `src/config/navigation.ts`, with the permissions each item needs.
- Every signed-in page wraps its content in `<GuardedPage page="/address">`. It shows a loading
  placeholder, checks permissions on the server, and shows "no access" (and records it) if needed.
  A test fails if a page forgets it.
- Business rules live in `src/server/services` (they check permissions, validate, save and audit).
  Server actions in `src/server/actions` are thin wrappers run through `runAction`, which takes the
  school from the session and never shows internal errors to the browser.

## Inviting people and email

School admins invite teachers, accountants, parents and other admins from **Users & access**.
The person gets an email with a one-time link (valid 7 days) to create their account.

- **Development:** with no `RESEND_API_KEY`, emails are not sent. They are printed in the terminal
  running `npm run dev`: copy the link from there to test.
- **Real email:** set `RESEND_API_KEY` and `EMAIL_FROM` in `.env` (see `docs/adr/0005-email.md`).

## Classes

Admins add classes from **Classes**. Each class belongs to one academic year (so add the year in
**Academic calendar** first), and can have a level, section and capacity. Admins assign teachers and
pick one class teacher (form master). Teachers see only the classes they are assigned to. Classes
are archived, never deleted. Each class page lists its current students (the roster).

## Admissions and students

- **Admissions → New admission** registers a student with their main parent or guardian. Each
  student gets an admission number automatically: `ADM-<year>-0001`, counting up per school and year.
- Applications are **Pending** until an admin admits or declines them (or tick "Admit now").
  Admitted students can later be **withdrawn**, and re-admitted. Nothing is ever deleted.
- On a student's page, admins **place them in a class** (or change class: the old class stays in
  the class history), edit details, and add guardians, including one already on file for a sibling.
- Teachers see only the admitted students in the classes they are assigned to. Accountants can see
  all students (needed for fees) but cannot change them.
- Only the details a school needs are collected (no medical notes or photos yet). This follows the
  principles of Ghana's Data Protection Act, 2012 (Act 843). It is **not** a claim of legal
  compliance, which needs a proper review.

## Uploaded files

School logos are saved in the git-ignored `storage/` folder during development. They are checked,
re-encoded and served only to signed-in members of the same school (`/api/files/logo`).
Production needs object storage (Cloudflare R2) first: see `docs/adr/0004-file-storage.md`.

## Security rules for contributors

- Never commit `.env`. It is already in `.gitignore`.
- Pages and components must not import `@/server/db`. Lint enforces this.
- Every page uses `<GuardedPage>`; every server action calls `requireTenantContext()` and `requirePermission()`.
- New school-owned tables need `schoolId` and must be added to `TENANT_MODELS`.
- Financial records are never deleted (see docs/adr/0003-money.md).
