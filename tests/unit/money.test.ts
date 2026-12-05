import { describe, expect, it } from "vitest";
import { createInvoiceSchema } from "@/features/invoices/schemas";
import { feeStructureSchema } from "@/features/fees/schemas";
import { formatMoney, moneyInputValue, parseMoney, percentOf } from "@/lib/money";

describe("money helpers", () => {
  it("parses typed amounts into whole pesewas, without floating point", () => {
    expect(parseMoney("1500")).toBe(150000);
    expect(parseMoney("1,500.5")).toBe(150050);
    expect(parseMoney("GHS 0.10")).toBe(10);
    expect(parseMoney(" 0.29 ")).toBe(29); // 0.29 * 100 is 28.999… in floating point
    for (const bad of ["", "abc", "1.234", "-5", "1e5", "1,5,0.00.0", "12."]) expect(parseMoney(bad)).toBeNull();
  });

  it("formats pesewas", () => {
    expect(formatMoney(150050)).toBe("GHS 1,500.50");
    expect(formatMoney(5)).toBe("GHS 0.05");
    expect(formatMoney(-2500)).toBe("-GHS 25.00");
    expect(moneyInputValue(150050)).toBe("1500.50");
  });

  it("percentage discounts round down to the pesewa", () => {
    expect(percentOf(10001, 10)).toBe(1000);
    expect(percentOf(157550, 10)).toBe(15755);
    expect(percentOf(100, 33.33)).toBe(33);
    expect(percentOf(5000, 100)).toBe(5000);
  });

  it("form schemas accept their own output (pesewas stay pesewas)", () => {
    const once = feeStructureSchema.parse({
      name: "T1",
      academicYearId: "0196f1d0-0000-7000-8000-000000000001",
      academicTermId: "",
      classId: null,
      items: [{ feeCategoryId: "0196f1d0-0000-7000-8000-000000000002", description: "Tuition", amount: "1,500" }],
    });
    expect(once.items[0]?.amount).toBe(150000);
    expect(feeStructureSchema.parse(once)).toEqual(once);

    const inv = createInvoiceSchema.parse({
      studentId: "0196f1d0-0000-7000-8000-000000000003",
      feeStructureId: "",
      title: "Books",
      lines: [{ feeCategoryId: "", description: "Books", amount: "25" }],
      discount: { type: "percent", percent: "12.5", reason: "Staff child" },
      issueDate: "2026-09-07",
      dueDate: "2026-09-30",
    });
    expect(createInvoiceSchema.parse(inv)).toEqual(inv);
    expect(createInvoiceSchema.safeParse({ ...inv, dueDate: "2026-09-01" }).success).toBe(false);
    expect(createInvoiceSchema.safeParse({ ...inv, lines: [] }).success).toBe(false);
  });
});
