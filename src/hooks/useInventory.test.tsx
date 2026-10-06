import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { inventoryRepo } from "@/data/repos/inventoryRepo";
import { petRepo } from "@/data/repos/petRepo";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import { useInventory } from "@/hooks/useInventory";

function Probe() {
  const { views, loading } = useInventory();
  if (loading) return <span>loading</span>;
  return <span>{views.map((v) => `${v.item.name}:${v.petIds.join("+")}:${v.titles.join("、")}:${v.estimate ? v.estimate.dailyUse : "null"}`).join("|")}</span>;
}

describe("useInventory", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await Promise.all([db.inventory.clear(), db.schedules.clear(), db.pets.clear()]);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("joins items with their schedules and pets and follows later writes", async () => {
    const dog = await petRepo.create({ name: "小黑", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const s = await scheduleRepo.add({ petId: dog.id, recordType: "feeding", title: "早餐", rule: { kind: "daily", times: ["08:00", "18:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01" });
    const item = await inventoryRepo.add({ name: "飼料", unit: "g", packageSize: 2000, links: [{ scheduleId: s.id, qtyPerEvent: 50 }], stockQty: 100, stockAt: "2026-10-01", leadDays: 3, expenseCategory: "food" });
    await act(async () => root.render(<Probe />));
    await vi.waitFor(() => expect(host.textContent).toBe(`飼料:${dog.id}:早餐:100`));

    await scheduleRepo.update(s.id, { active: false });
    await vi.waitFor(() => expect(host.textContent).toBe(`飼料:${dog.id}:早餐(已停用):null`));

    await inventoryRepo.softDelete(item.id);
    await vi.waitFor(() => expect(host.textContent).toBe(""));
  });
});
