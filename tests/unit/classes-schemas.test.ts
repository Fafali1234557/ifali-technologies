import { describe, expect, it } from "vitest";
import { createClassSchema, updateClassSchema } from "@/features/classes/schemas";

const YEAR = "0196f1d0-0000-7000-8000-000000000001";

describe("class schemas", () => {
  it("cleans optional boxes: blanks become null, capacity becomes a number", () => {
    const out = createClassSchema.parse({ academicYearId: YEAR, name: "  Basic 4 Gold ", level: " ", section: "Gold", capacity: "40" });
    expect(out).toEqual({ academicYearId: YEAR, name: "Basic 4 Gold", level: null, section: "Gold", capacity: 40 });
    expect(createClassSchema.parse({ academicYearId: YEAR, name: "JHS 1", capacity: "" }).capacity).toBeNull();
    expect(createClassSchema.parse({ academicYearId: YEAR, name: "JHS 1" })).toMatchObject({ level: null, section: null, capacity: null });
  });

  it("accepts its own output (the server re-checks what the form already cleaned)", () => {
    const once = createClassSchema.parse({ academicYearId: YEAR, name: "JHS 2A", level: "", section: "", capacity: "35" });
    expect(createClassSchema.parse(once)).toEqual(once);
    const edit = updateClassSchema.parse(once);
    expect(updateClassSchema.parse(edit)).toEqual(edit);
    expect("academicYearId" in edit).toBe(false);
  });

  it("refuses bad capacities and missing names", () => {
    for (const capacity of ["0", "-3", "2.5", "abc", "1001", 0]) {
      expect(createClassSchema.safeParse({ academicYearId: YEAR, name: "X", capacity }).success).toBe(false);
    }
    expect(createClassSchema.safeParse({ academicYearId: YEAR, name: "   " }).success).toBe(false);
    expect(createClassSchema.safeParse({ academicYearId: "not-an-id", name: "X" }).success).toBe(false);
  });
});
