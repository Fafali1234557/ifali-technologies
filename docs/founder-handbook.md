# IFALI SMS: the founder's handbook

How to run, manage and look after IFALI SMS yourself. It goes with the hands-on training, one
lesson at a time. Every command is for **PowerShell**, run in the `ifali-sms` folder.

The README has the full command list; this handbook explains *why* and *when*.

---

## Lesson 1: what runs where

IFALI SMS on your computer is three pieces:

| Piece | What it is | How you start it | Where it lives |
|---|---|---|---|
| **The database** | PostgreSQL inside Docker. It holds every record. | `npm run db:up` | Docker container `ifali-sms-db`, port 5433 |
| **The app** | The Next.js website schools use | `npm run dev` | http://localhost:3000 |
| **Your settings** | Passwords and secret keys | You edit it by hand | The `.env` file (never shared, never committed) |

There are **two databases**:
- `ifali_sms_dev`: the one you click around in, with the demo schools.
- `ifali_sms_test`: used only by the automated tests. It is wiped and refilled when they run, so never
  put anything you care about in it.

Uploaded logos are saved in the `storage/` folder (development only).

In development, emails are **not sent**. They are printed in the terminal running `npm run dev`. That
is where you find invitation links when testing.

### Daily routine

1. Open **Docker Desktop** and wait until it says it is running.
2. Open PowerShell **in the `ifali-sms` folder** (the prompt must end with `\ifali-sms>`; if not, `cd ifali-sms`), then start the database:
   ```powershell
   npm run db:up
   ```
3. Start the app:
   ```powershell
   npm run dev
   ```
4. Open http://localhost:3000.
5. When you finish: press `Ctrl+C` in the app terminal, then stop the database (your data is kept):
   ```powershell
   npm run db:down
   ```

**Practice:** start everything, sign in as `platform@ifali-demo.test`, open **Payments**, sign out,
stop everything.

---

## Lesson 2: running IFALI as a business (/platform)

You work as a **platform admin**. A platform admin manages schools but **cannot** see any school's
students, guardians, fees or payments. That is deliberate (privacy and the Data Protection Act).

| Task | Where | Notes |
|---|---|---|
| Set your prices | **Plans** | Name, most current students, price, period in months. Never deleted: "Stop offering" instead. |
| Sign up a school | **Schools → Add a school** | Name, first admin's email, plan, trial days. They get an invitation email. |
| Invitation didn't arrive | School page → **Re-send** | A fresh 7-day link; the old one stops working. |
| School paid you | School page → **Record payment** | Periods, amount, method, reference, date. End date moves forward. |
| Recorded by mistake | School page → **Reverse** (latest payment only) | Kept in the history, end date goes back. |
| Give a free extension | School page → **Give more days** | With a reason. |
| Change their plan | School page → **Change plan** | Takes effect at once. |
| Stop a school at once | School page → **Suspend school** | Nobody can sign in. Nothing deleted. **Reactivate** undoes it. |
| See money received | **Payments** | This month's total; reversed payments not counted. |

What happens when a school doesn't pay:
- **On the end date** the school becomes **read-only** for 14 days: everyone can look, nobody can change anything,
  and staff see a notice.
- **After those 14 days** it is **locked**: nobody can sign in.
- **Nothing is ever deleted.** Recording a payment brings the school back at once.

Making another person a platform admin (they must have an account first):
```powershell
npm run platform:admin -- --email person@example.com --name "Their Name"
```
Removing it: add `--revoke`. This is a command, not a button, on purpose: only someone with access
to the server can do it.

**Practice:** add a plan, set up a test school with your own second email, find the invitation
link in the terminal, accept it in a private window, record a payment for it, then reverse it.

---

## Lesson 3: the database, backups and restore

| Command | What it does |
|---|---|
| `npm run db:studio` | Opens a browser view of the database. **Look, don't edit**: editing here skips every rule and the audit log. |
| `npm run db:migrate` | Applies database changes after the code changes `prisma/schema.prisma` |
| `npm run db:seed` | Adds the demo schools again (development only; refuses anything not on this computer) |
| `powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1` | Saves a copy of your database to `backups\` |
| `powershell -ExecutionPolicy Bypass -File scripts\restore-db.ps1 -File <backup>` | Restores a copy into a **new** database, so you can check it without harming the real one |

A backup you have never restored is only a hope. Practise a restore once a month. The full plan,
including production, is in [backup-and-restore.md](backup-and-restore.md).

Every change to the tables is a **migration**, a numbered folder in `prisma/migrations/`. Migrations are
applied in order and never edited after they are committed.

**Practice:** make a backup, restore it, and check that the restored copy has the demo schools.

---

## Lesson 4: safety checks and making changes

Before any change is kept, these must all pass:

```powershell
npm run typecheck
```
```powershell
npm run lint
```
```powershell
npm test
```
```powershell
npm run test:e2e
```

- **typecheck**: the code fits together.
- **lint**: no known mistakes or broken rules.
- **test**: 331 checks of the rules, including that one school can never see another's data.
- **test:e2e**: a real browser clicks through as each role (about 5 minutes).

Saving work with git:
```powershell
git status
```
```powershell
git log --oneline -10
```
A commit is a saved point you can always go back to. `.env` is never committed (git ignores it).

---

## Lesson 5: how the code is organised

| Folder | What is in it |
|---|---|
| `src/app/` | The pages. `(school)` = what schools see, `platform` = IFALI's area, `(auth)` = sign-in |
| `src/features/` | Forms, tables, labels and form rules for each area (students, fees, payments, platform…) |
| `src/server/services/` | **The business rules.** Every important rule lives here, checked on the server |
| `src/server/actions/` | The doors from a form to a rule: they check who is signed in first |
| `src/server/tenant/` | Keeps schools apart (the school always comes from the session, never from the browser) |
| `src/server/permissions/` | What each role may do |
| `src/lib/` | Small shared helpers: money, dates, subscription rules |
| `prisma/` | The database design and its migrations |
| `tests/`, `e2e/` | Automated checks |
| `docs/` | Decisions (adr), backups, Act 843 checklist, this handbook |

Schools are kept apart in **four layers**:
1. The school comes from the signed-in session.
2. Every database query is filtered by school.
3. Permissions are checked on the server.
4. PostgreSQL's own Row-Level Security refuses another school's rows even if the code had a bug.

### When something goes wrong

| What you see | What to do |
|---|---|
| "Could not read package.json" (ENOENT) | You're in the wrong folder. Your prompt must end with `\ifali-sms>`: run `cd ifali-sms` (or `cd "C:\Users\ZBooK\Desktop\Web Development\ifali-sms"` from anywhere) |
| "Can't reach database" / app won't start | Is Docker Desktop running? Then `npm run db:up` |
| Port 3000 already in use | Another copy is running: close that terminal, or restart the computer |
| A page errors after pulling new code | `npm install`, then `npm run db:migrate`, then restart `npm run dev` |
| Invitation email "didn't arrive" (development) | Look in the `npm run dev` terminal; emails are printed there |
| A school says they can't sign in | Platform → their school: suspended? Locked (subscription ended over 14 days ago)? |
| A school says "read-only" | Their subscription ended: record their payment or give more days |
| Demo data is messy | `npm run db:seed` refreshes the demo accounts (development only) |

Every action that changes data is written to the **Audit log**. A school admin sees theirs under
**Audit log**, and IFALI's actions show there under "IFALI account".

---

## Lesson 6: what is left before going live

The product is built and tested on this computer. **It is not live yet.** These need your decisions,
and some cost money (so they wait for your approval):

1. **Hosting** for the app and a managed PostgreSQL with automatic backups.
2. **Object storage** for logos (Cloudflare R2 was proposed in ADR 0004).
3. **Email** through Resend: a sending domain and an API key (ADR 0005).
4. **A domain name**, e.g. app.ifali…, with HTTPS.
5. **A legal review** of the Data Protection Act 843 checklist (`docs/act-843-checklist.md`) by a
   qualified person. Nothing here claims legal compliance until that review is done.
6. **Online payments** (Paystack or Hubtel) can come later. For now you record payments by hand.
7. Real prices in **Plans**, and your first real school.
