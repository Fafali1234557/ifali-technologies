import { describe, expect, it } from "vitest";
import {
  academicTermSchema,
  academicYearSchema,
  brandingSchema,
  isValidTimeZone,
  preferencesSchema,
  schoolProfileSchema,
} from "@/features/settings/schemas";
import { formatCalendarDate } from "@/lib/dates";

describe("school profile rules", () => {
  it("trims text and saves empty optional boxes as nothing", () => {
    const r = schoolProfileSchema.parse({ name: "  Bright Future  ", address: " ", phone: "", email: "", description: "" });
    expect(r).toEqual({ name: "Bright Future", address: null, phone: null, email: null, description: null });
  });

  it("checks phone and email", () => {
    expect(schoolProfileSchema.safeParse({ name: "School", address: "", phone: "+233 24 123 4567", email: "Office@School.edu.gh", description: "" }).data?.email).toBe("office@school.edu.gh");
    expect(schoolProfileSchema.safeParse({ name: "School", address: "", phone: "call me", email: "", description: "" }).success).toBe(false);
    expect(schoolProfileSchema.safeParse({ name: "School", address: "", phone: "", email: "not-an-email", description: "" }).success).toBe(false);
  });
});

describe("the server accepts what the form already cleaned", () => {
  // The browser validates with the same schema and sends its cleaned result; the
  // server validates that again. So every schema must accept its own output.
  it.each([
    ["profile", schoolProfileSchema, { name: " Achimota ", address: "", phone: " +233 24 000 0000 ", email: "A@B.GH", description: "" }],
    ["branding", brandingSchema, { primaryColor: "#abcdef", secondaryColor: "" }],
    ["preferences", preferencesSchema, { currency: "GHS", dateFormat: "dd/MM/yyyy", timeZone: "Africa/Accra" }],
    ["year", academicYearSchema, { name: "2026/27", startDate: "2026-09-01", endDate: "2027-07-31" }],
    ["term", academicTermSchema, { name: "Term 1", sequence: "1", startDate: "2026-09-01", endDate: "2026-12-01" }],
  ] as const)("%s", (_name, schema, input) => {
    const once = (schema as typeof schoolProfileSchema).parse(input);
    expect((schema as typeof schoolProfileSchema).parse(once)).toEqual(once);
  });
});

describe("brand colours", () => {
  it("only accepts #RRGGBB and stores it in capitals", () => {
    expect(brandingSchema.parse({ primaryColor: "#1d4ed8", secondaryColor: "" })).toEqual({ primaryColor: "#1D4ED8", secondaryColor: null });
    for (const bad of ["red", "#fff", "#12345G", "1d4ed8", "#1d4ed8;background:url(x)"]) {
      expect(brandingSchema.safeParse({ primaryColor: bad, secondaryColor: "" }).success, bad).toBe(false);
    }
  });
});

describe("preferences", () => {
  it("accepts real time zones only", () => {
    expect(isValidTimeZone("Africa/Accra")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus_Mons")).toBe(false);
    expect(isValidTimeZone("../../etc")).toBe(false);
  });

  it("only allows listed currencies and date formats", () => {
    expect(preferencesSchema.safeParse({ currency: "GHS", dateFormat: "dd/MM/yyyy", timeZone: "Africa/Accra" }).success).toBe(true);
    expect(preferencesSchema.safeParse({ currency: "USD", dateFormat: "dd/MM/yyyy", timeZone: "Africa/Accra" }).success).toBe(false);
    expect(preferencesSchema.safeParse({ currency: "GHS", dateFormat: "yyyy", timeZone: "Africa/Accra" }).success).toBe(false);
  });
});

describe("academic dates", () => {
  it("refuses dates that do not exist", () => {
    expect(academicYearSchema.safeParse({ name: "2026/27", startDate: "2026-02-30", endDate: "2026-12-01" }).success).toBe(false);
    expect(academicYearSchema.safeParse({ name: "2026/27", startDate: "01/09/2026", endDate: "2027-07-31" }).success).toBe(false);
  });

  it("needs the end after the start", () => {
    const r = academicYearSchema.safeParse({ name: "2026/27", startDate: "2027-07-31", endDate: "2026-09-01" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path).toEqual(["endDate"]);
  });

  it("supports any number of terms, within reason", () => {
    const term = (sequence: unknown) => academicTermSchema.safeParse({ name: "T", sequence, startDate: "2026-09-01", endDate: "2026-12-01" });
    expect(term(1).success).toBe(true);
    expect(term("4").success).toBe(true);
    expect(term(0).success).toBe(false);
    expect(term(1.5).success).toBe(false);
    expect(term(13).success).toBe(false);
  });

  it("formats calendar dates in the school's chosen style", () => {
    expect(formatCalendarDate("2026-09-01", "dd/MM/yyyy")).toBe("01/09/2026");
    expect(formatCalendarDate("2026-09-01", "MM/dd/yyyy")).toBe("09/01/2026");
    expect(formatCalendarDate("2026-09-01", "yyyy-MM-dd")).toBe("2026-09-01");
    expect(formatCalendarDate("2026-09-01", "d MMM yyyy")).toBe("1 Sep 2026");
  });
});
