import { describe, expect, it } from "vitest";
import type { Schedule } from "@/data/types";
import { EMPTY_SCHEDULE_FORM, type ScheduleFormValues, scheduleFormSchema, suggestedScheduleForm, suggestedStartDate, toFormValues, toNewSchedule, toSchedulePatch } from "./scheduleForm";

const base: ScheduleFormValues = { ...EMPTY_SCHEDULE_FORM, petId: "p1", recordType: "medication", title: " 心絲蟲藥 ", startDate: "2026-09-23" };
const messages = (v: unknown) => {
  const r = scheduleFormSchema.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};

describe("scheduleFormSchema", () => {
  it("accepts the daily default", () => {
    expect(messages(base)).toEqual([]);
  });
  it("weekly needs a weekday, once needs a date", () => {
    expect(messages({ ...base, kind: "weekly", weekdays: [] })).toEqual(["weekdays: 至少選一天"]);
    expect(messages({ ...base, kind: "once", onceDate: "" })).toEqual(["onceDate: 請選日期"]);
  });
  it("endDate must not precede startDate, except for once", () => {
    expect(messages({ ...base, endDate: "2026-09-22" })).toEqual(["endDate: 結束日要晚於起始日"]);
    expect(messages({ ...base, kind: "once", onceDate: "2026-10-01", endDate: "2026-09-22" })).toEqual([]);
  });
  it("bounds numbers and time format", () => {
    expect(messages({ ...base, kind: "monthly", dayOfMonth: 32 })).toEqual(["dayOfMonth: 請填 1 到 31"]);
    expect(messages({ ...base, kind: "interval", everyN: undefined })).toEqual(["everyN: 請填 1 到 365"]);
    expect(messages({ ...base, times: [{ value: "8:00" }] })).toEqual(["times.0.value: 請選時間"]);
    expect(messages({ ...base, times: [] })).toEqual(["times: 至少一個時段"]);
  });
  it("caps every-N by its unit, only for the interval kind", () => {
    expect(messages({ ...base, kind: "interval", everyUnit: "week", everyN: 53 })).toEqual(["everyN: 請填 1 到 52"]);
    expect(messages({ ...base, kind: "interval", everyUnit: "week", everyN: 52 })).toEqual([]);
    expect(messages({ ...base, kind: "interval", everyUnit: "month", everyN: 25 })).toEqual(["everyN: 請填 1 到 24"]);
    expect(messages({ ...base, kind: "interval", everyUnit: "month", everyN: 24 })).toEqual([]);
    expect(messages({ ...base, kind: "daily", everyUnit: "month", everyN: 30 })).toEqual([]);
  });
});

describe("toNewSchedule / toSchedulePatch", () => {
  it("daily: trims the title, dedupes and sorts times, omits empty optionals", () => {
    const s = toNewSchedule({ ...base, times: [{ value: "18:00" }, { value: "08:00" }, { value: "08:00" }] });
    expect(s).toEqual({ petId: "p1", recordType: "medication", title: "心絲蟲藥", rule: { kind: "daily", times: ["08:00", "18:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-23" });
    expect(s).not.toHaveProperty("endDate");
    expect(s).not.toHaveProperty("payloadTemplate");
  });
  it("weekly: numeric sorted weekdays; alert and endDate and template carried", () => {
    const s = toNewSchedule({ ...base, kind: "weekly", weekdays: ["4", "1"], time: "20:00", endDate: "2026-12-31", alert: "30" }, { name: "x" });
    expect(s.rule).toEqual({ kind: "weekly", weekdays: [1, 4], time: "20:00" });
    expect(s.alertMinutesBefore).toBe(30);
    expect(s.endDate).toBe("2026-12-31");
    expect(s.payloadTemplate).toEqual({ name: "x" });
  });
  it("once: startDate is the date itself, no endDate", () => {
    const s = toNewSchedule({ ...base, kind: "once", onceDate: "2026-10-03", time: "10:30", endDate: "2026-12-31" });
    expect(s.rule).toEqual({ kind: "once", date: "2026-10-03", time: "10:30" });
    expect(s.startDate).toBe("2026-10-03");
    expect(s).not.toHaveProperty("endDate");
  });
  it("patch lists cleared optionals as undefined so Dexie removes them", () => {
    const p = toSchedulePatch(base);
    expect(p).toHaveProperty("endDate", undefined);
    expect(p).toHaveProperty("payloadTemplate", undefined);
  });
  it("interval: days, weeks and months map to stored rules", () => {
    const v: ScheduleFormValues = { ...base, kind: "interval", time: "09:00", startDate: "2026-10-15" };
    expect(toNewSchedule({ ...v, everyUnit: "day", everyN: 10 }).rule).toEqual({ kind: "interval", everyDays: 10, time: "09:00" });
    expect(toNewSchedule({ ...v, everyUnit: "week", everyN: 2 }).rule).toEqual({ kind: "interval", everyDays: 14, time: "09:00" });
    expect(toNewSchedule({ ...v, everyUnit: "month", everyN: 3 }).rule).toEqual({ kind: "monthly", dayOfMonth: 15, time: "09:00", everyMonths: 3 });
    const everyMonth = toNewSchedule({ ...v, everyUnit: "month", everyN: 1 }).rule;
    expect(everyMonth).toEqual({ kind: "monthly", dayOfMonth: 15, time: "09:00" });
    expect(everyMonth).not.toHaveProperty("everyMonths");
  });
  it("yearly: stored as every 12 months on the start date's day", () => {
    const s = toNewSchedule({ ...base, kind: "yearly", time: "09:00", startDate: "2027-10-02" });
    expect(s.rule).toEqual({ kind: "monthly", dayOfMonth: 2, time: "09:00", everyMonths: 12 });
    expect(s.startDate).toBe("2027-10-02");
  });
});

describe("toFormValues", () => {
  it("round-trips a weekly schedule and falls back for an unknown alert value", () => {
    const s: Schedule = { id: "s", petId: "p1", recordType: "medication", title: "藥", rule: { kind: "weekly", weekdays: [1, 4], time: "20:00" }, alertMinutesBefore: 15, active: false, startDate: "2026-09-01", endDate: "2026-12-31", createdAt: "", updatedAt: "", dirty: 0 };
    const v = toFormValues(s);
    expect(v.kind).toBe("weekly");
    expect(v.weekdays).toEqual(["1", "4"]);
    expect(v.time).toBe("20:00");
    expect(v.alert).toBe("0");
    expect(v.active).toBe(false);
    expect(v.endDate).toBe("2026-12-31");
    expect(toNewSchedule({ ...v, alert: "10" }).rule).toEqual(s.rule);
  });

  const stored = (rule: Schedule["rule"], startDate: string): Schedule => ({ id: "s", petId: "p1", recordType: "medication", title: "藥", rule, alertMinutesBefore: 0, active: true, startDate, createdAt: "", updatedAt: "", dirty: 0 });

  it("shows a multiple of 7 days as weeks and saves it back unchanged", () => {
    const s = stored({ kind: "interval", everyDays: 14, time: "09:00" }, "2026-10-01");
    const v = toFormValues(s);
    expect([v.kind, v.everyUnit, v.everyN]).toEqual(["interval", "week", 2]);
    expect(toNewSchedule(v).rule).toEqual(s.rule);
  });
  it("keeps other day counts as days", () => {
    const s = stored({ kind: "interval", everyDays: 30, time: "09:00" }, "2026-10-01");
    const v = toFormValues(s);
    expect([v.kind, v.everyUnit, v.everyN]).toEqual(["interval", "day", 30]);
    expect(toNewSchedule(v).rule).toEqual(s.rule);
  });
  it("shows everyMonths as every N months, 12 as yearly, and round-trips both", () => {
    const quarterly = stored({ kind: "monthly", dayOfMonth: 15, time: "09:00", everyMonths: 3 }, "2026-10-15");
    const q = toFormValues(quarterly);
    expect([q.kind, q.everyUnit, q.everyN]).toEqual(["interval", "month", 3]);
    expect(toNewSchedule(q).rule).toEqual(quarterly.rule);
    const yearly = stored({ kind: "monthly", dayOfMonth: 2, time: "09:00", everyMonths: 12 }, "2027-10-02");
    const y = toFormValues(yearly);
    expect(y.kind).toBe("yearly");
    expect(toNewSchedule(y).rule).toEqual(yearly.rule);
  });
  it("a plain monthly rule keeps its own day of month", () => {
    const s = stored({ kind: "monthly", dayOfMonth: 31, time: "09:00" }, "2026-09-01");
    const v = toFormValues(s);
    expect([v.kind, v.dayOfMonth]).toEqual(["monthly", 31]);
    expect(toNewSchedule(v).rule).toEqual(s.rule);
  });
});

describe("suggestedScheduleForm", () => {
  const input = { petId: "p1", recordType: "deworming", title: "驅蟲" };

  it("monthly: same day of month, starting the day after the record", () => {
    const v = suggestedScheduleForm({ ...input, repeat: "monthly", from: "2026-10-02" });
    expect(v).toMatchObject({ petId: "p1", recordType: "deworming", title: "驅蟲", kind: "monthly", dayOfMonth: 2, startDate: "2026-10-03", time: "09:00" });
    expect(toNewSchedule(v!).rule).toEqual({ kind: "monthly", dayOfMonth: 2, time: "09:00" });
    expect(suggestedScheduleForm({ ...input, repeat: "monthly", from: "2026-01-31" })).toMatchObject({ dayOfMonth: 31, startDate: "2026-02-01" });
  });

  it("yearly: first reminder one year after the record", () => {
    const v = suggestedScheduleForm({ ...input, repeat: "yearly", from: "2026-10-02" });
    expect(v).toMatchObject({ kind: "yearly", startDate: "2027-10-02" });
    expect(toNewSchedule(v!).rule).toEqual({ kind: "monthly", dayOfMonth: 2, time: "09:00", everyMonths: 12 });
    expect(suggestedScheduleForm({ ...input, repeat: "yearly", from: "2028-02-29" })).toMatchObject({ startDate: "2029-02-28" });
  });

  it("returns null for a date that is not real", () => {
    expect(suggestedScheduleForm({ ...input, repeat: "monthly", from: "" })).toBeNull();
    expect(suggestedScheduleForm({ ...input, repeat: "monthly", from: "abc" })).toBeNull();
    expect(suggestedScheduleForm({ ...input, repeat: "yearly", from: "2026-02-31" })).toBeNull();
  });
});

describe("suggestedStartDate", () => {
  it("puts the first reminder one period after the record", () => {
    expect(suggestedStartDate("2026-10-02", { kind: "monthly", everyUnit: "day", everyN: 30 })).toBe("2026-10-03");
    expect(suggestedStartDate("2026-10-02", { kind: "interval", everyUnit: "month", everyN: 3 })).toBe("2027-01-02");
    expect(suggestedStartDate("2026-11-30", { kind: "interval", everyUnit: "month", everyN: 3 })).toBe("2027-02-28");
    expect(suggestedStartDate("2026-10-02", { kind: "interval", everyUnit: "week", everyN: 2 })).toBe("2026-10-16");
    expect(suggestedStartDate("2026-10-02", { kind: "interval", everyUnit: "day", everyN: 10 })).toBe("2026-10-12");
    expect(suggestedStartDate("2026-10-02", { kind: "yearly", everyUnit: "day", everyN: 30 })).toBe("2027-10-02");
    expect(suggestedStartDate("2026-10-02", { kind: "daily", everyUnit: "day", everyN: 30 })).toBe("2026-10-03");
  });

  it("a monthly suggestion switched to every 3 months first fires three months after the record, on the same day", () => {
    const v = suggestedScheduleForm({ petId: "p1", recordType: "deworming", title: "驅蟲", repeat: "monthly", from: "2026-10-02" })!;
    const switched = { ...v, kind: "interval" as const, everyUnit: "month" as const, everyN: 3 };
    const s = toNewSchedule({ ...switched, startDate: suggestedStartDate("2026-10-02", switched) });
    expect(s.startDate).toBe("2027-01-02");
    expect(s.rule).toEqual({ kind: "monthly", dayOfMonth: 2, time: "09:00", everyMonths: 3 });
  });
});
