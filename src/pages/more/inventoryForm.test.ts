import { describe, expect, it } from "vitest";
import type { InventoryItem, Schedule } from "@/data/types";
import type { InventoryEstimate } from "@/domain/inventory/estimate";
import { type InventoryFormValues, inventoryFormSchema, suggestedQty, toFormValues, toNewItem, toPatch } from "@/pages/more/inventoryForm";

const valid: InventoryFormValues = { name: " 飼料 ", unit: "g", packageSize: 2000, links: [{ scheduleId: "s1", qtyPerEvent: 50 }], stockQty: 100, leadDays: 3, expenseCategory: "food" };
const item: InventoryItem = { id: "i1", name: "飼料", unit: "g", packageSize: 2000, links: [{ scheduleId: "s1", qtyPerEvent: 50 }], stockQty: 100, stockAt: "2026-10-01", leadDays: 3, expenseCategory: "food", createdAt: "", updatedAt: "", dirty: 0 };
const est: InventoryEstimate = { dailyUse: 100, remaining: 33.333, daysLeft: 0, runOutDay: "2026-10-02", buyBy: "2026-09-29", needsRestock: true };

describe("inventoryFormSchema", () => {
  it("accepts a filled form", () => {
    expect(inventoryFormSchema.safeParse(valid).success).toBe(true);
  });
  it("needs at least one link, distinct schedules and positive quantities", () => {
    const none = inventoryFormSchema.safeParse({ ...valid, links: [] });
    expect(none.success).toBe(false);
    if (!none.success) expect(none.error.issues[0]).toMatchObject({ path: ["links"], message: "至少連結一個排程" });
    const twice = inventoryFormSchema.safeParse({ ...valid, links: [{ scheduleId: "s1", qtyPerEvent: 50 }, { scheduleId: "s1", qtyPerEvent: 10 }] });
    expect(twice.success).toBe(false);
    if (!twice.success) expect(twice.error.issues[0]).toMatchObject({ path: ["links", 1, "scheduleId"], message: "這個排程已經連結了" });
    expect(inventoryFormSchema.safeParse({ ...valid, links: [{ scheduleId: "s1", qtyPerEvent: 0 }] }).success).toBe(false);
    expect(inventoryFormSchema.safeParse({ ...valid, packageSize: 0 }).success).toBe(false);
    expect(inventoryFormSchema.safeParse({ ...valid, stockQty: -1 }).success).toBe(false);
    expect(inventoryFormSchema.safeParse({ ...valid, leadDays: 61 }).success).toBe(false);
    expect(inventoryFormSchema.safeParse({ ...valid, packageSize: undefined }).success).toBe(false);
  });
  it("caps the name at 40 characters, the expense item limit a restock writes it into", () => {
    expect(inventoryFormSchema.safeParse({ ...valid, name: "a".repeat(40) }).success).toBe(true);
    expect(inventoryFormSchema.safeParse({ ...valid, name: "a".repeat(41) }).success).toBe(false);
  });
});

describe("toNewItem / toPatch / toFormValues", () => {
  it("trims the name and counts the stock from today", () => {
    expect(toNewItem(valid, "2026-10-06")).toEqual({ name: "飼料", unit: "g", packageSize: 2000, links: [{ scheduleId: "s1", qtyPerEvent: 50 }], stockQty: 100, stockAt: "2026-10-06", leadDays: 3, expenseCategory: "food" });
  });
  it("shows the estimated remaining rounded to one decimal, and every save restarts the countdown from the shown stock", () => {
    const shown = toFormValues(item, est);
    expect(shown.stockQty).toBe(33.3);
    // Links or quantities edited in the same save must not apply retroactively from the old stockAt.
    expect(toPatch({ ...shown, links: [{ scheduleId: "s1", qtyPerEvent: 100 }] }, "2026-10-06")).toEqual({ name: "飼料", unit: "g", packageSize: 2000, links: [{ scheduleId: "s1", qtyPerEvent: 100 }], stockQty: 33.3, stockAt: "2026-10-06", leadDays: 3, expenseCategory: "food" });
    expect(toPatch({ ...shown, stockQty: 500 }, "2026-10-06")).toMatchObject({ stockQty: 500, stockAt: "2026-10-06" });
    expect(toFormValues(item, null).stockQty).toBe(100);
  });
});

describe("suggestedQty", () => {
  const sched = (payloadTemplate?: Record<string, unknown>): Schedule => ({ id: "s1", petId: "p1", recordType: "feeding", title: "早餐", rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", payloadTemplate, createdAt: "", updatedAt: "", dirty: 0 });
  it("takes a positive numeric amount or dose from the template", () => {
    expect(suggestedQty(sched({ food: "飼料", amount: 50 }))).toBe(50);
    expect(suggestedQty(sched({ name: "藥", dose: 1 }))).toBe(1);
    expect(suggestedQty(sched({ amount: "50" }))).toBeUndefined();
    expect(suggestedQty(sched({ amount: 0 }))).toBeUndefined();
    expect(suggestedQty(sched())).toBeUndefined();
  });
});
