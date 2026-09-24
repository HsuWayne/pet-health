import { describe, expect, it } from "vitest";
import type { Schedule } from "@/data/types";
import { EMPTY_SCHEDULE_FORM, type ScheduleFormValues, scheduleFormSchema, toFormValues, toNewSchedule, toSchedulePatch } from "./scheduleForm";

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
    expect(messages({ ...base, kind: "interval", everyDays: undefined })).toEqual(["everyDays: 請填 1 到 365"]);
    expect(messages({ ...base, times: [{ value: "8:00" }] })).toEqual(["times.0.value: 請選時間"]);
    expect(messages({ ...base, times: [] })).toEqual(["times: 至少一個時段"]);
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
});
