import type { InventoryItem, Schedule } from "@/data/types";
import type { InventoryEstimate } from "@/domain/inventory/estimate";
import { fromDayKey } from "@/domain/time";

function shortDay(key: string): string {
  const d = fromDayKey(key);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** Todo subtitle: how long the stock lasts. */
export function daysLeftText(e: InventoryEstimate): string {
  if (e.remaining <= 0) return "已用完";
  if (e.daysLeft === 0) return "今天用完";
  return `約剩 ${e.daysLeft} 天`;
}

/** Inventory list line: days left with the run-out date, or why there is no estimate. */
export function estimateText(e: InventoryEstimate | null): string {
  if (!e) return "排程已停用,無法推估";
  if (e.daysLeft === Infinity) return "單次排程,無法推估";
  if (e.remaining <= 0) return "已用完";
  return `${daysLeftText(e)}(到 ${shortDay(e.runOutDay ?? "")})`;
}

/** One title per link, in link order; a schedule that is gone or inactive says so. */
export function scheduleTitles(item: InventoryItem, schedules: Schedule[]): string[] {
  const byId = new Map(schedules.map((s) => [s.id, s]));
  return item.links.map((l) => {
    const s = byId.get(l.scheduleId);
    if (!s || s.deletedAt) return "(已刪除)";
    return s.active ? s.title : `${s.title}(已停用)`;
  });
}
