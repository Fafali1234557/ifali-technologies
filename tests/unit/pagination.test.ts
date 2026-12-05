import { formatInstant } from "@/lib/dates";
import { describe, expect, it } from "vitest";
import { MAX_PAGE_SIZE, parsePageParams, parseSearchQuery, totalPages } from "@/lib/pagination";

describe("parsePageParams", () => {
  it("defaults to page 1 of 20", () => {
    expect(parsePageParams({})).toEqual({ page: 1, pageSize: 20, skip: 0, take: 20 });
  });

  it("computes skip from page and size", () => {
    expect(parsePageParams({ page: "3", pageSize: "10" })).toEqual({ page: 3, pageSize: 10, skip: 20, take: 10 });
  });

  it("ignores junk, negatives and zero", () => {
    for (const page of ["-1", "0", "abc", "1.5", "1e3", ""]) {
      expect(parsePageParams({ page }).page, page).toBe(1);
    }
  });

  it("caps the page size so a URL cannot request huge result sets", () => {
    expect(parsePageParams({ pageSize: "100000" }).pageSize).toBe(MAX_PAGE_SIZE);
    expect(parsePageParams({ pageSize: "5000" }).pageSize).toBe(MAX_PAGE_SIZE);
  });

  it("uses the first value when a parameter repeats", () => {
    expect(parsePageParams({ page: ["2", "9"] }).page).toBe(2);
  });
});

describe("parseSearchQuery", () => {
  it("trims, limits length and drops empty text", () => {
    expect(parseSearchQuery("  ama  ")).toBe("ama");
    expect(parseSearchQuery("   ")).toBeUndefined();
    expect(parseSearchQuery("x".repeat(500))?.length).toBe(100);
  });
});

describe("totalPages", () => {
  it("is at least 1", () => {
    expect(totalPages(0, 20)).toBe(1);
    expect(totalPages(41, 20)).toBe(3);
  });
});


describe("formatInstant", () => {
  it("shows the time in the school's time zone and date format", () => {
    const at = new Date("2026-12-05T23:30:00Z");
    expect(formatInstant(at, "Africa/Accra", "dd/MM/yyyy")).toBe("05/12/2026, 23:30");
    expect(formatInstant(at, "Africa/Lagos", "yyyy-MM-dd")).toBe("2026-12-06, 00:30");
  });
});
