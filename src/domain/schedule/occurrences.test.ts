import { describe, expect, it } from "vitest";
import type { Schedule, ScheduleRule } from "@/data/types";
import { firstMonthly, occurrenceIso, occurrenceKey, occurrencesOn, scheduleEnded } from "@/domain/schedule/occurrences";
import { dayKey, timeLabel } from "@/domain/time";

function sched(rule: ScheduleRule, extra: Partial<Schedule> = {}): Schedule {
  return { id: "s1", petId: "p1", recordType: "medication", title: "藥", rule, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", createdAt: "", updatedAt: "", dirty: 0, ...extra };
}

describe("occurrencesOn", () => {
  it("daily returns every time, sorted and deduped", () => {
    expect(occurrencesOn(sched({ kind: "daily", times: ["18:00", "08:00", "08:00"] }), "2026-09-23")).toEqual(["08:00", "18:00"]);
  });

  it("weekly matches the weekday only", () => {
    const s = sched({ kind: "weekly", weekdays: [1, 4], time: "20:00" });
    expect(occurrencesOn(s, "2026-09-23")).toEqual([]); // Wed
    expect(occurrencesOn(s, "2026-09-24")).toEqual(["20:00"]); // Thu
    expect(occurrencesOn(s, "2026-09-28")).toEqual(["20:00"]); // Mon
  });

  it("monthly clamps to the last day of shorter months", () => {
    const s = sched({ kind: "monthly", dayOfMonth: 31, time: "09:00" });
    expect(occurrencesOn(s, "2026-09-30")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2026-09-29")).toEqual([]);
    expect(occurrencesOn(s, "2026-10-31")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2027-02-28")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2028-02-29")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2028-02-28")).toEqual([]);
    expect(occurrencesOn(sched({ kind: "monthly", dayOfMonth: 15, time: "09:00" }), "2026-09-15")).toEqual(["09:00"]);
  });

  it("monthly with everyMonths fires every N months from the first occurrence", () => {
    const s = sched({ kind: "monthly", dayOfMonth: 15, time: "09:00", everyMonths: 3 }, { startDate: "2026-10-02" });
    expect(occurrencesOn(s, "2026-10-15")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2026-11-15")).toEqual([]);
    expect(occurrencesOn(s, "2026-12-15")).toEqual([]);
    expect(occurrencesOn(s, "2027-01-15")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2027-01-14")).toEqual([]);
  });

  it("everyMonths counts from the next month when startDate is past the day", () => {
    const s = sched({ kind: "monthly", dayOfMonth: 15, time: "09:00", everyMonths: 2 }, { startDate: "2026-10-20" });
    expect(occurrencesOn(s, "2026-11-15")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2026-12-15")).toEqual([]);
    expect(occurrencesOn(s, "2027-01-15")).toEqual(["09:00"]);
  });

  it("everyMonths keeps the month-end clamp", () => {
    const s = sched({ kind: "monthly", dayOfMonth: 31, time: "09:00", everyMonths: 3 }, { startDate: "2026-11-30" });
    expect(occurrencesOn(s, "2026-11-30")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2026-12-31")).toEqual([]);
    expect(occurrencesOn(s, "2027-01-31")).toEqual([]);
    expect(occurrencesOn(s, "2027-02-28")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2027-05-31")).toEqual(["09:00"]);
  });

  it("everyMonths 12 is yearly, Feb 29 falls on Feb 28 in common years", () => {
    const yearly = sched({ kind: "monthly", dayOfMonth: 2, time: "09:00", everyMonths: 12 }, { startDate: "2027-10-02", endDate: "2029-10-01" });
    expect(occurrencesOn(yearly, "2027-10-02")).toEqual(["09:00"]);
    expect(occurrencesOn(yearly, "2028-04-02")).toEqual([]);
    expect(occurrencesOn(yearly, "2028-10-02")).toEqual(["09:00"]);
    expect(occurrencesOn(yearly, "2029-10-02")).toEqual([]); // after endDate
    const leap = sched({ kind: "monthly", dayOfMonth: 29, time: "09:00", everyMonths: 12 }, { startDate: "2028-02-29" });
    expect(occurrencesOn(leap, "2029-02-28")).toEqual(["09:00"]);
    expect(occurrencesOn(leap, "2029-03-29")).toEqual([]);
  });

  it("interval counts from startDate", () => {
    const s = sched({ kind: "interval", everyDays: 30, time: "09:00" }, { startDate: "2026-09-23" });
    expect(occurrencesOn(s, "2026-09-22")).toEqual([]);
    expect(occurrencesOn(s, "2026-09-23")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2026-10-22")).toEqual([]);
    expect(occurrencesOn(s, "2026-10-23")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2026-10-24")).toEqual([]);
  });

  it("once matches its date only", () => {
    const s = sched({ kind: "once", date: "2026-10-03", time: "10:30" });
    expect(occurrencesOn(s, "2026-10-03")).toEqual(["10:30"]);
    expect(occurrencesOn(s, "2026-10-04")).toEqual([]);
  });

  it("respects startDate, endDate (inclusive) and active", () => {
    const daily: ScheduleRule = { kind: "daily", times: ["08:00"] };
    expect(occurrencesOn(sched(daily, { startDate: "2026-09-23" }), "2026-09-22")).toEqual([]);
    expect(occurrencesOn(sched(daily, { endDate: "2026-09-25" }), "2026-09-25")).toEqual(["08:00"]);
    expect(occurrencesOn(sched(daily, { endDate: "2026-09-25" }), "2026-09-26")).toEqual([]);
    expect(occurrencesOn(sched(daily, { active: false }), "2026-09-23")).toEqual([]);
  });
});

describe("occurrenceKey / occurrenceIso", () => {
  it("builds the key in the fixed format", () => {
    expect(occurrenceKey("s1", "2026-09-23", "08:00")).toBe("s1:2026-09-23:08:00");
  });
  it("round-trips local wall-clock time", () => {
    const iso = occurrenceIso("2026-09-23", "08:05");
    expect(dayKey(iso)).toBe("2026-09-23");
    expect(timeLabel(iso)).toBe("08:05");
  });
});

describe("firstMonthly", () => {
  it("returns the first matching day on or after startDate, clamped to the month end", () => {
    expect(firstMonthly("2026-10-02", 15)).toBe("2026-10-15");
    expect(firstMonthly("2026-10-15", 15)).toBe("2026-10-15");
    expect(firstMonthly("2026-10-20", 15)).toBe("2026-11-15");
    expect(firstMonthly("2026-11-30", 31)).toBe("2026-11-30");
  });
});

describe("scheduleEnded", () => {
  it("is true once the end date or a one-off date has passed", () => {
    const daily: ScheduleRule = { kind: "daily", times: ["08:00"] };
    expect(scheduleEnded(sched(daily), "2026-10-02")).toBe(false);
    expect(scheduleEnded(sched(daily, { endDate: "2026-10-01" }), "2026-10-02")).toBe(true);
    expect(scheduleEnded(sched(daily, { endDate: "2026-10-02" }), "2026-10-02")).toBe(false);
    expect(scheduleEnded(sched({ kind: "once", date: "2026-10-01", time: "09:00" }), "2026-10-02")).toBe(true);
    expect(scheduleEnded(sched({ kind: "once", date: "2026-10-02", time: "09:00" }), "2026-10-02")).toBe(false);
  });
});
