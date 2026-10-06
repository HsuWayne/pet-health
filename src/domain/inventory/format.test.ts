import { describe, expect, it } from "vitest";
import type { InventoryItem, Schedule } from "@/data/types";
import type { InventoryEstimate } from "@/domain/inventory/estimate";
import { daysLeftText, estimateText, scheduleTitles } from "@/domain/inventory/format";

const est = (extra: Partial<InventoryEstimate>): InventoryEstimate => ({ dailyUse: 100, remaining: 500, daysLeft: 5, runOutDay: "2026-10-06", buyBy: "2026-10-03", needsRestock: false, ...extra });

describe("daysLeftText / estimateText", () => {
  it("says days left, run-out today, or used up", () => {
    expect(daysLeftText(est({}))).toBe("約剩 5 天");
    expect(daysLeftText(est({ remaining: 50, daysLeft: 0 }))).toBe("今天用完");
    expect(daysLeftText(est({ remaining: 0, daysLeft: 0 }))).toBe("已用完");
    expect(estimateText(est({}))).toBe("約剩 5 天(到 10/6)");
    expect(estimateText(est({ remaining: 0, daysLeft: 0, runOutDay: "2026-10-01" }))).toBe("已用完");
  });
  it("explains a missing estimate", () => {
    expect(estimateText(null)).toBe("排程已停用,無法推估");
    expect(estimateText(est({ dailyUse: 0, daysLeft: Infinity, runOutDay: null, buyBy: null }))).toBe("單次排程,無法推估");
  });
});

describe("scheduleTitles", () => {
  it("marks deleted and inactive schedules", () => {
    const schedules: Schedule[] = [
      { id: "s1", petId: "p1", recordType: "feeding", title: "早餐", rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", createdAt: "", updatedAt: "", dirty: 0 },
      { id: "s2", petId: "p1", recordType: "feeding", title: "晚餐", rule: { kind: "daily", times: ["18:00"] }, alertMinutesBefore: 0, active: false, startDate: "2026-09-01", createdAt: "", updatedAt: "", dirty: 0 },
    ];
    const item: InventoryItem = { id: "i1", name: "飼料", unit: "g", packageSize: 1, links: [{ scheduleId: "s1", qtyPerEvent: 1 }, { scheduleId: "s2", qtyPerEvent: 1 }, { scheduleId: "gone", qtyPerEvent: 1 }], stockQty: 0, stockAt: "2026-10-01", leadDays: 0, expenseCategory: "food", createdAt: "", updatedAt: "", dirty: 0 };
    expect(scheduleTitles(item, schedules)).toEqual(["早餐", "晚餐(已停用)", "(已刪除)"]);
  });
});
