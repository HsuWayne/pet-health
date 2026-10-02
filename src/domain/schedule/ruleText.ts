import type { ScheduleRule } from "@/data/types";
import { fromDayKey } from "@/domain/time";
import { firstMonthly } from "./occurrences";

export const WEEKDAY_LABEL = ["日", "一", "二", "三", "四", "五", "六"];

/** One-line Chinese summary of a rule for lists. startDate lets a yearly rule name its month. */
export function ruleText(rule: ScheduleRule, startDate?: string): string {
  switch (rule.kind) {
    case "daily":
      return `每天 ${[...rule.times].sort().join("、")}`;
    case "weekly":
      return `每週${[...rule.weekdays].sort((a, b) => a - b).map((d) => WEEKDAY_LABEL[d]).join("、")} ${rule.time}`;
    case "monthly": {
      const every = rule.everyMonths ?? 1;
      if (every === 1) return `每月 ${rule.dayOfMonth} 日 ${rule.time}`;
      if (every === 12 && startDate) {
        const first = fromDayKey(firstMonthly(startDate, rule.dayOfMonth));
        return `每年 ${first.getMonth() + 1} 月 ${first.getDate()} 日 ${rule.time}`;
      }
      return `每 ${every} 個月 ${rule.dayOfMonth} 日 ${rule.time}`;
    }
    case "interval":
      return `每 ${rule.everyDays} 天 ${rule.time}`;
    case "once":
      return `${rule.date} ${rule.time}`;
  }
}
