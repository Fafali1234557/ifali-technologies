# Backup and restore plan

**Status:** Draft for the founder (6 December 2026). Local scripts tested. The production part
depends on the hosting provider, which has not been chosen yet.

IFALI SMS holds records schools cannot lose: students, guardians, invoices, payments and
receipts. This plan says how that data is copied, how it is brought back, and how we prove it
works.

## What needs backing up

| What | Where it lives | How it is backed up |
|---|---|---|
| All school records, accounts, audit log | PostgreSQL database | Provider backups + our own daily copy (below) |
| Uploaded files (school logos; later photos and documents) | Object storage (Cloudflare R2, not set up yet) | Versioning on the bucket + a copy to a second bucket |
| Secrets (`BETTER_AUTH_SECRET`, database password, API keys) | Hosting provider's settings | Kept in the founder's password manager, never in a backup file |
| Code | GitHub | Already copied by git; nothing extra needed |

Losing `BETTER_AUTH_SECRET` signs everyone out but loses no data. Losing the database password
only needs a reset at the provider.

## Targets (to agree with the founder)

- **How much data we could lose at worst (RPO):** 5 minutes with the provider's
  point-in-time recovery; 24 hours if only daily copies survive.
- **How long until schools can work again (RTO):** 4 hours.

## Production plan

1. **Choose a provider with automatic backups and point-in-time recovery** (restore to any
   minute in the last 7+ days). Most managed PostgreSQL services offer this. It is the main
   protection, against both mistakes and hardware failure.
2. **Our own daily copy, kept somewhere else.** Each night, a scheduled job runs
   `pg_dump --format=custom` and uploads the file, **encrypted**, to a separate storage bucket
   that belongs to IFALI and not to the database provider. This protects against losing the
   provider account itself.
   - Keep: 14 daily, 8 weekly and 12 monthly copies. Delete older ones automatically.
   - Only the founder and one named engineer can read the bucket.
3. **File storage:** turn on versioning in R2 so deleted or replaced files can be recovered for
   30 days, and copy the bucket weekly to a second bucket.
4. **Monthly restore drill**, written in a log: restore last night's copy into a new, private
   database, check the counts (schools, students, invoices, payments), sign in to a test copy of
   the app, then delete it. **A backup that has never been restored is not a backup.**
5. **Alerting:** the nightly job sends an email if it fails, or if the file is much smaller than
   the night before.

Steps 1 to 3 need a hosting provider and storage accounts. Those are paid services, so they need
the founder's approval (see the main plan, Phase 11).

## Restoring after a problem

1. **Stop the damage:** put the app in maintenance mode (or stop it) so no new data is written
   on top of the problem.
2. **Pick the moment to go back to:** just before the mistake, using the audit log and the
   provider's point-in-time recovery.
3. **Restore into a NEW database.** Never overwrite the live one. Then check it: the counts make
   sense, and the latest receipts and payments the school mentions are there.
4. **Make sure the `ifali_app` role exists.** Row-Level Security uses it, and it belongs to the
   server, not to one database. `scripts/restore-db.ps1` shows the command.
5. **Point the app at the restored database** (`DATABASE_URL`), start it, and sign in as a test
   user.
6. **Tell the affected schools** what happened and what, if anything, they must re-enter. Record
   the incident: what happened, why, and what we changed.

**Payments recorded after the restore point are lost from the database.** The audit log in the
damaged database, and the schools' own paper or mobile money records, help re-enter them.

## Local development (tested)

These scripts work with the PostgreSQL that runs in Docker on your computer.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1
```

This saves `backups\ifali_sms_dev-<date>-<time>.dump`. The `backups` folder is git-ignored,
because backups contain personal data.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\restore-db.ps1 -File backups\<file>.dump
```

This restores into a new database called `ifali_sms_restore_check` and prints what it contains.
It refuses to overwrite a database that already exists.

Tested on 6 December 2026: a backup of the development database (151 KB) restored into a new
database with its schools, students, payments, all 11 migrations and all 21 Row-Level Security
rules. Restoring over the same name a second time was refused.
