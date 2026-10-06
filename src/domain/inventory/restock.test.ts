import { describe, expect, it } from "vitest";
import type { InventoryItem } from "@/data/types";
import type { InventoryEstimate } from "@/domain/inventory/estimate";
import { parseRestockInput, restockPatch } from "@/domain/inventory/restock";

const item: InventoryItem = { id: "i1", name: "飼料", unit: "g", packageSize: 2000, links: [{ scheduleId: "s1", qtyPerEvent: 50 }], stockQty: 100, stockAt: "2026-10-01", leadDays: 3, expenseCategory: "food", createdAt: "", updatedAt: "", dirty: 0 };
const est: InventoryEstimate = { dailyUse: 100, remaining: 30, daysLeft: 0, runOutDay: "2026-10-02", buyBy: "2026-09-29", needsRestock: true };

describe("restockPatch", () => {
  it("adds the packages to the estimated remaining and restarts the countdown today", () => {
    expect(restockPatch(item, est, 2, "2026-10-02")).toEqual({ stockQty: 4030, stockAt: "2026-10-02", lastPurchasedAt: "2026-10-02" });
  });
  it("adds to stockQty when there is no estimate", () => {
    expect(restockPatch(item, null, 1, "2026-10-02")).toEqual({ stockQty: 2100, stockAt: "2026-10-02", lastPurchasedAt: "2026-10-02" });
  });
});

describe("parseRestockInput", () => {
  it("accepts whole packs with or without an amount", () => {
    expect(parseRestockInput("1", "")).toEqual({ ok: true, packs: 1 });
    expect(parseRestockInput("2", " 500 ")).toEqual({ ok: true, packs: 2, amount: 500 });
  });
  it("rejects zero, fractional or too many packs, and a non-positive or fractional amount", () => {
    expect(parseRestockInput("0", "")).toEqual({ ok: false, field: "packs", message: "請填 1 到 99 包" });
    expect(parseRestockInput("1.5", "")).toMatchObject({ ok: false, field: "packs" });
    expect(parseRestockInput("100", "")).toMatchObject({ ok: false, field: "packs" });
    expect(parseRestockInput("", "")).toMatchObject({ ok: false, field: "packs" });
    expect(parseRestockInput("1", "-5")).toEqual({ ok: false, field: "amount", message: "請填整數金額" });
    expect(parseRestockInput("1", "12.5")).toMatchObject({ ok: false, field: "amount" });
    expect(parseRestockInput("1", "abc")).toMatchObject({ ok: false, field: "amount" });
  });
});
