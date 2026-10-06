import { describe, expect, it } from "vitest";
import type { InventoryItem, Schedule } from "@/data/types";
import { dailyOccurrences, estimateInventory, linkedPetIds, usableSchedule } from "@/domain/inventory/estimate";

const sched = (id: string, petId: string, extra: Partial<Schedule> = {}): Schedule => ({
  id, petId, recordType: "feeding", title: "早餐", rule: { kind: "daily", times: ["08:00", "18:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", createdAt: "", updatedAt: "", dirty: 0, ...extra,
});
const item = (links: InventoryItem["links"], extra: Partial<InventoryItem> = {}): InventoryItem => ({
  id: "i1", name: "飼料", unit: "g", packageSize: 2000, links, stockQty: 100, stockAt: "2026-10-01", leadDays: 3, expenseCategory: "food", createdAt: "", updatedAt: "", dirty: 0, ...extra,
});

describe("dailyOccurrences", () => {
  it("averages each rule kind per day", () => {
    expect(dailyOccurrences({ kind: "daily", times: ["08:00", "18:00"] })).toBe(2);
    expect(dailyOccurrences({ kind: "weekly", weekdays: [1, 4], time: "09:00" })).toBeCloseTo(2 / 7);
    expect(dailyOccurrences({ kind: "interval", everyDays: 30, time: "09:00" })).toBeCloseTo(1 / 30);
    expect(dailyOccurrences({ kind: "monthly", dayOfMonth: 1, time: "09:00" })).toBeCloseTo(1 / 30);
    expect(dailyOccurrences({ kind: "monthly", dayOfMonth: 1, time: "09:00", everyMonths: 3 })).toBeCloseTo(1 / 90);
    expect(dailyOccurrences({ kind: "once", date: "2026-10-03", time: "09:00" })).toBe(0);
  });
});

describe("usableSchedule", () => {
  it("needs an active, undeleted schedule that has not ended", () => {
    expect(usableSchedule(undefined, "2026-10-01")).toBe(false);
    expect(usableSchedule(sched("s1", "p1"), "2026-10-01")).toBe(true);
    expect(usableSchedule(sched("s1", "p1", { active: false }), "2026-10-01")).toBe(false);
    expect(usableSchedule(sched("s1", "p1", { deletedAt: "2026-10-01T00:00:00.000Z" }), "2026-10-01")).toBe(false);
    expect(usableSchedule(sched("s1", "p1", { endDate: "2026-09-30" }), "2026-10-01")).toBe(false);
    expect(usableSchedule(sched("s1", "p1", { endDate: "2026-10-01" }), "2026-10-01")).toBe(true);
  });
  it("a schedule that has not started yet does not consume stock", () => {
    expect(usableSchedule(sched("s1", "p1", { startDate: "2026-10-02" }), "2026-10-01")).toBe(false);
    expect(usableSchedule(sched("s1", "p1", { startDate: "2026-10-01" }), "2026-10-01")).toBe(true);
  });
});

describe("estimateInventory", () => {
  const s1 = sched("s1", "p1");

  it("counts down from stockAt and flags restock when today is on or after buyBy", () => {
    const e = estimateInventory(item([{ scheduleId: "s1", qtyPerEvent: 50 }]), [s1], "2026-10-01");
    expect(e).toEqual({ dailyUse: 100, remaining: 100, daysLeft: 1, runOutDay: "2026-10-02", buyBy: "2026-09-29", needsRestock: true });
  });

  it("is not due while buyBy is still ahead, and due exactly on buyBy", () => {
    const big = item([{ scheduleId: "s1", qtyPerEvent: 50 }], { stockQty: 3000 });
    expect(estimateInventory(big, [s1], "2026-10-01")).toMatchObject({ daysLeft: 30, runOutDay: "2026-10-31", buyBy: "2026-10-28", needsRestock: false });
    expect(estimateInventory(big, [s1], "2026-10-28")).toMatchObject({ remaining: 300, daysLeft: 3, buyBy: "2026-10-28", needsRestock: true });
  });

  it("runs out at zero, never negative", () => {
    const e = estimateInventory(item([{ scheduleId: "s1", qtyPerEvent: 50 }]), [s1], "2026-10-05");
    expect(e).toMatchObject({ remaining: 0, daysLeft: 0, runOutDay: "2026-10-05", needsRestock: true });
  });

  it("a stockAt in the future counts as day zero", () => {
    const e = estimateInventory(item([{ scheduleId: "s1", qtyPerEvent: 50 }], { stockAt: "2026-10-05" }), [s1], "2026-10-01");
    expect(e?.remaining).toBe(100);
  });

  it("sums the links of two pets and skips an unusable one", () => {
    const s2 = sched("s2", "p2");
    const shared = item([{ scheduleId: "s1", qtyPerEvent: 100 }, { scheduleId: "s2", qtyPerEvent: 50 }], { stockQty: 3000 });
    expect(estimateInventory(shared, [s1, s2], "2026-10-01")).toMatchObject({ dailyUse: 300, daysLeft: 10, needsRestock: false });
    expect(estimateInventory(shared, [s1, { ...s2, active: false }], "2026-10-01")).toMatchObject({ dailyUse: 200, daysLeft: 15 });
  });

  it("is null when no linked schedule is usable", () => {
    const it1 = item([{ scheduleId: "s1", qtyPerEvent: 50 }]);
    expect(estimateInventory(it1, [], "2026-10-01")).toBeNull();
    expect(estimateInventory(it1, [{ ...s1, active: false }], "2026-10-01")).toBeNull();
    expect(estimateInventory(it1, [{ ...s1, endDate: "2026-09-30" }], "2026-10-01")).toBeNull();
  });

  it("a once schedule gives no run-out date and never flags restock", () => {
    const once = sched("s1", "p1", { rule: { kind: "once", date: "2026-12-01", time: "09:00" } });
    expect(estimateInventory(item([{ scheduleId: "s1", qtyPerEvent: 50 }]), [once], "2026-10-01")).toEqual({ dailyUse: 0, remaining: 100, daysLeft: Infinity, runOutDay: null, buyBy: null, needsRestock: false });
  });
});

describe("linkedPetIds", () => {
  it("lists distinct pets in link order, skipping links whose schedule is unknown", () => {
    const schedules = [sched("s1", "p1"), sched("s2", "p2"), sched("s3", "p1", { active: false })];
    const it1 = item([{ scheduleId: "s2", qtyPerEvent: 1 }, { scheduleId: "s1", qtyPerEvent: 1 }, { scheduleId: "s3", qtyPerEvent: 1 }, { scheduleId: "gone", qtyPerEvent: 1 }]);
    expect(linkedPetIds(it1, schedules)).toEqual(["p2", "p1"]);
  });
});
