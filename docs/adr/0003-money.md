# 0003: Money

**Status:** Accepted (5 December 2026). Implemented from Phase 7.

## Decision
- Amounts are stored as **integer pesewas** (GHS 150.00 is stored as `15000`). No floating point.
- Each school and each invoice records its currency (default `GHS`).
- Payments and invoices are **never deleted**. Mistakes are corrected with reversal or
  void records that keep a reason, the person and the time.
- Recording a payment is one database transaction that locks the affected invoices,
  checks balances, writes the payment, its allocations and the audit entry together.
- Duplicate payments are blocked by a per-school `idempotencyKey` and a unique
  transaction reference per payment method.
