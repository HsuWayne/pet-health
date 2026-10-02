import { describe, expect, it } from "vitest";
import type { Pet, Schedule } from "@/data/types";
import { buildIcs, escapeText, foldLine, icsFileName } from "@/domain/ics/buildIcs";

const now = new Date("2026-09-23T01:02:03.000Z");
const pet: Pet = { id: "p1", name: "小黑", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: "", updatedAt: "", dirty: 0 };
const sched = (extra: Partial<Schedule>): Schedule => ({
  id: "s1", petId: "p1", recordType: "medication", title: "心絲蟲藥", rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", createdAt: "", updatedAt: "", dirty: 0, ...extra,
});
const lines = (ics: string) => ics.split("\r\n");
const events = (ics: string) => ics.split("BEGIN:VEVENT").slice(1);

describe("buildIcs", () => {
  it("wraps events in a calendar with CRLF line ends", () => {
    const ics = buildIcs({ schedules: [], pets: [], now });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//pet-health//zh-TW\r\nCALSCALE:GREGORIAN\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(icsFileName(new Date(2026, 8, 23, 9))).toBe("pet-health-2026-09-23.ics");
  });

  it("names the calendar when asked, escaping the text", () => {
    expect(buildIcs({ schedules: [], pets: [], now })).not.toContain("X-WR-CALNAME");
    expect(buildIcs({ schedules: [], pets: [], now, calendarName: "小黑 提醒; 家" })).toContain("CALSCALE:GREGORIAN\r\nX-WR-CALNAME:小黑 提醒\\; 家\r\n");
  });

  it("daily: one VEVENT per time with an alarm", () => {
    const ics = buildIcs({ schedules: [sched({ rule: { kind: "daily", times: ["18:00", "08:00"] }, alertMinutesBefore: 10 })], pets: [pet], now });
    const ev = events(ics);
    expect(ev).toHaveLength(2);
    expect(ev[0]).toContain("UID:s1-0@pet-health\r\n");
    expect(ev[0]).toContain("DTSTAMP:20260923T010203Z\r\n");
    expect(ev[0]).toContain("DTSTART:20260901T080000\r\n");
    expect(ev[0]).toContain("DURATION:PT15M\r\n");
    expect(ev[0]).toContain("SUMMARY:小黑:心絲蟲藥\r\n");
    expect(ev[0]).toContain("DESCRIPTION:打開寵物健康記錄打勾完成\r\n");
    expect(ev[0]).toContain("RRULE:FREQ=DAILY\r\n");
    expect(ev[0]).toContain("BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:小黑:心絲蟲藥\r\nTRIGGER:-PT10M\r\nEND:VALARM\r\n");
    expect(ev[1]).toContain("UID:s1-1@pet-health\r\n");
    expect(ev[1]).toContain("DTSTART:20260901T180000\r\n");
  });

  it("weekly: first matching weekday on or after startDate, BYDAY codes", () => {
    const ics = buildIcs({ schedules: [sched({ rule: { kind: "weekly", weekdays: [4, 1], time: "20:00" }, startDate: "2026-09-23" })], pets: [pet], now });
    expect(ics).toContain("UID:s1@pet-health\r\n");
    expect(ics).toContain("DTSTART:20260924T200000\r\n");
    expect(ics).toContain("RRULE:FREQ=WEEKLY;BYDAY=MO,TH\r\n");
    // alertMinutesBefore 0 = alarm at the event time, never a silent event
    expect(ics).toContain("BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:小黑:心絲蟲藥\r\nTRIGGER:-PT0M\r\nEND:VALARM\r\n");
  });

  it("monthly with everyMonths adds INTERVAL and keeps the clamp expression", () => {
    const a = buildIcs({ schedules: [sched({ rule: { kind: "monthly", dayOfMonth: 15, time: "09:00", everyMonths: 3 }, startDate: "2026-10-02" })], pets: [pet], now });
    expect(a).toContain("DTSTART:20261015T090000\r\n");
    expect(a).toContain("RRULE:FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=15\r\n");
    const b = buildIcs({ schedules: [sched({ rule: { kind: "monthly", dayOfMonth: 31, time: "09:00", everyMonths: 12 }, startDate: "2026-11-30", endDate: "2028-12-31" })], pets: [pet], now });
    expect(b).toContain("DTSTART:20261130T090000\r\n");
    // 79 octets: the line is folded, so unfold before matching.
    expect(b.replace(/\r\n /g, "")).toContain("RRULE:FREQ=MONTHLY;INTERVAL=12;BYMONTHDAY=31,-1;BYSETPOS=1;UNTIL=20281231T235959\r\n");
  });

  it("monthly: plain BYMONTHDAY up to 28, clamp expression above", () => {
    const a = buildIcs({ schedules: [sched({ rule: { kind: "monthly", dayOfMonth: 15, time: "09:00" }, startDate: "2026-09-23" })], pets: [pet], now });
    expect(a).toContain("DTSTART:20261015T090000\r\n");
    expect(a).toContain("RRULE:FREQ=MONTHLY;BYMONTHDAY=15\r\n");
    const b = buildIcs({ schedules: [sched({ rule: { kind: "monthly", dayOfMonth: 31, time: "09:00" }, startDate: "2026-09-23" })], pets: [pet], now });
    expect(b).toContain("DTSTART:20260930T090000\r\n");
    expect(b).toContain("RRULE:FREQ=MONTHLY;BYMONTHDAY=31,-1;BYSETPOS=1\r\n");
  });

  it("interval and once", () => {
    const a = buildIcs({ schedules: [sched({ rule: { kind: "interval", everyDays: 30, time: "09:00" }, startDate: "2026-09-23", endDate: "2026-12-31" })], pets: [pet], now });
    expect(a).toContain("DTSTART:20260923T090000\r\n");
    expect(a).toContain("RRULE:FREQ=DAILY;INTERVAL=30;UNTIL=20261231T235959\r\n");
    const b = buildIcs({ schedules: [sched({ rule: { kind: "once", date: "2026-10-03", time: "10:30" } })], pets: [pet], now });
    expect(b).toContain("DTSTART:20261003T103000\r\n");
    expect(b).not.toContain("RRULE");
    const outside = buildIcs({ schedules: [sched({ rule: { kind: "once", date: "2026-08-01", time: "10:30" } })], pets: [pet], now });
    expect(events(outside)).toHaveLength(0);
  });

  it("skips a schedule whose first occurrence falls after endDate", () => {
    const weekly = buildIcs({
      schedules: [sched({ rule: { kind: "weekly", weekdays: [1], time: "20:00" }, startDate: "2026-09-23", endDate: "2026-09-25" })],
      pets: [pet],
      now,
    });
    expect(events(weekly)).toHaveLength(0);
    const monthly = buildIcs({
      schedules: [sched({ rule: { kind: "monthly", dayOfMonth: 15, time: "09:00" }, startDate: "2026-09-23", endDate: "2026-10-10" })],
      pets: [pet],
      now,
    });
    expect(events(monthly)).toHaveLength(0);
    const daily = buildIcs({ schedules: [sched({ startDate: "2026-09-01", endDate: "2026-08-01" })], pets: [pet], now });
    expect(events(daily)).toHaveLength(0);
  });

  it("skips inactive schedules and schedules of pets not passed in", () => {
    const ics = buildIcs({ schedules: [sched({ active: false }), sched({ id: "s2", petId: "other" })], pets: [pet], now });
    expect(events(ics)).toHaveLength(0);
  });

  it("anniversaries: yearly all-day events with a 09:00 alarm, custom ones only when remind is on", () => {
    const p: Pet = { ...pet, birthday: "2024-02-10", homecomingDate: "2024-04-01", anniversaries: [{ id: "a1", name: "結紮日", icon: "Cake", date: "2025-05-05", remind: true }, { id: "a2", name: "無", icon: "Cake", date: "2025-06-06", remind: false }] };
    const ics = buildIcs({ schedules: [], pets: [p], now });
    const ev = events(ics);
    expect(ev).toHaveLength(3);
    expect(ev[0]).toContain("UID:p1-birthday@pet-health\r\n");
    expect(ev[0]).toContain("DTSTART;VALUE=DATE:20240210\r\n");
    expect(ev[0]).toContain("SUMMARY:小黑:生日\r\n");
    expect(ev[0]).toContain("RRULE:FREQ=YEARLY\r\n");
    expect(ev[0]).toContain("TRIGGER:PT9H\r\n");
    expect(ev[0]).not.toContain("DURATION");
    expect(ev[1]).toContain("UID:p1-homecoming@pet-health\r\n");
    expect(ev[1]).toContain("SUMMARY:小黑:到家紀念日\r\n");
    expect(ev[2]).toContain("UID:p1-anniv-a1@pet-health\r\n");
    expect(ev[2]).toContain("SUMMARY:小黑:結紮日\r\n");
  });

  it("escapes and folds text without splitting a multi-byte character", () => {
    expect(escapeText("a;b,c\\d\ne")).toBe("a\\;b\\,c\\\\d\\ne");
    const long = "心絲蟲藥每月一次不要忘記要在早上餵完飯之後給牠吃並且觀察有沒有嘔吐";
    const ics = buildIcs({ schedules: [sched({ title: `${long};x,y` })], pets: [pet], now });
    const physical = lines(ics);
    for (const l of physical) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain(`SUMMARY:小黑:${long}\\;x\\,y\r\n`);
    const folded = foldLine(`SUMMARY:${long}`);
    expect(folded.split("\r\n ").length).toBeGreaterThan(1);
    expect(folded.replace(/\r\n /g, "")).toBe(`SUMMARY:${long}`);
  });
});
