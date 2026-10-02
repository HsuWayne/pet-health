import { describe, expect, it } from "vitest";
import {
  dayKey,
  dayRangeIso,
  durationText,
  fromDayKey,
  fromLocalInputValue,
  isSameLocalDay,
  monthRangeIso,
  msUntilNextMidnight,
  nowIso,
  timeKey,
  timeLabel,
  yearRangeIso,
  toLocalInputValue,
} from "@/domain/time";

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

  it("converts between ISO and datetime-local input value", () => {
    const local = new Date(2026, 8, 17, 8, 5); // local 2026-09-17 08:05
    expect(toLocalInputValue(local.toISOString())).toBe("2026-09-17T08:05");
    expect(fromLocalInputValue("2026-09-17T08:05")).toBe(local.toISOString());
  });

  it("fromDayKey gives local midnight", () => {
    const d = fromDayKey("2026-09-17");
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 8, 17, 0]);
  });

  it("dayRangeIso covers the whole local day", () => {
    const { from, to } = dayRangeIso("2026-09-17");
    expect(from).toBe(new Date(2026, 8, 17, 0, 0, 0, 0).toISOString());
    expect(to).toBe(new Date(2026, 8, 17, 23, 59, 59, 999).toISOString());
  });

  it("durationText formats minutes and hours", () => {
    expect(durationText("2026-09-17T01:00:00.000Z", "2026-09-17T01:45:00.000Z")).toBe("45 分鐘");
    expect(durationText("2026-09-17T01:00:00.000Z", "2026-09-17T02:20:00.000Z")).toBe("1 小時 20 分");
    expect(durationText("2026-09-17T01:00:00.000Z", "2026-09-17T02:00:00.000Z")).toBe("1 小時");
    expect(durationText("2026-09-17T01:00:00.000Z", "2026-09-17T00:59:00.000Z")).toBe("");
  });

  it("timeLabel gives local HH:mm", () => {
    expect(timeLabel(new Date(2026, 8, 17, 8, 5).toISOString())).toBe("08:05");
  });

  it("timeKey gives local HH:mm of a Date", () => {
    expect(timeKey(new Date(2026, 8, 17, 8, 5))).toBe("08:05");
    expect(timeKey(new Date(2026, 8, 17, 23, 59, 59))).toBe("23:59");
  });

  it("msUntilNextMidnight counts down to local midnight, floored at 1s", () => {
    expect(msUntilNextMidnight(new Date(2026, 8, 23, 23, 59, 30))).toBe(30_000);
    expect(msUntilNextMidnight(new Date(2026, 8, 23, 0, 0, 0))).toBe(86_400_000);
    expect(msUntilNextMidnight(new Date(2026, 8, 23, 23, 59, 59, 900))).toBe(1000);
  });
});

describe("monthRangeIso / yearRangeIso", () => {
  it("covers the local month from its first millisecond to its last", () => {
    expect(monthRangeIso(2026, 10)).toEqual({ from: new Date(2026, 9, 1).toISOString(), to: new Date(2026, 9, 31, 23, 59, 59, 999).toISOString() });
    expect(monthRangeIso(2026, 2).to).toBe(new Date(2026, 1, 28, 23, 59, 59, 999).toISOString());
    expect(monthRangeIso(2028, 2).to).toBe(new Date(2028, 1, 29, 23, 59, 59, 999).toISOString());
    expect(monthRangeIso(2026, 12)).toEqual({ from: new Date(2026, 11, 1).toISOString(), to: new Date(2026, 11, 31, 23, 59, 59, 999).toISOString() });
  });
  it("covers the local year", () => {
    expect(yearRangeIso(2026)).toEqual({ from: new Date(2026, 0, 1).toISOString(), to: new Date(2026, 11, 31, 23, 59, 59, 999).toISOString() });
  });
});
