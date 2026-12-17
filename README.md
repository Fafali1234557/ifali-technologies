# IFALI SMS

IFALI School Management System: a secure, multi-school (multi-tenant) platform for
private schools, built by IFALI Technologies.

**Current stage:** Phases 1 to 11 complete, including the finance **Reports** page (finished after Phase 11). See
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
| `npm run test:e2e` | Clicks through the app in a real browser as each role (Playwright; starts its own copy on port 3100 with the test database). First time only: `npx playwright install chromium` |
| `npm run lint` | Checks code for mistakes and broken rules |
| `npm run typecheck` | Checks TypeScript types |
| `npm run build` | Builds the production version |
| `npm run db:migrate` | Applies database changes (after editing `prisma/schema.prisma`) |
| `npm run db:studio` | Opens a browser view of the database (development only) |
| `npm run platform:admin -- --email <email> --name "<name>"` | Makes someone an IFALI platform admin (add `--revoke` to remove it). See "IFALI platform area" |
| `npm run db:down` | Stops the database (your data is kept) |
| `powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1` | Saves a backup of your local database to `backups\` (see docs/backup-and-restore.md) |
| `powershell -ExecutionPolicy Bypass -File scripts\restore-db.ps1 -File <backup>` | Restores a backup into a new database to check it |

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
| (no school) | IFALI platform admin | platform@ifali-demo.test |

The seed also adds two demo plans (with made-up prices) and puts Demo School A on a free trial that
ends in 10 days, and Demo School B on a paid subscription.

## IFALI platform area (setting up schools)

IFALI staff manage schools at **/platform**. Sign in as a platform admin and you land there.

- **Plans** (menu: Plans): what IFALI offers. Each plan has a name, the most current students
  allowed, a price and a billing period in months (4 for a term, 12 for a year). Changes apply at
  once to every school on the plan. Plans are never deleted: **Stop offering** hides one from new
  choices, and schools already on it keep it.
- **Add a school:** type its name, the email of its first school admin, a plan and the length of the
  free trial (30 days unless you change it). The school is created on that trial and the admin gets
  an invitation email (one-time link, 7 days). They create their account and set up everything else
  themselves. If the email doesn't arrive, press **Re-send** on the school's page.
- **Each school's subscription** (on its page): the plan, free trial or paid, the end date, and
  current students out of the limit. **Change plan** takes effect at once. **Give more days** adds
  days (a longer trial, or goodwill) with a reason; if the end date has passed, the days count from
  today.
- **Record payment** (on the school's page): when a school pays IFALI, enter how many billing
  periods it covers (1 to 6), the amount received (filled in from the plan price; change it if you
  agreed a discount), how it was paid, the reference (needed for mobile money, bank and cheque) and
  the date. The end date moves forward by that many periods of the plan, counted from the current end
  date, or from today if that has passed. The first payment ends the free trial. Each payment gets a
  number such as SUB-000001, and the form shows the new end date before you save. A reference can't
  be recorded twice, and pressing Save twice records it once.
- **Reverse** (on the latest payment only): for a payment recorded by mistake, with a reason. It is
  kept in the history, marked reversed, and the end date goes back. If days were given since, it
  can't be reversed automatically; fix the date with **Give more days** instead.
- **Payments** (menu): every school's payments to IFALI, newest first, with this month's total.
  School admins see their own payments to IFALI on **School settings**.
- **When the end date passes:** for 14 days the school is **read-only**: everyone can still sign in
  and see everything, but every change is refused with a message to contact IFALI, and staff see a
  notice at the top of every page. After those 14 days the school is **locked**: nobody can sign in
  and its invitation links stop working. Nothing is ever deleted; giving days or recording a payment
  brings everything back at once. School admins also see a notice when their trial or
  subscription ends within 14 days, and their plan on **School settings**. Parents never see billing notices.
- **Student limit:** counts *admitted* students. Applications are always allowed; admitting one more
  than the plan allows is refused, with a message. Withdrawing a student who has left frees a place.
- Schools set up before plans existed (none in production) have no limits until you press
  **Start a subscription** on their page; the schools list marks them "No plan".
- **Suspend a school** (with a reason): nobody there can sign in, and its invitation links stop
  working, straight away. Nothing is deleted. **Reactivate** brings everything back as it was.
- Everything IFALI does to a school is in the school's own **Audit log** (under "IFALI account").
- Platform admins **cannot** see any school's students, guardians, fees or payments. They only see
  school names, status, and who the school admins are.
- **Who is a platform admin** is set only with this command, never from inside the app, so a
  hacked school account can never make itself IFALI staff. It is checked on every page and action:
  ```powershell
  npm run platform:admin -- --email you@example.com --name "Your Name"
  ```
  If the person has no account yet, one is made with a password nobody knows. They then use
  **Forgot your password?** on the sign-in page to choose their own.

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

## Fees and invoices

- **Fee structures** lists what each class pays. First add **fee categories** (Tuition, PTA dues,
  Feeding…). Then create a fee structure for a year, and optionally a term and a class, with its
  list of fees. It starts as a **draft**; press **Activate** when the amounts are right.
- Once an invoice is issued from a fee structure, its fees are **locked** (so every invoice matches
  it). To change fees for next time, use **Duplicate** and edit the copy.
- Accountants issue invoices: **Invoice a class** (on an active fee structure) bills every current
  student in a class at once, skipping anyone who already has that invoice, so it is safe to run
  again. **Invoices → New invoice** bills one student, with extra charges and an optional discount
  (a fixed amount or a percentage, with a reason).
- Invoice numbers are automatic and never reused: `INV-<year>-000001`, counting up per school and year.
- Invoices can't be edited or deleted. An unpaid invoice issued by mistake is **voided** with a
  reason; it stays on record, marked VOID. The database itself enforces this.
- Money is stored as whole pesewas (no rounding errors). Percentage discounts round down.
- Each invoice has a printable page (**Print**). A student's page shows their invoices and balance.
- School admins can see fees and invoices; issuing and voiding invoices needs the **Accountant** role.

## Payments and receipts

- Accountants use **Payments → Record payment** (or the button on an invoice or a student's page).
  Pick the student, type the amount, and how it was paid: cash, mobile money, bank transfer,
  cheque or other. Mobile money, bank and cheque payments need their reference.
- The amount is put towards the student's unpaid invoices **oldest first**; you can change the
  split. Part payments are fine. You can't record more than the student owes.
- Each payment gets a receipt number automatically: `RCT-<year>-000001`, per school and year.
  The receipt page can be printed or saved as PDF from the print window.
- **No double payments:** pressing the button twice, or a slow connection retrying, gives the same
  receipt instead of a second payment. The same mobile money / bank / cheque reference can't be
  recorded twice.
- Payments are never edited or deleted. A mistake is **reversed** with a reason: the money shows as
  owed again, and the receipt stays on record marked REVERSED. An invoice with payments on it can
  only be voided after those payments are reversed.
- The database checks all of this at the end of every save: each invoice's paid amount always
  equals its (not reversed) payments, and each payment is split over invoices in full.
- **Payments** shows what was received today, this month or ever. School admins can see payments;
  recording and reversing needs the **Accountant** role.

## Dashboards and parent portal

- The **Dashboard** shows each person what matters to their role, worked out from the school's
  real records every time the page opens (no stored or made-up figures):
  - **School admin:** current year and term, a "Needs attention" list (applications waiting,
    students without a class, classes without a class teacher), student, class and staff counts,
    and the fee figures.
  - **Accountant:** money received today and this month, what is still owed and overdue, recent
    payments, the most overdue invoices, and this month by payment method.
  - **Teacher:** their own classes and how many students are in each.
  - **Parent:** their children and the fees still to pay.
- **Reports** (school admins and accountants) adds up money for a period: this month, last month,
  the current term, the current academic year, or any dates you choose (up to 3 years). It shows
  the total invoiced, the total received, what is still owed on those invoices and across the
  school today, payments by method, and a month-by-month table. Invoices count by their issue
  date and payments by the day the money was received. Voided invoices and reversed payments are
  left out, and the page says how many there were.
- **Giving a parent access:** first invite the parent at **Users** with the **Parent** role. Then
  open the child's page and press **Portal** next to the guardian to link that guardian to the
  parent's account. Press it again to remove access. Every link and unlink is in the audit log.
- A parent sees **only** the children linked to them: **My children** (class and class teacher)
  and **My fees** (invoices, receipts, what is owed). Cancelled (void) invoices are hidden, and
  staff notes about why something was voided or reversed are never shown to parents. Asking for
  another family's invoice or receipt behaves as if it does not exist.
- The database refuses to link a guardian to anything other than a parent account, and refuses
  to change a linked parent's role until they are unlinked.

## Security protections and the audit log

- **Audit log** (school admins, under Administration): a permanent record of who did what and
  when: sign-ins to the school, invitations, student, class, fee, invoice and payment changes,
  and refused access. Filter by kind of event or by person. Nobody can edit or delete it, not
  even through the database.
- **Sign-in limits:** 5 attempts a minute from one internet address, and an account is locked for
  15 minutes after 10 wrong passwords, wherever the attempts come from. "Forgot your password?"
  still works. One person gets at most 3 reset emails an hour. Invitations are limited per
  school per hour.
- **Browser protections:** every page is sent with security headers. They block scripts and
  connections to other sites, stop other sites showing the app inside a frame, and (in
  production) always use HTTPS. They are set in `src/config/security-headers.ts`. If you add an
  outside service the browser must reach (for example a payment page), it has to be allowed
  there.

## Backups and data protection

- **Backups:** docs/backup-and-restore.md is the plan: what is backed up, the targets, the
  monthly restore drill, and the steps after a problem. The local scripts are tested; the
  production part waits for the hosting decision.
- **Ghana Data Protection Act, 2012 (Act 843):** docs/act-843-checklist.md lists what the
  software already does and what IFALI must still do as a business (registering with the Data
  Protection Commission, agreements with schools, a privacy notice, a lawyer's review). It is a
  working checklist, **not** a claim of compliance.

## Uploaded files

School logos are saved in the git-ignored `storage/` folder during development. They are checked,
re-encoded and served only to signed-in members of the same school (`/api/files/logo`).
Production needs object storage (Cloudflare R2) first: see `docs/adr/0004-file-storage.md`.

## Security rules for contributors

- Never commit `.env`. It is already in `.gitignore`.
- Pages and components must not import `@/server/db`. Lint enforces this.
- Every page uses `<GuardedPage>`; every server action calls `requireTenantContext()` and `requirePermission()`.
- New school-owned tables need `schoolId` and must be added to `TENANT_MODELS`. Their migration
  must also switch on Row-Level Security for them (copy the pattern in
  `prisma/migrations/20261206090000_row_level_security`). A test fails if you forget.
- School data goes through `scopedDb(db, ctx.schoolId)`. The database then only shows that one
  school's rows (Row-Level Security, see docs/adr/0001-multi-tenancy.md). Raw SQL is only allowed
  inside `scopedDb(...).$transaction(...)`.
- Financial records are never deleted (see docs/adr/0003-money.md).
