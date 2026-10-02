import { describe, expect, it } from "vitest";
import { customRange, dateLabel, exportFileName, lastDaysRange } from "@/domain/report/range";

describe("lastDaysRange", () => {
  it("covers N local calendar days ending today", () => {
    expect(lastDaysRange("2026-10-02", 30)).toEqual({
      from: new Date(2026, 8, 3).toISOString(),
      to: new Date(2026, 9, 2, 23, 59, 59, 999).toISOString(),
    });
    expect(lastDaysRange("2026-10-02", 1)).toEqual({
      from: new Date(2026, 9, 2).toISOString(),
      to: new Date(2026, 9, 2, 23, 59, 59, 999).toISOString(),
    });
  });
});

describe("customRange", () => {
  it("returns the range from the first day start to the last day end", () => {
    expect(customRange("2026-09-01", "2026-09-30")).toEqual({
      from: new Date(2026, 8, 1).toISOString(),
      to: new Date(2026, 8, 30, 23, 59, 59, 999).toISOString(),
    });
  });
  it("accepts a single day", () => {
    expect(customRange("2026-09-01", "2026-09-01")).toEqual({
      from: new Date(2026, 8, 1).toISOString(),
      to: new Date(2026, 8, 1, 23, 59, 59, 999).toISOString(),
    });
  });
  it("rejects a start after the end", () => {
    expect(customRange("2026-09-02", "2026-09-01")).toEqual({ error: "order" });
  });
  it("rejects a date the calendar cannot hold instead of throwing", () => {
    expect(customRange("275760-12-31", "2026-10-02")).toEqual({ error: "order" });
    expect(customRange("2026-10-02", "275760-12-31")).toEqual({ error: "order" });
  });
  it("allows 366 days and rejects 367", () => {
    expect(customRange("2025-10-02", "2026-10-02")).not.toHaveProperty("error");
    expect(customRange("2025-10-01", "2026-10-02")).toEqual({ error: "tooLong" });
  });
});

describe("dateLabel", () => {
  const sameYear = { from: new Date(2026, 8, 1).toISOString(), to: new Date(2026, 8, 30, 23, 59, 59, 999).toISOString() };
  const twoYears = { from: new Date(2025, 11, 15).toISOString(), to: new Date(2026, 0, 15, 23, 59, 59, 999).toISOString() };
  it("shows month and day inside one year", () => {
    expect(dateLabel(new Date(2026, 8, 14, 9).toISOString(), sameYear)).toBe("9/14");
    expect(dateLabel("2026-09-14", sameYear)).toBe("9/14");
  });
  it("adds the year when the range spans two years", () => {
    expect(dateLabel(new Date(2026, 0, 2, 9).toISOString(), twoYears)).toBe("2026/1/2");
  });
});

describe("exportFileName", () => {
  it("names the file after the pet and the range, replacing characters a file name cannot hold", () => {
    const range = { from: new Date(2026, 8, 3).toISOString(), to: new Date(2026, 9, 2, 23, 59, 59, 999).toISOString() };
    expect(exportFileName("小黑", range)).toBe("小黑-報告-20260903_20261002.png");
    expect(exportFileName("a/b:c", range)).toBe("a_b_c-報告-20260903_20261002.png");
  });
});
