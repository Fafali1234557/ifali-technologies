# IFALI SMS: Project audit and architecture proposal

Status: **APPROVED** by the founder on 5 December 2026 (decisions D1–D5 as recommended)
Date: 5 December 2026
Author: Claude Code (engineering), for IFALI Technologies

This document is the first deliverable for IFALI School Management System (IFALI SMS). It records what exists today, then proposes how to build the product. Nothing here is final until the founder approves it. Section 11 lists the decisions that need approval.

---

## 1. Audit: what exists today

### 1.1 Working folder

`C:\Users\ZBooK\Desktop\Web Development` holds several separate, unrelated projects:

| Folder | What it is | Relevant to IFALI SMS? |
|---|---|---|
| `ifali-website` | IFALI company website (plain HTML/CSS/JS, own git repo, deployed on Netlify) | Only its brand guide (`docs/brand.md`): colours, fonts, voice |
| `NK_Sumptuous_Premium`, `Nana K Supmtuos Food`, `NanaK_Website_Learning_Starter` | Food business websites | No |
| `Portfolio_Premium`, `Saviour_Portfolio_2026`, `My_Portfolio_Website` | Personal portfolios | No |
| `TUDU Website`, `Consultancy`, `Templates`, `files`, `images` | Other sites and assets | No |

**Findings**

- **No Next.js project exists.** There is no School Management System code anywhere, so nothing needs to be preserved or migrated.
- The top-level folder is **not a git repository**. Each project manages its own.
- IFALI SMS should live in **its own new folder, `ifali-sms/`, with its own git repository**, so it never mixes with the websites. This document is the first file in that folder.

### 1.2 Tools on this computer

| Tool | Found | Notes |
|---|---|---|
| Node.js | **v24.21.0** | Current LTS line. Supported by Next.js 16 and Prisma 7. |
| npm | **11.19.0** | We will use npm. pnpm, yarn and bun are not installed and are not needed. |
| Git | **2.56.0** | Ready. |
| GitHub CLI (`gh`) | Not installed | Not needed yet. |
| PostgreSQL | **Not installed** | No `psql`, no Windows service, nothing listening on port 5432. |
| Docker Desktop | **Installed, not running** | The Docker program is installed, but its engine is off. |
| WSL 2 (Ubuntu) | Installed | Docker Desktop uses it in the background. |

**Conclusion:** we need a PostgreSQL database before Phase 1 can run. The cheapest and cleanest option is to run PostgreSQL inside Docker (see section 11, decision D2). **This is a manual step for the founder:** open Docker Desktop once so its engine starts.

---

## 2. Technology choices (plain-language)

| Tool | Version to pin | What it does, simply | Why this one |
|---|---|---|---|
| **Next.js** (App Router) | 16.5.x | The web framework. It serves pages and runs our server code. | Required by the brief. Mature, and one codebase covers the front and back end. |
| **React** | 19.x | Builds the user interface from components. | Comes with Next.js. |
| **TypeScript** | 5.9.x (strict mode) | JavaScript with types, so many mistakes are caught before the code runs. | TypeScript 7 is out, but tooling support for it is still settling. 5.9 is the safe choice; we can upgrade later. |
| **Tailwind CSS** | 4.x | Styling with small utility classes, so the design stays consistent. | Required by the brief. |
| **PostgreSQL** | 17 | The database. Stores every school's data. | Required. Reliable, and has strong transactions for money. |
| **Prisma ORM** | 7.10.x | Lets our TypeScript code talk to the database safely, and manages schema changes (migrations). | Required. Queries are parameterised, which blocks SQL injection. Note: npm currently marks an 8.0 *release candidate* as "latest". We will pin the stable 7.10 line on purpose. |
| **Better Auth** | 1.7.x | Handles sign-in, passwords, sessions and cookies. | See section 4. |
| **Zod** | 4.x | Checks every piece of input on the server ("is this a valid date? an email?") before we use it. | Required. |
| **React Hook Form** | 7.x | Makes forms pleasant: field errors, submit states. | Required. Uses the same Zod schemas, so rules live in one place. |
| **Lucide React** | latest 1.x | Icon set. | Required. Clean, consistent. |
| **Vitest** | 5.x | Runs automated tests. | Fast and works well with TypeScript. |
| **Playwright** | 1.65.x | Drives a real browser for end-to-end tests. | Added in a later phase, not Phase 1. |

Things we are deliberately **not** adding yet: a payment gateway, an email provider, cloud file storage, analytics, or a UI kit with many dependencies. Each one is added in the phase that needs it, after you approve it.

---

## 3. Multi-tenant security strategy

"Multi-tenant" means many schools share one application and one database, but each school only ever sees its own data. A school is a **tenant**. This is the most important design decision in the product, so we use **several independent layers**. If one layer has a bug, the next one still blocks the leak.

### Layer 1: the school comes from the session, never from the browser

1. A user signs in. The server stores a **session** in the database and gives the browser an unreadable cookie.
2. On every request, the server reads that cookie, loads the session, then loads the user's **SchoolMembership** to find their school and role.
3. That result is the **tenant context**: `{ userId, schoolId, membershipId, role }`.
4. Any `schoolId` sent by the browser (a form field, URL or API body) is **ignored**.

The URL will **not** contain the school (no `/schools/abc/students`). The school is always taken from the session. This removes a whole class of "change the URL to see another school" attacks.

### Layer 2: one data-access layer, always scoped

- All database access for school data goes through `src/server/data/*` functions. Each takes the tenant context and always filters by `schoolId`.
- To find one record we write `findFirst({ where: { id, schoolId } })`, never `findUnique({ where: { id } })`. If a School A user asks for a School B student ID, the answer is simply "not found" (HTTP 404). It never says "forbidden", which would confirm that the record exists.
- A lint rule stops pages and components from importing the raw Prisma client. They must go through the data layer.
- A Prisma "client extension" adds a safety net. It automatically adds `schoolId` to queries on school-owned models and throws an error if a query on a school-owned model has no tenant.

### Layer 3: the database itself refuses cross-school links

Every school-owned table has `@@unique([schoolId, id])`. Child tables reference their parent with **composite foreign keys** `(schoolId, parentId)`. Example: a class enrollment stores `(schoolId, studentId)` and `(schoolId, classId)`. PostgreSQL then **cannot** store an enrollment that links a School A student to a School B class, even if the application code has a bug.

### Layer 4 (Phase 10): PostgreSQL Row-Level Security

Row-Level Security (RLS) is a PostgreSQL feature: the database filters rows by a setting such as "current school = X", even if the application forgets to. It is a strong extra layer, but it makes Prisma usage more complex: each request runs inside a transaction that sets the current school. **Recommendation:** design for it now (every table has `schoolId`) and switch it on during the security-hardening phase, once the core modules are stable and tested.

### Layer 5: tests that try to break in

Every module gets automated tests that seed **two schools** and then, as a School A user, try to read, update and delete School B records by ID. Each attempt must fail. These tests run against a real test database, not mocks.

### Permissions (who can do what inside a school)

One central file maps each role to a list of permissions:

```ts
// src/server/permissions/roles.ts  (illustrative)
SCHOOL_ADMIN: ["school.settings.manage", "users.manage", "students.manage", "classes.manage", "fees.view", ...]
ACCOUNTANT:   ["fees.manage", "invoices.manage", "payments.record", "payments.reverse", "reports.finance", "students.view.basic"]
TEACHER:      ["classes.view.assigned", "students.view.assigned", "academic.view"]
PARENT:       ["children.view.linked", "invoices.view.linked", "payments.view.linked"]
```

Every server action and route calls `requirePermission(ctx, "payments.record")`. There are no scattered `if (role === "ADMIN")` checks. Some permissions are also **row-scoped**: a teacher sees only students in classes they are assigned to, and a parent sees only children linked to their account. Those filters live in the data layer, next to the tenant filter.

Middleware (Next.js "proxy") is only used to send signed-out users to the sign-in page quickly. **It is never the security check.** The real check runs again inside every page, action and API route.

---

## 4. Authentication recommendation

**Recommendation: Better Auth** (open source, free, self-hosted). It stores everything in our own PostgreSQL database through Prisma.

Why:

- **Database sessions.** Sessions are rows in our database, so we can sign someone out instantly. This matters when a school dismisses a staff member.
- Email + password sign-in with **secure password hashing** (scrypt) built in.
- Built-in **rate limiting** on sign-in, plus origin checks against CSRF (cross-site request forgery: another website tricking your browser into submitting a form).
- It supports email verification, password reset and two-factor authentication when we need them.
- It is actively maintained and supports Next.js 16 and Prisma 7.

Alternatives considered:

- **Auth.js (NextAuth) v5:** still in beta after a long time. Not ideal for a commercial product.
- **Clerk / Auth0:** good, but paid per user, and user data lives with a third party. That makes Ghana data-protection questions harder.
- **Writing our own:** possible, but more security-sensitive code for us to own.

**Important:** Better Auth only answers "who is this person?". *Which school* they belong to and *what they may do* are handled by **our own** `SchoolMembership` table and permission system (section 3). This keeps tenant security in code we fully control and test.

### How people get accounts

- **School admins:** created when a school is onboarded (see decision D3).
- **Teachers, accountants and parents:** **invited** by a school admin. They receive a one-time link, set their password, and are attached to that school only. There is no open public sign-up into an existing school.
- **One person, several schools:** for example, a parent with children at two IFALI schools. The data model allows several memberships. The session holds one *active* school at a time, and it is re-checked against the membership on every request.
- **IFALI platform administrators:** marked separately on the user (`platformRole`). They use a separate `/platform` area for subscriptions and onboarding, and they have **no** default access to student or financial data.

Email sending (invites, password reset) needs an email provider, such as Resend or Postmark, which is a paid service at volume. Until that is approved, the development build prints links to the server console.

---

## 5. Proposed folder structure

```
ifali-sms/
├─ docs/                        Architecture notes and decision records (ADRs)
├─ prisma/
│  ├─ schema.prisma             The database design
│  ├─ migrations/               Versioned database changes (committed to git)
│  └─ seed.ts                   Development-only demo data (two fictional schools)
├─ src/
│  ├─ app/                      Pages and routes (Next.js App Router)
│  │  ├─ (auth)/                sign-in, accept-invite, reset-password
│  │  ├─ (school)/              Signed-in school area: dashboard, students, classes,
│  │  │                         fees, payments, settings (shared layout + sidebar)
│  │  ├─ platform/              IFALI platform admin (later phase)
│  │  └─ api/auth/[...all]/     Better Auth endpoint
│  ├─ components/
│  │  ├─ ui/                    Design system: Button, Input, Table, Dialog, Badge...
│  │  └─ layout/                Sidebar, Topbar, MobileNav, PageHeader
│  ├─ features/                 One folder per module (students, classes, fees...)
│  │  └─ students/              components/, actions.ts (server actions), schemas.ts (Zod)
│  ├─ server/                   Server-only code (never sent to the browser)
│  │  ├─ db.ts                  Prisma client
│  │  ├─ auth/                  Better Auth config, getSession helpers
│  │  ├─ tenant/                getTenantContext(), scoped Prisma extension
│  │  ├─ permissions/           roles.ts, requirePermission()
│  │  ├─ data/                  Tenant-scoped queries, one file per module
│  │  ├─ services/              Business rules: invoicing, payments, numbering
│  │  └─ audit/                 Audit log writer
│  ├─ lib/                      Shared helpers: money, dates, env validation
│  └─ proxy.ts                  Fast redirect for signed-out users (not security)
├─ tests/
│  ├─ unit/                     Pure logic: money maths, permissions
│  └─ integration/              Real test database: tenant isolation, payments
├─ docker-compose.yml           Local PostgreSQL (dev + test databases)
├─ .env.example                 Lists required settings, with no secrets (committed)
└─ .env                         Real secrets (NEVER committed; in .gitignore)
```

Rule of thumb: **UI components never contain business rules.** A page calls a server action. The action validates input with Zod, checks permission, then calls a service or data function.

---

## 6. Database design (initial Prisma schema draft)

### 6.1 Key design decisions

| Decision | Choice | Reason |
|---|---|---|
| IDs | UUID v7 (`@default(uuid(7))`) | Hard to guess and sortable by time. (Guessable IDs are not the protection. The tenant checks are.) |
| Money | **Integer pesewas** (`Int`, so GHS 150.00 is stored as `15000`) | No floating-point rounding errors. A single record can hold up to GHS 21 million, far more than any school fee. Totals are summed in the database. |
| Currency | `currency` column on School (default `GHS`) and on each invoice | Ready for other African markets later. |
| Tenant link | `schoolId` on every school-owned table, plus `@@unique([schoolId, id])` and composite foreign keys | Database-level cross-school protection (section 3). |
| Deletion | **Archive, don't delete** (`archivedAt`) for students, classes and staff. **Never delete** money records. | History and audit. Payments are cancelled with a *reversal* record, not removed. |
| Numbering | `SchoolSequence` table (per school, per kind) incremented inside a transaction | Admission and invoice numbers are unique per school, without race conditions. |
| Duplicate payments | `idempotencyKey` unique per school, plus a unique transaction reference per method | Double-clicking "Record payment" or retrying cannot create two payments. |
| Academic structure | `AcademicYear` → any number of `AcademicTerm`s | Not hardcoded to three terms. |
| Class names | Free text per school (`name`, `level`, `section`) | Schools define their own ("Basic 4 Gold", "JHS 2A"). |
| History | `StudentClassEnrollment` per academic year | Moving class or year keeps the old record. |
| Timestamps | `createdAt` and `updatedAt` everywhere; `createdById` on sensitive records | Auditability. |

### 6.2 Entities

**Platform and identity:** `School` (the tenant root), `User`, `Session`, `Account`, `Verification` (the last three are managed by Better Auth), `SchoolMembership`, `Invitation`, `AuditLog`.

**Academic:** `AcademicYear`, `AcademicTerm`, `SchoolClass`, `ClassTeacher`, `StudentClassEnrollment`.

**People:** `Student`, `Guardian` (contact details, with or without a login), `StudentGuardian` (the link, with relationship, primary contact and emergency contact flags), `TeacherProfile`, `SchoolSequence`.

**Finance:** `FeeCategory`, `FeeStructure`, `FeeStructureItem`, `StudentInvoice`, `InvoiceItem`, `Payment`, `PaymentAllocation`, `PaymentReversal`.

**Later (designed for, not built yet):** `SubscriptionPlan`, `SchoolSubscription`, and `StoredFile` (logo and photo metadata; the files themselves live in object storage, not in PostgreSQL).

A note on **ParentProfile vs Guardian**: the brief suggests `ParentProfile`. We propose **`Guardian`** instead, because many guardians (a grandmother or an emergency contact, for example) will never log in. A guardian *may* be linked to a `SchoolMembership` with the PARENT role once they are invited and verified. Only then can they see that child's data.

### 6.3 Schema draft

This is a draft for review. Phase 1 implements only the **foundation** tables (marked ★). Every other table is added in the phase that builds its module, through its own migration.

```prisma
// ───────────── Platform & identity ─────────────

model School {                                   // ★ tenant root
  id            String   @id @default(uuid(7))
  name          String
  slug          String   @unique                 // short code, e.g. "bright-future-academy"
  status        SchoolStatus @default(ACTIVE)    // ACTIVE | SUSPENDED | ARCHIVED
  // identity & branding (Phase 3)
  logoFileKey   String?
  primaryColor  String?                          // validated hex, e.g. "#1f6bff"
  secondaryColor String?
  address       String?
  phone         String?
  email         String?
  description   String?
  // preferences
  currency      String   @default("GHS")
  timeZone      String   @default("Africa/Accra")
  dateFormat    String   @default("dd/MM/yyyy")
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
}

model User {                                     // ★ a person who can sign in
  id            String   @id @default(uuid(7))
  email         String   @unique
  emailVerified Boolean  @default(false)
  name          String
  image         String?
  platformRole  PlatformRole?                    // only for IFALI staff
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  // Session, Account: Better Auth tables (★)
}

model SchoolMembership {                         // ★ links a user to a school + role
  id        String   @id @default(uuid(7))
  schoolId  String
  userId    String
  role      SchoolRole                           // SCHOOL_ADMIN | TEACHER | ACCOUNTANT | PARENT
  status    MembershipStatus @default(ACTIVE)    // INVITED | ACTIVE | SUSPENDED
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  @@unique([schoolId, userId, role])
  @@unique([schoolId, id])
  @@index([userId])
}

model AuditLog {                                 // ★ append-only record of sensitive actions
  id          String   @id @default(uuid(7))
  schoolId    String?                            // null for platform-level events
  actorUserId String?
  action      String                             // e.g. "payment.recorded", "auth.sign_in_failed"
  entityType  String?
  entityId    String?
  metadata    Json?                              // never passwords or full personal records
  ipAddress   String?
  createdAt   DateTime @default(now())
  @@index([schoolId, createdAt])
}

// ───────────── Academic ─────────────

model AcademicYear {
  id        String   @id @default(uuid(7))
  schoolId  String
  name      String                               // "2026/2027"
  startDate DateTime @db.Date
  endDate   DateTime @db.Date
  isCurrent Boolean  @default(false)             // at most one per school (partial unique index)
  @@unique([schoolId, name])
  @@unique([schoolId, id])
}

model AcademicTerm {
  id             String @id @default(uuid(7))
  schoolId       String
  academicYearId String                          // FK (schoolId, academicYearId)
  name           String                          // "Term 1", "First Semester"...
  sequence       Int
  startDate      DateTime @db.Date
  endDate        DateTime @db.Date
  isCurrent      Boolean  @default(false)
  @@unique([schoolId, academicYearId, sequence])
  @@unique([schoolId, id])
}

model SchoolClass {
  id             String  @id @default(uuid(7))
  schoolId       String
  academicYearId String                          // FK (schoolId, academicYearId)
  name           String                          // "Basic 4 Gold"
  level          String?                         // school-defined grouping
  section        String?
  capacity       Int?
  archivedAt     DateTime?
  @@unique([schoolId, academicYearId, name])
  @@unique([schoolId, id])
}

model ClassTeacher {                             // teacher ↔ class assignment
  schoolId     String
  classId      String                            // FK (schoolId, classId)
  membershipId String                            // FK (schoolId, membershipId), must be a TEACHER
  isClassTeacher Boolean @default(false)         // form-master vs subject teacher
  @@id([schoolId, classId, membershipId])
}

model StudentClassEnrollment {                   // history of class placement
  id             String @id @default(uuid(7))
  schoolId       String
  studentId      String                          // FK (schoolId, studentId)
  classId        String                          // FK (schoolId, classId)
  academicYearId String                          // FK (schoolId, academicYearId)
  status         EnrollmentStatus @default(ACTIVE) // ACTIVE | TRANSFERRED | COMPLETED
  startDate      DateTime @db.Date
  endDate        DateTime? @db.Date
  @@unique([schoolId, studentId, academicYearId]) // one class per student per year
  @@unique([schoolId, id])
}

// ───────────── People ─────────────

model Student {
  id              String  @id @default(uuid(7))
  schoolId        String
  admissionNumber String                         // generated via SchoolSequence
  firstName       String
  middleName      String?
  lastName        String
  dateOfBirth     DateTime @db.Date
  gender          Gender?
  address         String?
  phone           String?
  email           String?
  admissionDate   DateTime @db.Date
  admissionStatus AdmissionStatus @default(PENDING) // PENDING | ADMITTED | REJECTED | WITHDRAWN
  photoFileKey    String?
  archivedAt      DateTime?
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  @@unique([schoolId, admissionNumber])
  @@unique([schoolId, id])
  @@index([schoolId, lastName, firstName])
}

model Guardian {
  id           String  @id @default(uuid(7))
  schoolId     String
  fullName     String
  phone        String
  email        String?
  address      String?
  occupation   String?
  membershipId String?                           // set once invited & verified as PARENT
  @@unique([schoolId, id])
}

model StudentGuardian {
  schoolId           String
  studentId          String                      // FK (schoolId, studentId)
  guardianId         String                      // FK (schoolId, guardianId)
  relationship       String                      // "Mother", "Uncle"...
  isPrimaryContact   Boolean @default(false)
  isEmergencyContact Boolean @default(false)
  canViewPortal      Boolean @default(false)     // explicit consent for portal access
  @@id([schoolId, studentId, guardianId])
}

model TeacherProfile {
  id           String @id @default(uuid(7))
  schoolId     String
  membershipId String @unique                    // FK (schoolId, membershipId)
  staffNumber  String?
  phone        String?
  @@unique([schoolId, id])
}

model SchoolSequence {                           // safe per-school numbering
  schoolId  String
  kind      String                               // "ADMISSION" | "INVOICE" | "RECEIPT"
  nextValue Int    @default(1)
  @@id([schoolId, kind])
}

// ───────────── Finance (all amounts in pesewas) ─────────────

model FeeCategory {           // "Tuition", "PTA dues", "Feeding"...
  id String @id @default(uuid(7)); schoolId String; name String; archivedAt DateTime?
  @@unique([schoolId, name]); @@unique([schoolId, id])
}

model FeeStructure {          // a priced package for a class/term
  id String @id @default(uuid(7)); schoolId String
  academicYearId String; academicTermId String?; classId String?   // all composite FKs
  name String; status FeeStructureStatus @default(DRAFT)          // DRAFT | ACTIVE | ARCHIVED
  @@unique([schoolId, id])
}

model FeeStructureItem {
  id String @id @default(uuid(7)); schoolId String
  feeStructureId String; feeCategoryId String
  description String; amount Int                                  // pesewas, > 0
}

model StudentInvoice {
  id            String @id @default(uuid(7))
  schoolId      String
  invoiceNumber String                           // via SchoolSequence, e.g. "INV-2026-000123"
  studentId     String                           // FK (schoolId, studentId)
  academicTermId String?
  currency      String @default("GHS")
  issueDate     DateTime @db.Date
  dueDate       DateTime @db.Date
  subtotal      Int                              // sum of charges
  discountTotal Int  @default(0)
  total         Int                              // subtotal - discountTotal
  amountPaid    Int  @default(0)                 // maintained inside payment transactions
  status        InvoiceStatus @default(ISSUED)   // DRAFT | ISSUED | PARTIALLY_PAID | PAID | VOID
  voidedAt      DateTime?; voidReason String?
  createdById   String
  @@unique([schoolId, invoiceNumber])
  @@unique([schoolId, id])
  @@index([schoolId, studentId])
  @@index([schoolId, status])
}

model InvoiceItem {
  id String @id @default(uuid(7)); schoolId String; invoiceId String
  feeCategoryId String?; description String
  kind InvoiceItemKind                           // CHARGE | DISCOUNT
  amount Int                                     // always positive; kind decides the sign
}

model Payment {
  id              String @id @default(uuid(7))
  schoolId        String
  receiptNumber   String                         // via SchoolSequence
  studentId       String
  amount          Int                            // > 0
  method          PaymentMethod                  // CASH | BANK_TRANSFER | MOBILE_MONEY | OTHER
  transactionRef  String?                        // MoMo / bank reference
  paidAt          DateTime
  idempotencyKey  String                         // blocks double submission
  status          PaymentStatus @default(RECORDED) // RECORDED | REVERSED
  recordedById    String
  createdAt       DateTime @default(now())
  @@unique([schoolId, receiptNumber])
  @@unique([schoolId, idempotencyKey])
  @@unique([schoolId, method, transactionRef])   // NULL refs are allowed to repeat
  @@unique([schoolId, id])
}

model PaymentAllocation {     // how a payment is split across invoices
  id String @id @default(uuid(7)); schoolId String
  paymentId String; invoiceId String; amount Int
  @@unique([schoolId, paymentId, invoiceId])
}

model PaymentReversal {       // payments are never deleted; they are reversed
  id String @id @default(uuid(7)); schoolId String
  paymentId String @unique; reason String; reversedById String; createdAt DateTime @default(now())
}
```

(The finance models are written compactly here to save space. The real schema file will be fully formatted, with every relation spelled out.)

Database rules that Prisma cannot express directly will be added as raw SQL inside migrations:

- **Partial unique index:** at most one `isCurrent = true` academic year (and term) per school. ("Partial" means the rule only applies to rows where `isCurrent` is true.)
- **CHECK constraints:** money amounts must be greater than 0, an invoice's `amountPaid` can never exceed its `total`, and every end date must come after its start date.

### 6.4 How money operations stay correct

Recording a payment runs inside **one database transaction**. A transaction is all-or-nothing: if any step fails, nothing is saved.

1. Lock the student's affected invoice rows (`SELECT … FOR UPDATE`), so two cashiers recording payments at the same moment cannot both pass the balance check.
2. Check that each allocation is no more than the invoice's outstanding balance.
3. Insert the `Payment` and its `PaymentAllocation` rows (the unique `idempotencyKey` rejects a duplicate).
4. Update each invoice's `amountPaid` and `status`.
5. Write an `AuditLog` entry.

A reversal does the same steps in the opposite direction. A test also checks that `amountPaid` always equals the sum of active allocations.

---

## 7. Security checklist (where each item is handled)

| Requirement | How |
|---|---|
| Password handling | Better Auth scrypt hashing. Minimum length, and breached/common-password rejection. |
| Sessions | Database sessions in httpOnly, Secure, SameSite=Lax cookies. Revocable. Expiry plus rolling refresh. |
| Server-side authorisation | `getTenantContext()` + `requirePermission()` in every action, page and route. |
| Tenant isolation | Five layers (section 3). |
| Input validation | Zod on the server for every action. Client validation is only for convenience. |
| CSRF | Server Actions check the request origin; Better Auth checks origin; SameSite cookies. |
| Rate limiting | Better Auth limiter on authentication endpoints, stored in the database. Our own limiter on invite and reset endpoints. |
| SQL injection | Prisma parameterised queries. Any raw SQL uses tagged templates only, never string-joining. |
| XSS (malicious scripts injected into pages) | React escapes output by default. No `dangerouslySetInnerHTML` with user data. Content-Security-Policy headers (Phase 10). |
| File uploads | Type checked by content signature (not just the file extension), size limits, images re-encoded, private bucket with signed URLs (Phase 3). |
| Errors | Users see generic messages. Details are logged on the server without personal data. |
| Audit | `AuditLog` for sign-ins, role changes, settings, admissions status, invoices, payments and reversals. |
| Secrets | `.env` git-ignored. Environment variables validated at startup with Zod. Only `NEXT_PUBLIC_*` values reach the browser, and none of those are secret. |
| Ghana Data Protection Act, 2012 (Act 843) | We design for its principles: collect only what is needed, purpose limitation, access control, audit, and retention/deletion procedures. **We do not claim compliance.** A qualified review, and registration with the Data Protection Commission, are business and legal steps for IFALI before selling. |

---

## 8. Phased implementation plan

Each phase ends with checks run, tests passing, manual test steps and a summary. Nothing is marked done until it is tested.

| Phase | Scope | Needs from founder |
|---|---|---|
| **0. Audit & architecture** | This document | Approve decisions D1–D5 |
| **1. Foundation** | Create `ifali-sms` (Next.js 16, strict TypeScript, Tailwind, ESLint). Docker PostgreSQL (dev + test databases). Prisma with the ★ tables. Better Auth email/password sign-in and sign-out. Tenant context. Central permission system. Audit-log writer. Environment validation. Development seed with two fictional schools. Vitest unit + integration tests, including the first cross-tenant tests. Minimal sign-in page and placeholder dashboard. | Start Docker Desktop |
| **2. App shell & design system** | Branded layout, sidebar, top bar, profile menu, mobile navigation, role-based menus. UI components: buttons, inputs, tables with search and pagination, dialogs, toasts, empty/loading/error states. | Review the look |
| **3. School settings & academic setup** | Profile, preferences, brand colours applied to the dashboard. Logo upload (needs D4). Academic years and terms, current year/term. | Approve file storage |
| **4. Users & invitations** | Invite teachers, accountants and parents. Accept-invite flow. Manage memberships. Password reset. Email provider (needs approval). | Approve email provider |
| **5. Classes** | Create, edit and archive classes. Capacity. Assign teachers. Rosters. | |
| **6. Admissions & students** | Register students with generated admission numbers, guardians, emergency contacts, status workflow. Searchable paginated lists. Student detail page. Class enrollment with history. | |
| **7. Fees & invoices** | Fee categories, fee structures, invoice generation (single and per class), discounts, invoice numbering. | |
| **8. Payments & receipts** | Record payments (partial, multiple, allocations), duplicate protection, receipts (printable/PDF), reversals, balances. | |
| **9. Dashboards** | Admin, Teacher, Accountant and Parent dashboards, all calculated from real records. | |
| **10. Security hardening** | PostgreSQL Row-Level Security, security headers/CSP, rate-limit review, audit-log viewer, Playwright end-to-end tests, backup/restore plan, Act 843 checklist. | |
| **11. Commercial foundation** | IFALI platform admin, school onboarding, plans, trials, subscriptions, feature limits. Later: Paystack/Hubtel. | Pricing, hosting |

---

## 9. Phase 1 in detail (what will be created)

1. `ifali-sms/` git repository with `.gitignore` (ignores `.env`, `node_modules`, `.next`).
2. A Next.js 16 app scaffold with strict TypeScript, Tailwind 4, ESLint, and the `src/` layout above.
3. `docker-compose.yml`: PostgreSQL 17 on port **5433** (so it never clashes with a future native install), containing two databases: `ifali_sms_dev` and `ifali_sms_test`.
4. `.env.example`, plus a generated local `.env` with a random auth secret.
5. `prisma/schema.prisma` with School, User, Session, Account, Verification, SchoolMembership and AuditLog, and the first migration.
6. `src/server/auth/` (Better Auth configuration) and `/api/auth/[...all]` route.
7. `src/server/tenant/context.ts`: `getTenantContext()` / `requireTenantContext()`.
8. `src/server/permissions/`: the role → permission map and `requirePermission()`.
9. `src/server/audit/`: an audit writer that logs sign-in success and failure.
10. A sign-in page, a sign-out button, and a protected `/dashboard` placeholder that shows your school and role (real data, no fake numbers).
11. `prisma/seed.ts`: two fictional schools ("Demo School A" and "Demo School B"), each with an admin, a teacher, an accountant and a parent account. **Development only; it refuses to run in production.**
12. Tests: permission-map unit tests, plus integration tests for sign-in, session → tenant resolution, and "a School A user resolving School B membership fails".
13. `docs/adr/` with the first decision records (tenancy, authentication, money).

---

## 10. Things this plan does *not* do yet

- No deployment or hosting. That is a separate decision (likely Vercel or a VPS, plus a managed PostgreSQL such as Neon or Supabase) and has a cost.
- No real payment gateway.
- No SMS or WhatsApp notifications.
- No claim of legal compliance.

---

## 11. Decisions needed from the founder

| # | Decision | Recommendation | Alternatives |
|---|---|---|---|
| **D1** | Authentication library | **Better Auth** (free, self-hosted, database sessions) | Auth.js v5 (beta); Clerk (paid, third-party data) |
| **D2** | Local development database | **PostgreSQL in Docker Desktop** (free, already installed; you only need to open Docker Desktop) | Install PostgreSQL directly on Windows; or a free hosted dev database (Neon), which needs an account |
| **D3** | How new schools join (for the pilot) | **IFALI creates each school and its first admin** (invite-only). Self-service sign-up with trials comes in Phase 11. | Public self-service sign-up from day one |
| **D4** | File storage for logos and photos (needed in Phase 3, not now) | **Cloudflare R2** (S3-compatible, free tier, no download fees), behind an interface so it can be swapped | AWS S3; Supabase Storage; UploadThing |
| **D5** | Project location | New folder **`ifali-sms/`** in this workspace, with its own git repository | Somewhere else you prefer |
