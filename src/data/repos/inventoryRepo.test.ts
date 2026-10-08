import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { inventoryRepo } from "@/data/repos/inventoryRepo";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import type { InventoryLink, NewInventoryItem } from "@/data/types";
import { dayKey } from "@/domain/time";

const item = (links: InventoryLink[], extra: Partial<NewInventoryItem> = {}): NewInventoryItem => ({
  name: "飼料", unit: "g", packageSize: 2000, links, stockQty: 100, stockAt: "2026-10-01", leadDays: 3, expenseCategory: "food", ...extra,
});
const tick = () => new Promise((r) => setTimeout(r, 2));

describe("inventoryRepo", () => {
  beforeEach(async () => {
    await db.inventory.clear();
    await db.schedules.clear();
  });

  it("adds an item dirty, reads it back and lists alive items by creation", async () => {
    const a = await inventoryRepo.add(item([{ scheduleId: "s1", qtyPerEvent: 50 }]));
    expect(a.id).toHaveLength(36);
    expect(a.dirty).toBe(1);
    expect(await inventoryRepo.get(a.id)).toEqual(a);
    await tick();
    const b = await inventoryRepo.add(item([{ scheduleId: "s2", qtyPerEvent: 10 }]));
    await tick();
    const c = await inventoryRepo.add(item([{ scheduleId: "s3", qtyPerEvent: 10 }]));
    await inventoryRepo.softDelete(b.id);
    expect((await inventoryRepo.listActive()).map((i) => i.id)).toEqual([a.id, c.id]);
    expect((await inventoryRepo.get(b.id))?.deletedAt).toBeDefined();
  });

  it("update bumps updatedAt and dirty, and removes an optional set to undefined", async () => {
    const a = await inventoryRepo.add(item([{ scheduleId: "s1", qtyPerEvent: 50 }], { lastPurchasedAt: "2026-09-30" }));
    await db.inventory.update(a.id, { dirty: 0 });
    await tick();
    await inventoryRepo.update(a.id, { stockQty: 500, lastPurchasedAt: undefined });
    const got = await inventoryRepo.get(a.id);
    expect(got?.stockQty).toBe(500);
    expect(got).not.toHaveProperty("lastPurchasedAt");
    expect(got?.dirty).toBe(1);
    expect(got!.updatedAt > a.updatedAt).toBe(true);
  });

  it("unlinkSchedule drops the link, soft-deletes an item left without links and leaves others clean", async () => {
    const shared = await inventoryRepo.add(item([{ scheduleId: "s1", qtyPerEvent: 100 }, { scheduleId: "s2", qtyPerEvent: 50 }]));
    const only = await inventoryRepo.add(item([{ scheduleId: "s1", qtyPerEvent: 50 }]));
    const other = await inventoryRepo.add(item([{ scheduleId: "s3", qtyPerEvent: 50 }]));
    await db.inventory.toCollection().modify({ dirty: 0 });
    await inventoryRepo.unlinkSchedule("s1");
    expect((await inventoryRepo.get(shared.id))?.links).toEqual([{ scheduleId: "s2", qtyPerEvent: 50 }]);
    expect((await inventoryRepo.get(shared.id))?.dirty).toBe(1);
    expect((await inventoryRepo.get(only.id))?.deletedAt).toBeDefined();
    expect((await inventoryRepo.get(other.id))?.dirty).toBe(0);
  });

  it("deleting a schedule unlinks it from inventory", async () => {
    const s = await scheduleRepo.add({ petId: "p1", recordType: "feeding", title: "早餐", rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01" });
    const only = await inventoryRepo.add(item([{ scheduleId: s.id, qtyPerEvent: 50 }]));
    await scheduleRepo.softDelete(s.id);
    expect((await scheduleRepo.get(s.id))?.deletedAt).toBeDefined();
    expect((await inventoryRepo.get(only.id))?.deletedAt).toBeDefined();
  });
});

describe("schedule rate changes re-baseline linked inventory", () => {
  const today = dayKey(new Date());
  const daysAgo = (n: number) => dayKey(new Date(Date.now() - n * 86_400_000));
  const feeding = { petId: "p1", recordType: "feeding", title: "早餐", rule: { kind: "daily" as const, times: ["08:00", "18:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-01-01" };

  beforeEach(async () => {
    await db.inventory.clear();
    await db.schedules.clear();
  });

  it("pausing freezes the stock at today's estimate; resuming restarts the countdown from today", async () => {
    const s = await scheduleRepo.add(feeding);
    // 1000 g three days ago at 100 g/day: 700 g left now.
    const i = await inventoryRepo.add(item([{ scheduleId: s.id, qtyPerEvent: 50 }], { stockQty: 1000, stockAt: daysAgo(3) }));
    await db.inventory.update(i.id, { dirty: 0 });

    await scheduleRepo.update(s.id, { active: false });
    expect(await inventoryRepo.get(i.id)).toMatchObject({ stockQty: 700, stockAt: today, dirty: 1 });

    await db.inventory.update(i.id, { dirty: 0, stockAt: daysAgo(7) });
    await scheduleRepo.update(s.id, { active: true });
    // Nothing consumed while paused: the 700 g carries over, counted from today.
    expect(await inventoryRepo.get(i.id)).toMatchObject({ stockQty: 700, stockAt: today, dirty: 1 });
  });

  it("a rule change applies the old rate up to today and leaves the new rate for later", async () => {
    const s = await scheduleRepo.add(feeding);
    const i = await inventoryRepo.add(item([{ scheduleId: s.id, qtyPerEvent: 50 }], { stockQty: 1000, stockAt: daysAgo(2) }));
    await scheduleRepo.update(s.id, { rule: { kind: "daily", times: ["08:00"] } });
    expect(await inventoryRepo.get(i.id)).toMatchObject({ stockQty: 800, stockAt: today });
  });

  it("an edit that keeps the rate (title, or the same active/rule values) leaves inventory alone", async () => {
    const s = await scheduleRepo.add(feeding);
    const i = await inventoryRepo.add(item([{ scheduleId: s.id, qtyPerEvent: 50 }], { stockQty: 1000, stockAt: daysAgo(3) }));
    await db.inventory.update(i.id, { dirty: 0 });
    await scheduleRepo.update(s.id, { title: "改", active: true, rule: { kind: "daily", times: ["08:00", "18:00"] } });
    expect(await inventoryRepo.get(i.id)).toMatchObject({ stockQty: 1000, stockAt: daysAgo(3), dirty: 0 });
  });
});
