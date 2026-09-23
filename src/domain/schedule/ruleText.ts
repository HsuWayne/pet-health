import type { ScheduleRule } from "@/data/types";

export const WEEKDAY_LABEL = ["日", "一", "二", "三", "四", "五", "六"];

/** One-line Chinese summary of a rule for lists. */
export function ruleText(rule: ScheduleRule): string {
  switch (rule.kind) {
    case "daily":
      return `每天 ${[...rule.times].sort().join("、")}`;
    case "weekly":
      return `每週${[...rule.weekdays].sort((a, b) => a - b).map((d) => WEEKDAY_LABEL[d]).join("、")} ${rule.time}`;
    case "monthly":
      return `每月 ${rule.dayOfMonth} 日 ${rule.time}`;
    case "interval":
      return `每 ${rule.everyDays} 天 ${rule.time}`;
    case "once":
      return `${rule.date} ${rule.time}`;
  }
}
