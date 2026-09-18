import { describe, expect, it } from "vitest";
import { dayKey, isSameLocalDay, nowIso } from "@/domain/time";

describe("time", () => {
  it("nowIso returns ISO 8601 with Z", () => {
    expect(nowIso()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it("dayKey uses local date parts", () => {
    const d = new Date(2026, 8, 17, 23, 30); // local 2026-09-17 23:30
    expect(dayKey(d)).toBe("2026-09-17");
    expect(dayKey(d.toISOString())).toBe("2026-09-17");
  });

  it("dayKey pads month and day", () => {
    expect(dayKey(new Date(2026, 0, 5))).toBe("2026-01-05");
  });

  it("isSameLocalDay compares by local day", () => {
    const a = new Date(2026, 8, 17, 0, 10);
    const b = new Date(2026, 8, 17, 23, 50);
    const c = new Date(2026, 8, 18, 0, 1);
    expect(isSameLocalDay(a, b)).toBe(true);
    expect(isSameLocalDay(b, c)).toBe(false);
  });
});
