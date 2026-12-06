# Ghana Data Protection Act, 2012 (Act 843): working checklist

**Status:** Working checklist for the founder (6 December 2026). **This is not legal advice and
not a statement of compliance.** It lists what the software already does to support the Act's
principles, and what IFALI still has to do as a business. Before selling to schools, a qualified
data-protection lawyer in Ghana should review this list, and IFALI should register with the
**Data Protection Commission (DPC)**. Section numbers are left out on purpose: the reviewer
should confirm the exact legal duties.

## Who is responsible for what

- **Each school** decides why and how its pupils' and parents' data is used. It is the **data
  controller**.
- **IFALI** stores and processes that data for the schools. It is a **data processor** (the Act
  calls this an operator). IFALI is also a controller for its own data: school admin accounts,
  billing, and support.
- So IFALI needs a **written data processing agreement** with every school, and its own
  registration with the DPC.

## Business and legal steps (not started: founder)

| # | Step | Status |
|---|---|---|
| 1 | Register IFALI with the Data Protection Commission, and renew as the DPC requires | Not started |
| 2 | Appoint a Data Protection Supervisor (a named person responsible for data protection) | Not started |
| 3 | Lawyer review of this checklist and of the points marked "question" below | Not started |
| 4 | Data processing agreement template for schools: what IFALI may do with the data, security, staff confidentiality, sub-processors, breach notice, what happens to data when a school leaves | Not started |
| 5 | Privacy notice for parents and staff, in plain language, that schools can share (what is collected, why, who sees it, how long it is kept, their rights, who to contact) | Not started |
| 6 | Guidance for schools on getting and recording **parent or guardian consent**, or another lawful basis, for children's data | Not started |
| 7 | List of sub-processors (hosting, email (Resend), file storage (R2)), with where each stores data | Not started |
| 8 | **Question:** data stored or processed outside Ghana (most cloud hosting). Confirm what the Act and the DPC require, and tell schools | Not started |
| 9 | Data breach response plan: who decides, how fast the DPC and affected people are told, with a template message | Not started |
| 10 | Retention schedule agreed with schools: how long records of pupils who have left, invoices and receipts, and audit logs are kept. Finance records may need keeping for tax law | Not started |
| 11 | Staff confidentiality agreements and data-protection training for IFALI staff and contractors | Not started |

## What the software already does

| Principle in the Act | What IFALI SMS does now | Status |
|---|---|---|
| **Accountability** | Append-only audit log of important actions (who, what, when); school admins can read it; the database refuses edits and deletions | Done |
| **Lawful processing, minimality** | Collects only what school administration needs: no religion, health or biometric data. Optional fields stay optional | Done; review when new modules are added |
| **Purpose specification** | Data is used only to run the school (admissions, classes, fees). No advertising, tracking or selling | Done in the software; must be written into the agreement (step 4) |
| **Security safeguards** | Passwords hashed (scrypt); database sessions that can be revoked; per-IP and per-account sign-in limits; role permissions checked on the server; each school's data separated in the app, by database constraints and by Row-Level Security; security headers; private file storage; `.env` secrets never committed; HTTPS enforced in production | Done (Phases 1 to 10) |
| | Two-factor sign-in for school admins | Not started (recommended next) |
| | Encrypted, tested backups (docs/backup-and-restore.md) | Local scripts done; production depends on hosting |
| **Quality of information** | Staff can correct student, guardian and school details; money records are never edited, only reversed with a reason, so history stays true | Done |
| **Openness** | Parents see their own children's records and fees in the parent portal | Done; privacy notice (step 5) not started |
| **Data subject participation: access** | Parents see their linked children's details, invoices and receipts | Partly done. A full "download my data" export is not built |
| **Data subject participation: correction** | Staff can correct details on request; changes are audited | Done |
| **Data subject participation: deletion and objection** | No deletion or anonymisation process yet. Finance records are deliberately never deleted | Not started; needs the retention schedule (step 10) |
| **Children's data** | Only staff with the right role, and the linked parent, can see a child's record; parents can't see other families | Done; consent guidance (step 6) not started |
| **Breach detection** | Failed sign-ins, refused pages and actions are recorded in the audit log | Partly done; no automatic alerts yet |

## Suggested software follow-ups

1. Two-factor sign-in (authenticator app) for school admins and accountants.
2. Retention tools: anonymise pupils who left more than N years ago, keeping only finance
   totals the law requires.
3. "Download our data" export for a school (and for a parent, their own family).
4. Alerts on unusual activity, for example many failed sign-ins or many refused pages.
5. IFALI platform tools to fully remove a school's data when it leaves, according to the
   agreement (Phase 11).
