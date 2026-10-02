import { addDays, addMonths, addYears } from "date-fns";
import { z } from "zod";
import type { NewSchedule, Schedule, ScheduleRule, Weekday } from "@/data/types";
import { dayKey, fromDayKey } from "@/domain/time";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const dayOrEmpty = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "日期格式錯誤");
const time = z.string().regex(TIME, "請選時間");

/** Form choices. "yearly" is not a stored rule kind: it saves as monthly with everyMonths 12. */
export const RULE_KINDS = ["daily", "weekly", "monthly", "interval", "yearly", "once"] as const;
export type RuleKind = (typeof RULE_KINDS)[number];
export const RULE_KIND_LABEL: Record<RuleKind, string> = { daily: "每天", weekly: "每週", monthly: "每月", interval: "每 N 天/週/月", yearly: "每年", once: "單次" };

export const EVERY_UNITS = ["day", "week", "month"] as const;
export type EveryUnit = (typeof EVERY_UNITS)[number];
export const EVERY_UNIT_LABEL: Record<EveryUnit, string> = { day: "天", week: "週", month: "個月" };
const EVERY_MAX: Record<EveryUnit, number> = { day: 365, week: 52, month: 24 };

export const ALERT_OPTIONS = ["0", "10", "30", "60"] as const;
export type AlertOption = (typeof ALERT_OPTIONS)[number];
export const ALERT_LABEL: Record<AlertOption, string> = { "0": "不提前", "10": "10 分鐘前", "30": "30 分鐘前", "60": "1 小時前" };

export const scheduleFormSchema = z
  .object({
    petId: z.string().min(1, "請選寵物"),
    recordType: z.string().min(1, "請選型別"),
    title: z.string().trim().min(1, "請填標題").max(40, "最多 40 字"),
    kind: z.enum(RULE_KINDS),
    times: z.array(z.object({ value: time })).min(1, "至少一個時段").max(6, "最多 6 個時段"),
    weekdays: z.array(z.string()),
    time,
    dayOfMonth: z.int({ error: "請填 1 到 31" }).min(1, "請填 1 到 31").max(31, "請填 1 到 31"),
    everyN: z.int({ error: "請填 1 到 365" }).min(1, "請填 1 到 365").max(365, "請填 1 到 365"),
    everyUnit: z.enum(EVERY_UNITS),
    onceDate: dayOrEmpty,
    startDate: z.string().regex(DAY, "請選起始日"),
    endDate: dayOrEmpty,
    alert: z.enum(ALERT_OPTIONS),
    active: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "weekly" && v.weekdays.length === 0) ctx.addIssue({ code: "custom", path: ["weekdays"], message: "至少選一天" });
    if (v.kind === "interval" && v.everyN > EVERY_MAX[v.everyUnit]) ctx.addIssue({ code: "custom", path: ["everyN"], message: `請填 1 到 ${EVERY_MAX[v.everyUnit]}` });
    if (v.kind === "once" && !v.onceDate) ctx.addIssue({ code: "custom", path: ["onceDate"], message: "請選日期" });
    if (v.kind !== "once" && v.endDate && v.endDate < v.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "結束日要晚於起始日" });
  });
export type ScheduleFormValues = z.infer<typeof scheduleFormSchema>;

/** Every kind's fields carry a valid default so switching kinds never leaves stale errors. */
export const EMPTY_SCHEDULE_FORM: ScheduleFormValues = {
  petId: "",
  recordType: "",
  title: "",
  kind: "daily",
  times: [{ value: "08:00" }],
  weekdays: [],
  time: "09:00",
  dayOfMonth: 1,
  everyN: 30,
  everyUnit: "day",
  onceDate: "",
  startDate: "",
  endDate: "",
  alert: "0",
  active: true,
};

/** Every-N-months and yearly rules repeat on the start date's day of month. */
function startDay(v: ScheduleFormValues): number {
  return Number(v.startDate.slice(8, 10));
}

function ruleFromForm(v: ScheduleFormValues): ScheduleRule {
  switch (v.kind) {
    case "daily":
      return { kind: "daily", times: [...new Set(v.times.map((t) => t.value))].sort() };
    case "weekly":
      return { kind: "weekly", weekdays: [...new Set(v.weekdays.map(Number))].sort((a, b) => a - b) as Weekday[], time: v.time };
    case "monthly":
      return { kind: "monthly", dayOfMonth: v.dayOfMonth, time: v.time };
    case "interval":
      if (v.everyUnit === "month") {
        return v.everyN === 1 ? { kind: "monthly", dayOfMonth: startDay(v), time: v.time } : { kind: "monthly", dayOfMonth: startDay(v), time: v.time, everyMonths: v.everyN };
      }
      return { kind: "interval", everyDays: v.everyUnit === "week" ? v.everyN * 7 : v.everyN, time: v.time };
    case "yearly":
      return { kind: "monthly", dayOfMonth: startDay(v), time: v.time, everyMonths: 12 };
    case "once":
      return { kind: "once", date: v.onceDate, time: v.time };
  }
}

function alertOption(minutes: number): AlertOption {
  const s = String(minutes);
  return (ALERT_OPTIONS as readonly string[]).includes(s) ? (s as AlertOption) : "0";
}

/** How a stored rule is shown: which form kind, and the every-N number and unit. */
function everyFromRule(r: ScheduleRule): { kind: RuleKind; everyN: number; everyUnit: EveryUnit } {
  const fallback = { everyN: EMPTY_SCHEDULE_FORM.everyN, everyUnit: EMPTY_SCHEDULE_FORM.everyUnit };
  if (r.kind === "interval") {
    return r.everyDays % 7 === 0 ? { kind: "interval", everyN: r.everyDays / 7, everyUnit: "week" } : { kind: "interval", everyN: r.everyDays, everyUnit: "day" };
  }
  if (r.kind === "monthly" && r.everyMonths) {
    return r.everyMonths === 12 ? { kind: "yearly", ...fallback } : { kind: "interval", everyN: r.everyMonths, everyUnit: "month" };
  }
  return { kind: r.kind, ...fallback };
}

export function toFormValues(s: Schedule): ScheduleFormValues {
  const r = s.rule;
  return {
    ...EMPTY_SCHEDULE_FORM,
    petId: s.petId,
    recordType: s.recordType,
    title: s.title,
    ...everyFromRule(r),
    times: r.kind === "daily" ? r.times.map((value) => ({ value })) : EMPTY_SCHEDULE_FORM.times,
    weekdays: r.kind === "weekly" ? r.weekdays.map(String) : [],
    time: r.kind === "daily" ? EMPTY_SCHEDULE_FORM.time : r.time,
    dayOfMonth: r.kind === "monthly" ? r.dayOfMonth : EMPTY_SCHEDULE_FORM.dayOfMonth,
    onceDate: r.kind === "once" ? r.date : "",
    startDate: s.startDate,
    endDate: s.endDate ?? "",
    alert: alertOption(s.alertMinutesBefore),
    active: s.active,
  };
}

/**
 * Start date for a reminder created from a record made on `from`: one period later, so the first
 * reminder is the next time the thing is due. Kinds that carry their own day (daily, weekly,
 * monthly, once) start the day after the record.
 */
export function suggestedStartDate(from: string, v: Pick<ScheduleFormValues, "kind" | "everyUnit" | "everyN">): string {
  const day = fromDayKey(from);
  if (v.kind === "yearly") return dayKey(addYears(day, 1));
  if (v.kind === "interval") {
    if (v.everyUnit === "month") return dayKey(addMonths(day, v.everyN));
    return dayKey(addDays(day, v.everyUnit === "week" ? v.everyN * 7 : v.everyN));
  }
  return dayKey(addDays(day, 1));
}

/**
 * Form values for the reminder offered after a record is saved. `from` is the record's local day.
 * Returns null when `from` is not a real date (it comes from the URL).
 */
export function suggestedScheduleForm(input: { petId: string; recordType: string; title: string; repeat: "monthly" | "yearly"; from: string }): ScheduleFormValues | null {
  if (!DAY.test(input.from)) return null;
  const day = fromDayKey(input.from);
  if (dayKey(day) !== input.from) return null; // e.g. 2026-02-31 rolls over to March
  const base = { ...EMPTY_SCHEDULE_FORM, petId: input.petId, recordType: input.recordType, title: input.title };
  const values: ScheduleFormValues = input.repeat === "monthly" ? { ...base, kind: "monthly", dayOfMonth: day.getDate() } : { ...base, kind: "yearly" };
  return { ...values, startDate: suggestedStartDate(input.from, values) };
}

/** A once schedule runs on its own date only: startDate = that date, no endDate. */
export function toNewSchedule(v: ScheduleFormValues, template?: Record<string, unknown>): NewSchedule {
  const once = v.kind === "once";
  const s: NewSchedule = {
    petId: v.petId,
    recordType: v.recordType,
    title: v.title.trim(),
    rule: ruleFromForm(v),
    alertMinutesBefore: Number(v.alert),
    active: v.active,
    startDate: once ? v.onceDate : v.startDate,
  };
  if (!once && v.endDate) s.endDate = v.endDate;
  if (template) s.payloadTemplate = template;
  return s;
}

/** Edit patch: cleared optionals are present as undefined so Dexie's update removes them. */
export function toSchedulePatch(v: ScheduleFormValues, template?: Record<string, unknown>): Partial<NewSchedule> {
  const s = toNewSchedule(v, template);
  return { ...s, endDate: s.endDate, payloadTemplate: template };
}
