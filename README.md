# IFALI SMS

IFALI School Management System: a secure, multi-school (multi-tenant) platform for
private schools, built by IFALI Technologies.

**Current stage:** Phase 2 (app shell and design system) complete. See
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

## Security rules for contributors

- Never commit `.env`. It is already in `.gitignore`.
- Pages and components must not import `@/server/db`. Lint enforces this.
- Every page uses `<GuardedPage>`; every server action calls `requireTenantContext()` and `requirePermission()`.
- New school-owned tables need `schoolId` and must be added to `TENANT_MODELS`.
- Financial records are never deleted (see docs/adr/0003-money.md).
