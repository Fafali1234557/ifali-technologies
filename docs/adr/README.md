# Architecture decision records (ADRs)

Short notes that explain *why* the system is built the way it is. When a decision
changes, add a new record that replaces the old one instead of rewriting history.

| # | Decision | Status |
|---|---|---|
| [0001](0001-multi-tenancy.md) | Multi-tenancy: shared database, isolated by `schoolId`, five layers of protection | Accepted |
| [0002](0002-authentication.md) | Authentication with Better Auth, database sessions, invite-only accounts | Accepted |
| [0003](0003-money.md) | Money stored as integer pesewas; financial records are never deleted | Accepted |
| [0005](0005-email.md) | Email through Resend behind an interface; hashed one-time invitation links | Accepted |
| [0004](0004-file-storage.md) | Files kept outside the database behind a storage interface; private, checked and re-encoded | Accepted |
