import { describe, expect, it } from "vitest";
import { allocateOldestFirst, formatReceiptNumber, normaliseRef, recordPaymentSchema } from "@/features/payments/schemas";

const ID1 = "01a2466a-9788-7305-9104-96941e50d98f";
const ID2 = "01a2466a-9788-7305-9104-96941e50d990";
const base = {
  studentId: "01a24651-76e3-76b8-9436-06efb7b8e512",
  amount: "1,000",
  method: "CASH",
  paidOn: "2026-11-20",
  idempotencyKey: "key-12345678",
  allocations: [
    { invoiceId: ID1, amount: "600" },
    { invoiceId: ID2, amount: "400.00" },
  ],
};

describe("payment form rules", () => {
  it("turns amounts into pesewas and drops blank invoice rows", () => {
    const r = recordPaymentSchema.parse({ ...base, allocations: [...base.allocations, { invoiceId: "01a2466a-9788-7305-9104-96941e50d991", amount: "" }] });
    expect(r.amount).toBe(100000);
    expect(r.allocations).toEqual([
      { invoiceId: ID1, amount: 60000 },
      { invoiceId: ID2, amount: 40000 },
    ]);
    expect(r.transactionRef).toBeNull();
  });

  it("requires the split to add up, at least one invoice, and no repeats", () => {
    expect(recordPaymentSchema.safeParse({ ...base, amount: "999" }).success).toBe(false);
    expect(recordPaymentSchema.safeParse({ ...base, allocations: [] }).success).toBe(false);
    expect(
      recordPaymentSchema.safeParse({ ...base, amount: "2", allocations: [{ invoiceId: ID1, amount: "1" }, { invoiceId: ID1, amount: "1" }] }).success,
    ).toBe(false);
  });

  it("requires a reference for mobile money, bank and cheque, and tidies it", () => {
    expect(recordPaymentSchema.safeParse({ ...base, method: "MOBILE_MONEY" }).success).toBe(false);
    const r = recordPaymentSchema.parse({ ...base, method: "MOBILE_MONEY", transactionRef: " 26 11 ab-9 " });
    expect(r.transactionRef).toBe("2611AB-9");
    expect(recordPaymentSchema.safeParse({ ...base, method: "BANK_TRANSFER", transactionRef: "ab" }).success).toBe(false);
    expect(normaliseRef("x y z")).toBe("XYZ");
  });

  it("splits money over invoices oldest first", () => {
    const invoices = [
      { id: "a", balance: 30000 },
      { id: "b", balance: 50000 },
    ];
    expect(allocateOldestFirst(45000, invoices)).toEqual({ split: { a: 30000, b: 15000 }, left: 0 });
    expect(allocateOldestFirst(90000, invoices)).toEqual({ split: { a: 30000, b: 50000 }, left: 10000 });
    expect(formatReceiptNumber(2026, 7)).toBe("RCT-2026-000007");
  });
});
