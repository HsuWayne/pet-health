import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { categoryDots, dayHeading, groupByDay, monthGrid, monthRange, monthTitle, shiftMonth } from "@/domain/calendar";

function rec(occurredAt: string, type: string): PetRecord {
  return { id: occurredAt + type, petId: "p", type, occurredAt, photoIds: [], payload: {}, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}

describe("calendar domain", () => {
  it("monthGrid has 42 cells starting on Sunday", () => {
    const cells = monthGrid(2026, 9); // 2026-09-01 is a Tuesday
    expect(cells).toHaveLength(42);
    expect(cells[0]).toEqual({ key: "2026-08-30", day: 30, inMonth: false });
    expect(cells[2]).toEqual({ key: "2026-09-01", day: 1, inMonth: true });
    expect(cells[41].key).toBe("2026-10-10");
    expect(cells.filter((c) => c.inMonth)).toHaveLength(30);
  });

  it("monthRange covers the grid, shiftMonth wraps years, monthTitle formats", () => {
    const { from, to } = monthRange(2026, 9);
    expect(from).toBe(new Date(2026, 7, 30).toISOString());
    expect(to).toBe(new Date(2026, 9, 10, 23, 59, 59, 999).toISOString());
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(monthTitle(2026, 9)).toBe("2026 年 9 月");
  });

  it("groupByDay keys by local day and keeps order", () => {
    const a = rec(new Date(2026, 8, 17, 8).toISOString(), "water");
    const b = rec(new Date(2026, 8, 17, 20).toISOString(), "poop");
    const c = rec(new Date(2026, 8, 16, 9).toISOString(), "water");
    const g = groupByDay([b, a, c]);
    expect([...g.keys()]).toEqual(["2026-09-17", "2026-09-16"]);
    expect(g.get("2026-09-17")).toEqual([b, a]);
  });

  it("categoryDots dedupes categories per day and caps the count", () => {
    const day = new Date(2026, 8, 17, 8).toISOString();
    const cat = (t: string) => ({ water: "feeding", feeding: "feeding", poop: "health", skin: "health", medication: "medical", outing: "activity", litter_clean: "grooming" })[t] as never;
    const dots = categoryDots([rec(day, "water"), rec(day, "feeding"), rec(day, "poop"), rec(day, "medication"), rec(day, "outing"), rec(day, "litter_clean"), rec(day, "ghost")], cat, 4);
    expect(dots.get("2026-09-17")).toEqual(["feeding", "health", "medical", "activity"]);
  });

  it("dayHeading marks today and yesterday", () => {
    const today = new Date(2026, 8, 17);
    expect(dayHeading("2026-09-17", today)).toBe("今天 · 9月17日 週四");
    expect(dayHeading("2026-09-16", today)).toBe("昨天 · 9月16日 週三");
    expect(dayHeading("2026-09-01", today)).toBe("9月1日 週二");
  });
});
