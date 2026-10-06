# M5 庫存與採購提醒 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 固定消耗品連結一個以上的提醒排程,照排程按日推估剩餘量,快用完時在首頁待辦出現「該買了」,打勾入庫並可順手記一筆支出。

**Architecture:** 新同步表 `inventory`(Dexie v7、`SYNC_TABLES`、備份格式);純函式 `src/domain/inventory/` 算每日消耗、剩餘、建議購買日;`buildTodos` 多一種 `restock` 列只在今天出現;UI 經 `useTodos` / `useInventory` 讀,入庫經 `inventoryRepo.update` 與 `RestockDialog`。

**Tech Stack:** Vite 8、React 19、TypeScript 5、Dexie 4、react-hook-form + zod、Vitest 5 + fake-indexeddb、Playwright(mobile-chromium)、Hono Worker(只改共用常數,無 migration)。

**Spec:** `docs/superpowers/specs/2026-10-06-m5-inventory-design.md`

## Global Constraints

- 介面文字繁體中文;程式碼、註解、commit 英文。不做 i18n。
- UI 不直接 import `@/data/db`;只經 `@/data/repos/*`。計算邏輯放 `src/domain/`(純函式,有單元測試)。
- 圖示只用 lucide-react;顏色只用 token,不寫裸 hex;觸控目標 ≥ 44px;375px 寬不可有水平捲動;底部內容要避開 Tab 列。
- 不加新相依;不改 ICS;不改 Worker migration;不推播。
- 可選欄位沒有值時省略屬性或設 `undefined`,不存 `null`。
- 每次 repo 寫入設 `dirty: 1`;任何資料表欄位變動要同步改 `src/domain/backup/schema.ts` 並加一個 Dexie `version()`。
- 每個 task 結束前 `npm run typecheck && npm run test` 要過;整個計畫結束前 `npm run build && npm run test:e2e` 要過。
- Commit 訊息結尾兩行:`Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>` 與 `Claude-Session: https://claude.ai/code/session_01PwPJzDD6iM3b1qfjnTfbw5`。本里程碑直接在 `main` 工作。

## Review Focus

1. `stockAt` 在今天之後(手機時鐘回撥後建的項目):經過天數要是 0,不可算出負消耗讓剩餘量變多 — Task 2 `estimate.test.ts`「a stockAt in the future counts as day zero」。
2. 入庫時所有連結排程都停用(estimate 為 null):庫存要從 `stockQty` 加,不可因 null 而丟掉既有庫存 — Task 2 `restock.test.ts`「adds to stockQty when there is no estimate」。
3. 入庫對話框填 0 包、1.5 包、負金額、空白金額:前兩者與負金額要擋下並指出欄位,空白金額是「不記支出」而非錯誤 — Task 2 `restock.test.ts`「parseRestockInput」。
4. 項目只連結已封存寵物的排程:不可出現在待辦,也不可因找不到寵物名而顯示空字串 — Task 5 `buildTodos.test.ts`「a link to an archived pet's schedule does not count」。
5. 連結的排程被另一台裝置刪除(同步拉下 `deletedAt`,連結還在):清單頁該排程顯示「(已刪除)」,其餘連結照算 — Task 2 `format.test.ts`「scheduleTitles marks deleted and inactive schedules」。

---

### Task 1: 資料表、型別與 inventoryRepo

**Files:**
- Modify: `src/data/types.ts`(檔尾加型別)
- Modify: `src/data/db.ts`(`inventory` 表、`version(7)`、`SCHEMA_VERSION = 7`)
- Create: `src/data/repos/inventoryRepo.ts`
- Modify: `src/data/repos/scheduleRepo.ts:28-31`(`softDelete` 連帶 unlink)
- Test: `src/data/repos/inventoryRepo.test.ts`

**Interfaces:**
- Consumes: `nowIso()`(`@/domain/time`)、`ExpenseCategory`(`@/domain/expense/categories`)。
- Produces:
  - `INVENTORY_UNITS: readonly ["g","ml","顆","包","片"]`、`InventoryUnit`、`InventoryLink { scheduleId: string; qtyPerEvent: number }`、`InventoryItem`、`NewInventoryItem`(`@/data/types`)。
  - `inventoryRepo.add(input: NewInventoryItem): Promise<InventoryItem>`、`update(id: string, patch: Partial<NewInventoryItem>): Promise<void>`、`softDelete(id: string): Promise<void>`、`get(id: string): Promise<InventoryItem | undefined>`、`listActive(): Promise<InventoryItem[]>`、`unlinkSchedule(scheduleId: string): Promise<void>`。
  - `db.inventory: EntityTable<InventoryItem, "id">`、`SCHEMA_VERSION === 7`。

- [ ] **Step 1: Write the failing repo test**

`src/data/repos/inventoryRepo.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { inventoryRepo } from "@/data/repos/inventoryRepo";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import type { InventoryLink, NewInventoryItem } from "@/data/types";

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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run src/data/repos/inventoryRepo.test.ts`
Expected: FAIL — `Cannot find module '@/data/repos/inventoryRepo'`(以及 `db.inventory` 型別錯誤)。

- [ ] **Step 3: Add the types**

在 `src/data/types.ts` 最上方加 `import type { ExpenseCategory } from "@/domain/expense/categories";`,檔尾加:

```ts
export const INVENTORY_UNITS = ["g", "ml", "顆", "包", "片"] as const;
export type InventoryUnit = (typeof INVENTORY_UNITS)[number];

/** One schedule that consumes the item; its pet is the schedule's pet. */
export interface InventoryLink {
  scheduleId: string;
  qtyPerEvent: number; // > 0, used per occurrence of that schedule
}

/**
 * Something a schedule uses up (kibble, a medication, litter). The remaining quantity is estimated
 * from the linked schedules' daily occurrences, counted down from stockAt (src/domain/inventory/).
 */
export interface InventoryItem {
  id: string;
  name: string;
  unit: InventoryUnit;
  packageSize: number; // > 0, one package in `unit`
  links: InventoryLink[]; // >= 1, distinct scheduleIds
  stockQty: number; // >= 0, the quantity on hand at stockAt
  stockAt: string; // YYYY-MM-DD the estimate counts down from (create, restock, correction)
  leadDays: number; // 0-60, days before run-out to show "buy"
  expenseCategory: ExpenseCategory; // category of the expense a restock creates
  lastPurchasedAt?: string; // YYYY-MM-DD
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  dirty: Dirty;
  rev?: number;
}

export type NewInventoryItem = Omit<InventoryItem, "id" | "createdAt" | "updatedAt" | "deletedAt" | "dirty" | "rev">;
```

- [ ] **Step 4: Add the table (Dexie v7)**

`src/data/db.ts`:匯入 `InventoryItem`,類別加 `inventory!: EntityTable<InventoryItem, "id">;`,在 `version(6)` 之後加:

```ts
    // M5: inventory. links is an array (no index); the list is read whole.
    this.version(7).stores({
      settings: "key",
      pets: "id, archivedAt, updatedAt, dirty",
      records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey, dirty",
      photos: "id, dirty",
      schedules: "id, petId, updatedAt, dirty",
      inventory: "id, updatedAt, dirty",
    });
```

`SCHEMA_VERSION = 7`。

- [ ] **Step 5: Write inventoryRepo and hook scheduleRepo.softDelete**

`src/data/repos/inventoryRepo.ts`:

```ts
import { db } from "@/data/db";
import type { InventoryItem, NewInventoryItem } from "@/data/types";
import { nowIso } from "@/domain/time";

function alive(i: InventoryItem): boolean {
  return !i.deletedAt;
}

function byCreated(a: InventoryItem, b: InventoryItem): number {
  return a.createdAt.localeCompare(b.createdAt);
}

export const inventoryRepo = {
  async add(input: NewInventoryItem): Promise<InventoryItem> {
    const now = nowIso();
    const item: InventoryItem = { ...input, id: crypto.randomUUID(), createdAt: now, updatedAt: now, dirty: 1 };
    await db.inventory.add(item);
    return item;
  },
  /** Keys set to undefined are removed from the row (Dexie update semantics). */
  async update(id: string, patch: Partial<NewInventoryItem>): Promise<void> {
    await db.inventory.update(id, { ...patch, updatedAt: nowIso(), dirty: 1 });
  },
  async softDelete(id: string): Promise<void> {
    const now = nowIso();
    await db.inventory.update(id, { deletedAt: now, updatedAt: now, dirty: 1 });
  },
  get(id: string): Promise<InventoryItem | undefined> {
    return db.inventory.get(id);
  },
  async listActive(): Promise<InventoryItem[]> {
    return (await db.inventory.toArray()).filter(alive).sort(byCreated);
  },
  /** Drops every link to the schedule; an item left without links is soft-deleted. Joins the caller's transaction when there is one. */
  async unlinkSchedule(scheduleId: string): Promise<void> {
    const now = nowIso();
    for (const item of (await db.inventory.toArray()).filter(alive)) {
      if (!item.links.some((l) => l.scheduleId === scheduleId)) continue;
      const links = item.links.filter((l) => l.scheduleId !== scheduleId);
      await db.inventory.update(item.id, links.length > 0 ? { links, updatedAt: now, dirty: 1 } : { deletedAt: now, updatedAt: now, dirty: 1 });
    }
  },
};
```

`src/data/repos/scheduleRepo.ts`:加 `import { inventoryRepo } from "@/data/repos/inventoryRepo";`,`softDelete` 改成:

```ts
  /** Also drops the schedule from every inventory item that consumes it (an item left with no links goes too). */
  async softDelete(id: string): Promise<void> {
    const now = nowIso();
    await db.transaction("rw", [db.schedules, db.inventory], async () => {
      await db.schedules.update(id, { deletedAt: now, updatedAt: now, dirty: 1 });
      await inventoryRepo.unlinkSchedule(id);
    });
  },
```

- [ ] **Step 6: Run the tests**

Run: `npx vitest run src/data/repos/inventoryRepo.test.ts src/data/repos/scheduleRepo.test.ts && npm run typecheck`
Expected: PASS(4 + 既有)。typecheck 乾淨。

- [ ] **Step 7: Commit**

```
git add src/data/types.ts src/data/db.ts src/data/repos/inventoryRepo.ts src/data/repos/inventoryRepo.test.ts src/data/repos/scheduleRepo.ts
git commit -m "feat(inventory): inventory table, repo and schedule unlinking"
```

---

### Task 2: 推估、格式化與入庫計算(純函式)

**Files:**
- Create: `src/domain/inventory/estimate.ts`、`src/domain/inventory/format.ts`、`src/domain/inventory/restock.ts`
- Test: `src/domain/inventory/estimate.test.ts`、`src/domain/inventory/format.test.ts`、`src/domain/inventory/restock.test.ts`

**Interfaces:**
- Consumes: `InventoryItem`、`Schedule`、`ScheduleRule`(Task 1);`scheduleEnded`(`@/domain/schedule/occurrences`);`dayKey`、`fromDayKey`(`@/domain/time`);date-fns `addDays`、`differenceInCalendarDays`。
- Produces:
  - `dailyOccurrences(rule: ScheduleRule): number`
  - `usableSchedule(schedule: Schedule | undefined, today: string): schedule is Schedule`
  - `interface InventoryEstimate { dailyUse: number; remaining: number; daysLeft: number; runOutDay: string | null; buyBy: string | null; needsRestock: boolean }`(`daysLeft` 為 `Infinity` 時兩個日期是 `null`)
  - `estimateInventory(item: InventoryItem, schedules: Schedule[], today: string): InventoryEstimate | null`
  - `linkedPetIds(item: InventoryItem, schedules: Schedule[]): string[]`
  - `daysLeftText(e: InventoryEstimate): string`、`estimateText(e: InventoryEstimate | null): string`、`scheduleTitles(item: InventoryItem, schedules: Schedule[]): string[]`
  - `restockPatch(item: InventoryItem, estimate: InventoryEstimate | null, packs: number, today: string): Partial<NewInventoryItem>`
  - `parseRestockInput(packs: string, amount: string): { ok: true; packs: number; amount?: number } | { ok: false; field: "packs" | "amount"; message: string }`

- [ ] **Step 1: Write the failing estimate tests**

`src/domain/inventory/estimate.test.ts`:

```ts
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run src/domain/inventory/estimate.test.ts`
Expected: FAIL — `Cannot find module '@/domain/inventory/estimate'`。

- [ ] **Step 3: Write estimate.ts**

```ts
import { addDays, differenceInCalendarDays } from "date-fns";
import type { InventoryItem, Schedule, ScheduleRule } from "@/data/types";
import { scheduleEnded } from "@/domain/schedule/occurrences";
import { dayKey, fromDayKey } from "@/domain/time";

/** Average occurrences per day of a rule; a month counts as 30 days. */
export function dailyOccurrences(rule: ScheduleRule): number {
  switch (rule.kind) {
    case "daily":
      return rule.times.length;
    case "weekly":
      return rule.weekdays.length / 7;
    case "interval":
      return 1 / rule.everyDays;
    case "monthly":
      return 1 / (30 * (rule.everyMonths ?? 1));
    case "once":
      return 0;
  }
}

/** A schedule consumes stock while it exists, is active, is not soft-deleted and has not ended. */
export function usableSchedule(schedule: Schedule | undefined, today: string): schedule is Schedule {
  return schedule !== undefined && schedule.active && !schedule.deletedAt && !scheduleEnded(schedule, today);
}

export interface InventoryEstimate {
  /** Sum over usable links of qtyPerEvent × dailyOccurrences. */
  dailyUse: number;
  /** max(0, stockQty − dailyUse × days since stockAt). */
  remaining: number;
  /** Whole days until run-out; Infinity when nothing consumes the item (dailyUse 0). */
  daysLeft: number;
  /** today + daysLeft, or null when daysLeft is Infinity. */
  runOutDay: string | null;
  /** runOutDay − leadDays, or null when daysLeft is Infinity. */
  buyBy: string | null;
  /** today >= buyBy. */
  needsRestock: boolean;
}

/** null when none of the item's linked schedules is usable. `schedules` may hold every schedule; links match by id. */
export function estimateInventory(item: InventoryItem, schedules: Schedule[], today: string): InventoryEstimate | null {
  const byId = new Map(schedules.map((s) => [s.id, s]));
  let dailyUse = 0;
  let usable = false;
  for (const link of item.links) {
    const s = byId.get(link.scheduleId);
    if (!usableSchedule(s, today)) continue;
    usable = true;
    dailyUse += link.qtyPerEvent * dailyOccurrences(s.rule);
  }
  if (!usable) return null;
  // A stockAt after today (clock set back) counts as day zero rather than growing the stock.
  const elapsed = Math.max(0, differenceInCalendarDays(fromDayKey(today), fromDayKey(item.stockAt)));
  const remaining = Math.max(0, item.stockQty - dailyUse * elapsed);
  if (dailyUse === 0) return { dailyUse, remaining, daysLeft: Infinity, runOutDay: null, buyBy: null, needsRestock: false };
  const daysLeft = Math.floor(remaining / dailyUse);
  const runOut = addDays(fromDayKey(today), daysLeft);
  const buyBy = dayKey(addDays(runOut, -item.leadDays));
  return { dailyUse, remaining, daysLeft, runOutDay: dayKey(runOut), buyBy, needsRestock: today >= buyBy };
}

/** Distinct pet ids of the item's linked schedules (usable or not), in link order. */
export function linkedPetIds(item: InventoryItem, schedules: Schedule[]): string[] {
  const byId = new Map(schedules.map((s) => [s.id, s]));
  const out: string[] = [];
  for (const link of item.links) {
    const s = byId.get(link.scheduleId);
    if (s && !out.includes(s.petId)) out.push(s.petId);
  }
  return out;
}
```

- [ ] **Step 4: Run the estimate tests**

Run: `npx vitest run src/domain/inventory/estimate.test.ts`
Expected: PASS(10)。

- [ ] **Step 5: Write the failing format and restock tests**

`src/domain/inventory/format.test.ts`:

```ts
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
```

`src/domain/inventory/restock.test.ts`:

```ts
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
```

- [ ] **Step 6: Run them to verify they fail**

Run: `npx vitest run src/domain/inventory/format.test.ts src/domain/inventory/restock.test.ts`
Expected: FAIL — 兩個模組不存在。

- [ ] **Step 7: Write format.ts and restock.ts**

`src/domain/inventory/format.ts`:

```ts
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
```

`src/domain/inventory/restock.ts`:

```ts
import type { InventoryItem, NewInventoryItem } from "@/data/types";
import type { InventoryEstimate } from "@/domain/inventory/estimate";

/** The row patch for "bought `packs` packages today": what is estimated to be left plus the new stock, counted from today. */
export function restockPatch(item: InventoryItem, estimate: InventoryEstimate | null, packs: number, today: string): Partial<NewInventoryItem> {
  const base = estimate ? estimate.remaining : item.stockQty;
  return { stockQty: base + packs * item.packageSize, stockAt: today, lastPurchasedAt: today };
}

export type RestockInput = { ok: true; packs: number; amount?: number } | { ok: false; field: "packs" | "amount"; message: string };

/** The restock dialog's two text inputs. A blank amount means "no expense record". */
export function parseRestockInput(packs: string, amount: string): RestockInput {
  const p = Number(packs);
  if (packs.trim() === "" || !Number.isInteger(p) || p < 1 || p > 99) return { ok: false, field: "packs", message: "請填 1 到 99 包" };
  if (amount.trim() === "") return { ok: true, packs: p };
  const a = Number(amount);
  if (!Number.isInteger(a) || a < 1 || a > 9_999_999) return { ok: false, field: "amount", message: "請填整數金額" };
  return { ok: true, packs: p, amount: a };
}
```

- [ ] **Step 8: Run all inventory domain tests**

Run: `npx vitest run src/domain/inventory && npm run typecheck`
Expected: PASS(全部);typecheck 乾淨。

- [ ] **Step 9: Commit**

```
git add src/domain/inventory
git commit -m "feat(inventory): schedule-based estimate, display text and restock math"
```

---

### Task 3: 同步表

**Files:**
- Modify: `src/domain/sync/types.ts:54`
- Modify: `src/data/repos/syncRepo.ts:21`(`SYNC_STORES`)、`:81-87`(`wipeLocal`)
- Test: `src/data/repos/syncRepo.test.ts`、`worker/test/sync-push.test.ts`

**Interfaces:**
- Consumes: `inventoryRepo.add`(Task 1)。
- Produces: `SYNC_TABLES = ["pets", "records", "schedules", "inventory"]`;`syncRepo` 的每個方法都涵蓋 `inventory`。

- [ ] **Step 1: Extend the failing client tests**

`src/data/repos/syncRepo.test.ts`:匯入 `inventoryRepo`;`beforeEach` 的 clear 清單加 `db.inventory.clear()`;第一個測試改成:

```ts
  it("counts and collects dirty rows across the four tables, stripping dirty/rev", async () => {
    const pet = await newPet();
    await newRecord(pet.id);
    const s = await scheduleRepo.add({ petId: pet.id, recordType: "medication", title: "藥", rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01" });
    await inventoryRepo.add({ name: "飼料", unit: "g", packageSize: 2000, links: [{ scheduleId: s.id, qtyPerEvent: 50 }], stockQty: 100, stockAt: "2026-10-01", leadDays: 3, expenseCategory: "food" });
    expect(await syncRepo.countDirty()).toBe(4);
    const rows = await syncRepo.collectDirty(10);
    expect(rows.map((r) => r.table)).toEqual(["pets", "records", "schedules", "inventory"]);
    expect(rows[0]).toMatchObject({ id: pet.id, updatedAt: pet.updatedAt });
    expect(rows[0].data).not.toHaveProperty("dirty");
    expect(rows[0].data).toMatchObject({ name: "小黑" });
    expect(rows[3].data).toMatchObject({ name: "飼料", links: [{ scheduleId: s.id, qtyPerEvent: 50 }] });
    expect(await syncRepo.collectDirty(2)).toHaveLength(2);
  });
```

`wipeLocal` 測試加一筆庫存並斷言 `expect(await db.inventory.count()).toBe(0);`。再加一個測試:

```ts
  it("applyPulled writes an inventory row clean with its rev", async () => {
    const row: ServerRow = { table: "inventory", id: "i1", rev: 5, updatedAt: t1, data: { id: "i1", name: "遠端飼料", unit: "g", packageSize: 1, links: [], stockQty: 0, stockAt: "2026-10-01", leadDays: 3, expenseCategory: "food", createdAt: t0, updatedAt: t1 } };
    await syncRepo.applyPulled([row], 5);
    expect(await db.inventory.get("i1")).toMatchObject({ name: "遠端飼料", dirty: 0, rev: 5 });
  });
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run src/data/repos/syncRepo.test.ts`
Expected: FAIL — `"inventory"` 不是 `SyncTable`(型別)/ `countDirty` 為 3。

- [ ] **Step 3: Add the table everywhere**

`src/domain/sync/types.ts`:`export const SYNC_TABLES = ["pets", "records", "schedules", "inventory"] as const;`

`src/data/repos/syncRepo.ts`:`const SYNC_STORES = [db.pets, db.records, db.schedules, db.inventory];`;`wipeLocal` 的交易表與 `Promise.all` 清單各加 `db.inventory`。

- [ ] **Step 4: Run client tests and the Worker push test**

Run: `npx vitest run src/data/repos/syncRepo.test.ts worker/test/sync-push.test.ts`
Expected: PASS。

- [ ] **Step 5: Add a Worker push case**

`worker/test/sync-push.test.ts`,在「accepts new rows with consecutive revs」之後加:

```ts
  it("stores an inventory row like any other table", async () => {
    const { status, body } = await push([row("inventory", "i1", t1, { name: "飼料", links: [{ scheduleId: "s1", qtyPerEvent: 50 }] })]);
    expect(status).toBe(200);
    expect(body.accepted).toHaveLength(1);
    const stored = await t.db.prepare("SELECT data FROM sync_rows WHERE table_name = 'inventory' AND id = 'i1'").first<{ data: string }>();
    expect(JSON.parse(stored!.data)).toMatchObject({ name: "飼料" });
  });
```

Run: `npx vitest run worker/test/sync-push.test.ts && npm run typecheck`
Expected: PASS;typecheck 乾淨(前端與 worker 兩個專案)。

- [ ] **Step 6: Commit**

```
git add src/domain/sync/types.ts src/data/repos/syncRepo.ts src/data/repos/syncRepo.test.ts worker/test/sync-push.test.ts
git commit -m "feat(sync): inventory is a synced table"
```

---

### Task 4: 備份格式

**Files:**
- Modify: `src/domain/backup/schema.ts`(`inventorySchema`、`backupDataSchema.inventory`、`manifestSchema.counts.inventory`)
- Modify: `src/domain/backup/pack.ts:15`(counts)
- Modify: `src/domain/backup/unpack.ts:62-68, 84-86`(重複 id、排程存在)
- Modify: `src/data/repos/backupRepo.ts`(匯出 / 還原)
- Test: `src/domain/backup/backup.test.ts`、`src/data/repos/backupRepo.test.ts`

**Interfaces:**
- Consumes: `INVENTORY_UNITS`(Task 1)、`EXPENSE_CATEGORY_CODES`(`@/domain/expense/categories`)。
- Produces: `BackupData.inventory: InventoryBackupRow[]`(zod 推得;欄位同 `InventoryItem` 去掉 `dirty/rev`)。

- [ ] **Step 1: Extend the failing pack/unpack tests**

`src/domain/backup/backup.test.ts`:`data` 常數加 `inventory: [],`;「packs manifest…」的 counts 期望改成 `{ pets: 1, records: 2, photos: 1, schedules: 0, inventory: 0 }`;v3 測試在 `expect(old.bundle.data.schedules).toEqual([])` 後加 `expect(old.bundle.data.inventory).toEqual([]);`。新增:

```ts
  it("round-trips inventory and rejects a link to a schedule that is not in the backup", () => {
    const schedule = { id: "s1", petId: "p1", recordType: "feeding", title: "早餐", rule: { kind: "daily" as const, times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", createdAt: now, updatedAt: now };
    const item = { id: "i1", name: "飼料", unit: "g" as const, packageSize: 2000, links: [{ scheduleId: "s1", qtyPerEvent: 50 }], stockQty: 100, stockAt: "2026-10-01", leadDays: 3, expenseCategory: "food" as const, lastPurchasedAt: "2026-09-30", createdAt: now, updatedAt: now };
    const good: BackupData = { ...data, schedules: [schedule], inventory: [item] };
    const result = unpackBackup(packBackup(good, photos, now, 7), schemas, 7);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bundle.data.inventory).toEqual([item]);
      expect(result.bundle.manifest.counts.inventory).toBe(1);
    }

    const dangling: BackupData = { ...good, inventory: [{ ...item, links: [{ scheduleId: "nope", qtyPerEvent: 50 }] }] };
    const r2 = unpackBackup(packBackup(dangling, photos, now, 7), schemas, 7);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.errors).toContain("inventory[0] (飼料): 找不到排程 nope");

    const twice: BackupData = { ...good, inventory: [{ ...item, links: [{ scheduleId: "s1", qtyPerEvent: 50 }, { scheduleId: "s1", qtyPerEvent: 10 }] }] };
    const r3 = unpackBackup(packBackup(twice, photos, now, 7), schemas, 7);
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.errors.join("\n")).toContain("data.inventory[0].links");
  });
```

`src/data/repos/backupRepo.test.ts`:`beforeEach` 的清表加 `db.inventory.clear()`(看檔案現有寫法),匯入 `inventoryRepo`,新增:

```ts
  it("exports and restores inventory", async () => {
    const pet = await petRepo.create({ name: "A", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const s = await scheduleRepo.add({ petId: pet.id, recordType: "feeding", title: "早餐", rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01" });
    const i = await inventoryRepo.add({ name: "飼料", unit: "g", packageSize: 2000, links: [{ scheduleId: s.id, qtyPerEvent: 50 }], stockQty: 100, stockAt: "2026-10-01", leadDays: 3, expenseCategory: "food" });
    const { data, photos } = await backupRepo.exportAll();
    expect(data.inventory.map((x) => x.id)).toEqual([i.id]);
    expect(data.inventory[0]).not.toHaveProperty("dirty");

    await backupRepo.replaceAll({ ...data, inventory: [{ ...data.inventory[0], name: "改" }] }, photos);
    expect(await inventoryRepo.get(i.id)).toMatchObject({ name: "改", dirty: 1 });
  });
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run src/domain/backup src/data/repos/backupRepo.test.ts`
Expected: FAIL — `inventory` 不在 `BackupData`(型別)/ counts 不符。

- [ ] **Step 3: Schema, pack, unpack**

`src/domain/backup/schema.ts`:加 `import { INVENTORY_UNITS } from "@/data/types";` 與 `import { EXPENSE_CATEGORY_CODES } from "@/domain/expense/categories";`,在 `scheduleSchema` 之後加:

```ts
export const inventorySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  unit: z.enum(INVENTORY_UNITS),
  packageSize: z.number().positive(),
  links: z
    .array(z.object({ scheduleId: z.string().min(1), qtyPerEvent: z.number().positive() }))
    .min(1)
    .refine((links) => new Set(links.map((l) => l.scheduleId)).size === links.length, "排程重複"),
  stockQty: z.number().min(0),
  stockAt: day,
  leadDays: z.int().min(0).max(60),
  expenseCategory: z.enum(EXPENSE_CATEGORY_CODES),
  lastPurchasedAt: day.optional(),
  createdAt: iso,
  updatedAt: iso,
  deletedAt: iso.optional(),
});
```

`manifestSchema.counts` 加 `inventory: z.int().min(0).optional()`;`backupDataSchema` 加 `inventory: z.array(inventorySchema).default([]),`。

`pack.ts` counts 加 `inventory: data.inventory.length`。

`unpack.ts`:重複 id 的表清單加 `["inventory", data.data.inventory]`;在 schedules 的 forEach 之後加:

```ts
  const scheduleIds = new Set(data.data.schedules.map((s) => s.id));
  data.data.inventory.forEach((it, i) => {
    for (const l of it.links) if (!scheduleIds.has(l.scheduleId)) errors.push(`inventory[${i}] (${it.name}): 找不到排程 ${l.scheduleId}`);
  });
```

- [ ] **Step 4: backupRepo**

`src/data/repos/backupRepo.ts`:`exportAll` 的 `Promise.all` 加 `db.inventory.toArray()`(解構名 `inventory`),回傳 `inventory: inventory.map(stripSyncFields) as BackupData["inventory"]`;`replaceAll` 的交易表、`clear` 清單加 `db.inventory`,最後加 `await db.inventory.bulkAdd(data.inventory.map((i) => ({ ...i, dirty: 1 })) as InventoryItem[]);`(匯入 `InventoryItem` 型別)。註解裡的「five tables」改「six tables」。

- [ ] **Step 5: Run**

Run: `npx vitest run src/domain/backup src/data/repos/backupRepo.test.ts && npm run typecheck`
Expected: PASS;typecheck 乾淨。若 `BackupPage` 或其他地方因 `BackupData` 多了必填欄位而型別錯誤,補 `inventory: []` 或改用新欄位。

- [ ] **Step 6: Commit**

```
git add src/domain/backup src/data/repos/backupRepo.ts src/data/repos/backupRepo.test.ts
git commit -m "feat(backup): inventory in the backup format (schema 7)"
```

---

### Task 5: 待辦「該買了」列

**Files:**
- Modify: `src/domain/todo/buildTodos.ts`
- Modify: `src/hooks/useTodos.ts`
- Test: `src/domain/todo/buildTodos.test.ts`

**Interfaces:**
- Consumes: `estimateInventory`、`linkedPetIds`(Task 2 estimate)、`daysLeftText`(Task 2 format)、`inventoryRepo.listActive()`(Task 1)。
- Produces:
  - `TodoItem.kind` 多 `"restock"`;`TodoItem.inventoryId?: string`、`TodoItem.subtitle?: string`。
  - `BuildTodosInput` 多 `inventory: InventoryItem[]`、`allSchedules: Schedule[]`、`allPets: Pet[]`。
  - `useTodos` 回傳多 `inventory: InventoryItem[]`、`allSchedules: Schedule[]`、`allPets: Pet[]`。

- [ ] **Step 1: Write the failing tests**

`src/domain/todo/buildTodos.test.ts`:匯入 `InventoryItem`;`base` 改成 `{ pets: [pet("p1")], allPets: [pet("p1")], records: [] as PetRecord[], inventory: [] as InventoryItem[], allSchedules: [] as Schedule[], today: "2026-09-23", lastBackupAt: "2026-09-20T00:00:00.000Z" }`。加 helper 與 describe:

```ts
const inv = (id: string, links: InventoryItem["links"], extra: Partial<InventoryItem> = {}): InventoryItem => ({
  id, name: "飼料", unit: "g", packageSize: 2000, links, stockQty: 0, stockAt: "2026-09-23", leadDays: 3, expenseCategory: "food", createdAt: "", updatedAt: "", dirty: 0, ...extra,
});

describe("buildTodos restock rows", () => {
  const s1 = sched("s1", "p1");

  it("appears on today only, after anniversaries and before schedule rows", () => {
    const p = pet("p1", { birthday: "2024-09-23" });
    const items = buildTodos({ ...base, pets: [p], allPets: [p], schedules: [s1], allSchedules: [s1], inventory: [inv("i1", [{ scheduleId: "s1", qtyPerEvent: 50 }])], days: ["2026-09-22", "2026-09-23"] });
    expect(items.filter((i) => i.dayKey === "2026-09-22").map((i) => i.kind)).toEqual(["schedule", "schedule"]);
    expect(items.filter((i) => i.dayKey === "2026-09-23").map((i) => i.kind)).toEqual(["anniversary", "restock", "schedule", "schedule"]);
    const row = items.find((i) => i.kind === "restock")!;
    expect(row).toMatchObject({ key: "restock:i1:2026-09-23", petId: "p1", title: "該買 飼料 了", subtitle: "已用完", inventoryId: "i1", done: false, overdue: false, editable: true });
    expect(row.time).toBeUndefined();
  });

  it("orders restock rows by days left", () => {
    const soon = inv("i1", [{ scheduleId: "s1", qtyPerEvent: 50 }], { stockQty: 100 }); // 1 day
    const now = inv("i2", [{ scheduleId: "s1", qtyPerEvent: 50 }], { stockQty: 0 }); // 0 days
    const items = buildTodos({ ...base, schedules: [s1], allSchedules: [s1], inventory: [soon, now], days: ["2026-09-23"] });
    expect(items.filter((i) => i.kind === "restock").map((i) => i.inventoryId)).toEqual(["i2", "i1"]);
  });

  it("a shared item has no pet, names both pets, and shows in a single-pet scope", () => {
    const pets = [pet("p1"), pet("p2")];
    const s2 = sched("s2", "p2");
    const shared = inv("i1", [{ scheduleId: "s1", qtyPerEvent: 100 }, { scheduleId: "s2", qtyPerEvent: 50 }]);
    const all = buildTodos({ ...base, pets, allPets: pets, schedules: [s1, s2], allSchedules: [s1, s2], inventory: [shared], days: ["2026-09-23"] });
    expect(all.filter((i) => i.kind === "restock")).toMatchObject([{ petId: null, title: "該買 飼料 了(小黑、咪咪共用)" }]);
    const onlyP2 = buildTodos({ ...base, pets: [pets[1]], allPets: pets, schedules: [s2], allSchedules: [s1, s2], inventory: [shared], days: ["2026-09-23"] });
    expect(onlyP2.filter((i) => i.kind === "restock")).toHaveLength(1);
  });

  it("skips an item whose pets are all out of scope", () => {
    const pets = [pet("p1"), pet("p2")];
    const items = buildTodos({ ...base, pets: [pets[1]], allPets: pets, schedules: [], allSchedules: [s1], inventory: [inv("i1", [{ scheduleId: "s1", qtyPerEvent: 50 }])], days: ["2026-09-23"] });
    expect(items.filter((i) => i.kind === "restock")).toHaveLength(0);
  });

  it("no row without a usable schedule, and a link to an archived pet's schedule does not count", () => {
    const inactive = buildTodos({ ...base, schedules: [], allSchedules: [{ ...s1, active: false }], inventory: [inv("i1", [{ scheduleId: "s1", qtyPerEvent: 50 }])], days: ["2026-09-23"] });
    expect(inactive.filter((i) => i.kind === "restock")).toHaveLength(0);
    const s2 = sched("s2", "p2"); // p2 is not in allPets: archived
    const archived = buildTodos({ ...base, schedules: [], allSchedules: [s2], inventory: [inv("i1", [{ scheduleId: "s2", qtyPerEvent: 50 }])], days: ["2026-09-23"] });
    expect(archived.filter((i) => i.kind === "restock")).toHaveLength(0);
  });

  it("dueScheduleCount ignores restock rows", () => {
    const items = buildTodos({ ...base, schedules: [], allSchedules: [s1], inventory: [inv("i1", [{ scheduleId: "s1", qtyPerEvent: 50 }])], days: ["2026-09-23"] });
    expect(items.filter((i) => i.kind === "restock")).toHaveLength(1);
    expect(dueScheduleCount(items, new Date(2026, 8, 23, 23))).toBe(0);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run src/domain/todo/buildTodos.test.ts`
Expected: FAIL — 型別缺欄位 / 沒有 restock 列。

- [ ] **Step 3: Implement in buildTodos.ts**

匯入 `InventoryItem`、`estimateInventory`、`linkedPetIds`(`@/domain/inventory/estimate`)、`daysLeftText`(`@/domain/inventory/format`)。`TodoItem`:

```ts
  /** schedule: the occurrenceKey; anniversary: `anniv:<petId>:<id>:<day>`; backup: `backup:<day>`; restock: `restock:<itemId>:<day>` */
  key: string;
  kind: "schedule" | "anniversary" | "backup" | "restock";
  ...
  inventoryId?: string;
  /** restock: how long the stock lasts. */
  subtitle?: string;
```

`BuildTodosInput` 加:

```ts
  inventory: InventoryItem[];
  /** Every active schedule (any pet): a shared item's estimate must not depend on the selected pet. */
  allSchedules: Schedule[];
  /** Every unarchived pet, for the shared-row names and to ignore archived pets' schedules. */
  allPets: Pet[];
```

`KIND_RANK` 改 `{ anniversary: 0, backup: 1, restock: 2, schedule: 3 }`。加:

```ts
/** "該買了" rows for today, soonest run-out first: an item whose pets are in `pets` and whose estimate says buy. */
function restockRows(input: BuildTodosInput, petIndex: Map<string, number>): TodoItem[] {
  const { inventory, allSchedules, allPets, today } = input;
  const activePetIds = new Set(allPets.map((p) => p.id));
  const schedules = allSchedules.filter((s) => activePetIds.has(s.petId));
  const rows: { daysLeft: number; petRank: number; item: TodoItem }[] = [];
  for (const it of inventory) {
    const estimate = estimateInventory(it, schedules, today);
    if (!estimate?.needsRestock) continue;
    const petIds = linkedPetIds(it, schedules);
    if (!petIds.some((id) => petIndex.has(id))) continue;
    const shared = petIds.length > 1;
    const names = petIds.map((id) => allPets.find((p) => p.id === id)?.name ?? "");
    rows.push({
      daysLeft: estimate.daysLeft,
      petRank: shared ? -1 : (petIndex.get(petIds[0]) ?? -1),
      item: {
        key: `restock:${it.id}:${today}`,
        kind: "restock",
        petId: shared ? null : petIds[0],
        dayKey: today,
        title: shared ? `該買 ${it.name} 了(${names.join("、")}共用)` : `該買 ${it.name} 了`,
        inventoryId: it.id,
        subtitle: daysLeftText(estimate),
        done: false,
        overdue: false,
        editable: true,
      },
    });
  }
  return rows.sort((a, b) => a.daysLeft - b.daysLeft || a.petRank - b.petRank).map((r) => r.item);
}
```

`buildTodos` 的 day 迴圈裡,備份列之後、排程之前:`if (day === today) items.push(...restockRows(input, petIndex));`。排序的最後一項改成 `(a.kind === "restock" ? 0 : (petIndex.get(a.petId ?? "") ?? -1) - (petIndex.get(b.petId ?? "") ?? -1))` 並在註解加一句:restock rows arrive sorted by days left and keep that order。

- [ ] **Step 4: Run**

Run: `npx vitest run src/domain/todo/buildTodos.test.ts`
Expected: PASS(既有 + 6)。

- [ ] **Step 5: useTodos**

`src/hooks/useTodos.ts`:匯入 `inventoryRepo`、`InventoryItem`;`Todos` 介面加 `inventory: InventoryItem[]; allSchedules: Schedule[]; allPets: Pet[];`;加兩個查詢並傳入:

```ts
  const inventory = useLiveQuery(() => inventoryRepo.listActive(), []);
  const allSchedules = useLiveQuery(() => scheduleRepo.listActive(null), []);
  ...
  const loading = pets === undefined || schedules === undefined || records === undefined || lastBackupAt === undefined || inventory === undefined || allSchedules === undefined;
  const items = useMemo(() => {
    if (!pets || !schedules || !records || lastBackupAt === undefined || !inventory || !allSchedules) return [];
    return buildTodos({ schedules, pets: scopedPets, allPets: pets, records, inventory, allSchedules, days: daysKey.split(","), today, lastBackupAt });
  }, [pets, schedules, scopedPets, records, inventory, allSchedules, daysKey, today, lastBackupAt]);
  return { items, schedules: schedules ?? [], pets: scopedPets, allPets: pets ?? [], inventory: inventory ?? [], allSchedules: allSchedules ?? [], loading };
```

Run: `npm run typecheck && npx vitest run src/hooks src/components/todo`
Expected: 乾淨;既有測試過。

- [ ] **Step 6: Commit**

```
git add src/domain/todo/buildTodos.ts src/domain/todo/buildTodos.test.ts src/hooks/useTodos.ts
git commit -m "feat(todo): restock rows from inventory estimates"
```

---

### Task 6: 入庫對話框與待辦列顯示

**Files:**
- Create: `src/components/inventory/RestockDialog.tsx`
- Modify: `src/components/todo/TodoList.tsx`
- Test: e2e 在 Task 9;本 task 以 typecheck + 既有測試 + 手動 `npm run dev` 看一眼為準。

**Interfaces:**
- Consumes: `inventoryRepo.update`(Task 1)、`restockPatch`、`parseRestockInput`(Task 2)、`estimateInventory`、`linkedPetIds`(Task 2)、`useTodos` 的 `inventory/allSchedules/allPets`(Task 5)、`recordRepo.add`、`dayKey`、`nowIso`。
- Produces: `RestockDialog` props `{ item: InventoryItem | null; estimate: InventoryEstimate | null; expensePet: { id: string; name: string } | null; onClose: () => void }`(`item` 為 null 即關閉)。

- [ ] **Step 1: RestockDialog**

```tsx
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { inventoryRepo } from "@/data/repos/inventoryRepo";
import { recordRepo } from "@/data/repos/recordRepo";
import type { InventoryItem } from "@/data/types";
import type { InventoryEstimate } from "@/domain/inventory/estimate";
import { parseRestockInput, restockPatch } from "@/domain/inventory/restock";
import { dayKey, nowIso } from "@/domain/time";

interface RestockDialogProps {
  /** The item being restocked; null keeps the dialog closed. */
  item: InventoryItem | null;
  estimate: InventoryEstimate | null;
  /** The pet an expense record goes under (the item's first linked pet); null when none is linked. */
  expensePet: { id: string; name: string } | null;
  onClose: () => void;
}

/** "買了一包": adds packages to the stock from today and, when an amount is given, records an expense. */
export function RestockDialog({ item, estimate, expensePet, onClose }: RestockDialogProps) {
  const [packs, setPacks] = useState("1");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<{ field: "packs" | "amount"; message: string }>();
  const [busy, setBusy] = useState(false);

  function close() {
    setPacks("1");
    setAmount("");
    setError(undefined);
    onClose();
  }

  async function confirm() {
    if (!item) return;
    const input = parseRestockInput(packs, amount);
    if (!input.ok) {
      setError({ field: input.field, message: input.message });
      return;
    }
    setBusy(true);
    try {
      await inventoryRepo.update(item.id, restockPatch(item, estimate, input.packs, dayKey(new Date())));
    } catch (err) {
      console.error(err);
      toast.error("入庫失敗");
      setBusy(false);
      return;
    }
    if (input.amount !== undefined) {
      // A separate table, so a separate write: the stock is in even if this fails.
      try {
        if (!expensePet) throw new Error("no linked pet");
        await recordRepo.add({ petId: expensePet.id, type: "expense", occurredAt: nowIso(), photoIds: [], payload: { amount: input.amount, category: item.expenseCategory, item: item.name }, source: "manual" });
      } catch (err) {
        console.error(err);
        toast.error("已入庫,但支出沒記成");
        setBusy(false);
        close();
        return;
      }
    }
    toast.success("已入庫");
    setBusy(false);
    close();
  }

  return (
    <Dialog open={item !== null} onOpenChange={(o) => !o && close()}>
      <DialogContent className="rounded-card border border-border shadow-card">
        <DialogHeader>
          <DialogTitle className="font-heading">{item ? `買了 ${item.name}` : ""}</DialogTitle>
          <DialogDescription>
            {item && `每包 ${item.packageSize}${item.unit}。`}
            {expensePet && `填了金額會在 ${expensePet.name} 名下記一筆支出。`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="restock-packs" className="text-sm font-semibold">包數</Label>
            <Input id="restock-packs" type="number" inputMode="numeric" min="1" step="1" className="h-12 text-base" value={packs} onChange={(e) => setPacks(e.target.value)} />
            {error?.field === "packs" && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="restock-amount" className="text-sm font-semibold">金額(元,可留空)</Label>
            <Input id="restock-amount" type="number" inputMode="numeric" min="0" step="1" className="h-12 text-base" value={amount} onChange={(e) => setAmount(e.target.value)} />
            {error?.field === "amount" && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
          </div>
        </div>
        <DialogFooter className="flex-row justify-end gap-2">
          <Button variant="ghost" className="h-11 rounded-pill px-5" onClick={close}>取消</Button>
          <Button className="h-11 rounded-pill px-5 font-semibold" disabled={busy} onClick={() => void confirm()}>確定入庫</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 2: TodoList — the restock row, the dialog, and shared rows on top**

`src/components/todo/TodoList.tsx`:
1. 匯入 `ShoppingCart`(lucide)、`RestockDialog`、`estimateInventory`、`linkedPetIds`、`useTodos` 的新欄位:`const { items, schedules, pets, allPets, inventory, allSchedules, loading } = useTodos(days, selection);`,以及 `const [restockItem, setRestockItem] = useState<TodoItem | null>(null);`。
2. `toggle` 開頭加:

```ts
    if (item.kind === "restock") {
      if (checked) setRestockItem(item);
      return;
    }
```

3. `return` 的 `<section>` 內、`ConfirmDialog` 之前加對話框。`today` 已在上方算出(`days[days.length - 1]`):

```tsx
      {(() => {
        const inv = inventory.find((i) => i.id === restockItem?.inventoryId) ?? null;
        const activeIds = new Set(allPets.map((p) => p.id));
        const usable = allSchedules.filter((s) => activeIds.has(s.petId));
        const firstPetId = inv ? linkedPetIds(inv, usable)[0] : undefined;
        const expensePet = allPets.find((p) => p.id === firstPetId);
        return (
          <RestockDialog
            item={inv}
            estimate={inv ? estimateInventory(inv, usable, today) : null}
            expensePet={expensePet ? { id: expensePet.id, name: expensePet.name } : null}
            onClose={() => setRestockItem(null)}
          />
        );
      })()}
```

4. `Group`:buckets 建好後,`petId === null` 的 bucket 先渲染(共用採購列與備份列在最上面):

```tsx
      {[...buckets.entries()]
        .sort((a, b) => Number(a[0] !== null) - Number(b[0] !== null))
        .map(([petId, list]) => (
```

5. `Row`:在 anniversary 分支之後、`const def = ...` 之前加:

```tsx
  if (item.kind === "restock") {
    return (
      <li className="flex min-h-12 items-center gap-3 border-b border-border px-4 last:border-b-0">
        <Checkbox aria-label={item.title} checked={false} onCheckedChange={(checked) => void onToggle(item, checked)} className="size-5" />
        <ShoppingCart size={20} aria-hidden="true" className="shrink-0 text-primary" />
        <span className="min-w-0 flex-1 text-sm">
          <span className="block">{item.title}</span>
          {item.subtitle && <span className="block text-xs text-muted-foreground">{item.subtitle}</span>}
        </span>
      </li>
    );
  }
```

`past` 的 filter 只收 `kind === "schedule"`,restock 列只在今天,不需改。

- [ ] **Step 3: Verify**

Run: `npm run typecheck && npx vitest run src/components && npm run build`
Expected: 乾淨、PASS、build 成功。

- [ ] **Step 4: Commit**

```
git add src/components/inventory/RestockDialog.tsx src/components/todo/TodoList.tsx
git commit -m "feat(todo): restock rows open a buy dialog that adds stock and an optional expense"
```

---

### Task 7: 庫存清單頁、hook、路由與「更多」入口

**Files:**
- Create: `src/hooks/useInventory.ts`、`src/pages/more/InventoryPage.tsx`
- Modify: `src/app/router.tsx`(lazy import + 三條路由)、`src/pages/MorePage.tsx:29`(入口列)
- Test: `src/hooks/useInventory.test.tsx`

**Interfaces:**
- Consumes: Task 1 repo、Task 2 estimate/format、`usePets`、`useToday`。
- Produces:
  - `interface InventoryView { item: InventoryItem; estimate: InventoryEstimate | null; petIds: string[]; titles: string[] }`
  - `useInventory(): { views: InventoryView[]; pets: Pet[]; schedules: Schedule[]; today: string; loading: boolean }`(`schedules` = 全部未刪除排程,含停用;`views` 的 estimate 只算未封存寵物的排程)
  - 路由 `/more/inventory`(清單頁);表單路由 `/more/inventory/new`、`/more/inventory/:itemId` 在 Task 8 加。

- [ ] **Step 1: Write the failing hook test**

`src/hooks/useInventory.test.tsx`(比照 `useRecentValues.test.tsx` 的 Probe 寫法):

```tsx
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
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run src/hooks/useInventory.test.tsx`
Expected: FAIL — 模組不存在。

- [ ] **Step 3: useInventory**

```ts
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { inventoryRepo } from "@/data/repos/inventoryRepo";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import type { InventoryItem, Pet, Schedule } from "@/data/types";
import { type InventoryEstimate, estimateInventory, linkedPetIds } from "@/domain/inventory/estimate";
import { scheduleTitles } from "@/domain/inventory/format";
import { usePets } from "@/hooks/usePets";
import { useToday } from "@/hooks/useToday";

export interface InventoryView {
  item: InventoryItem;
  estimate: InventoryEstimate | null;
  /** Distinct pets of the linked schedules, link order. */
  petIds: string[];
  /** One per link: the schedule title, "(已停用)" or "(已刪除)" appended. */
  titles: string[];
}

/** Every alive inventory item with its estimate; schedules of archived pets do not count. Live. */
export function useInventory(): { views: InventoryView[]; pets: Pet[]; schedules: Schedule[]; today: string; loading: boolean } {
  const pets = usePets();
  const items = useLiveQuery(() => inventoryRepo.listActive(), []);
  const schedules = useLiveQuery(() => scheduleRepo.listAll(null), []);
  const today = useToday();
  const loading = pets === undefined || items === undefined || schedules === undefined;
  const views = useMemo(() => {
    if (!pets || !items || !schedules) return [];
    const activeIds = new Set(pets.map((p) => p.id));
    const usable = schedules.filter((s) => activeIds.has(s.petId));
    return items.map((item) => ({ item, estimate: estimateInventory(item, usable, today), petIds: linkedPetIds(item, usable), titles: scheduleTitles(item, schedules) }));
  }, [pets, items, schedules, today]);
  return { views, pets: pets ?? [], schedules: schedules ?? [], today, loading };
}
```

Run: `npx vitest run src/hooks/useInventory.test.tsx`
Expected: PASS。

- [ ] **Step 4: InventoryPage**

```tsx
import { ChevronRight, Package, Plus } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";
import { estimateText } from "@/domain/inventory/format";
import { type InventoryView, useInventory } from "@/hooks/useInventory";

function ItemRow({ view }: { view: InventoryView }) {
  const due = view.estimate?.needsRestock === true;
  return (
    <li className="border-b border-border last:border-b-0">
      <Link to={`/more/inventory/${view.item.id}`} className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2 transition-colors active:bg-muted">
        <span className="min-w-0 flex-1">
          <span className={`block truncate font-semibold ${due ? "text-destructive" : ""}`}>{view.item.name}</span>
          <span className={`block text-sm ${due ? "text-destructive" : "text-muted-foreground"}`}>
            {view.titles.join("、")} · {estimateText(view.estimate)}
          </span>
        </span>
        <ChevronRight size={20} aria-hidden="true" className="text-muted-foreground" />
      </Link>
    </li>
  );
}

function Section({ title, views }: { title: string; views: InventoryView[] }) {
  if (views.length === 0) return null;
  return (
    <section>
      <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{title}</h2>
      <ul className="overflow-hidden rounded-card bg-card shadow-card">
        {views.map((v) => (
          <ItemRow key={v.item.id} view={v} />
        ))}
      </ul>
    </section>
  );
}

export default function InventoryPage() {
  const navigate = useNavigate();
  const { views, pets, schedules, loading } = useInventory();
  if (loading) return <TopBar title="庫存" back />;
  const activeIds = new Set(pets.map((p) => p.id));
  const canAdd = schedules.some((s) => s.active && activeIds.has(s.petId));

  function add() {
    if (canAdd) navigate("/more/inventory/new");
    else toast.error("先建一個提醒排程,再把它用的東西加進來");
  }
  const addButton = (
    <button type="button" onClick={add} aria-label="新增庫存" className="flex size-11 cursor-pointer items-center justify-center rounded-pill text-primary-strong transition-colors active:bg-muted">
      <Plus size={24} />
    </button>
  );

  return (
    <>
      <TopBar title="庫存" back right={addButton} />
      <main className="space-y-5 px-4">
        {views.length === 0 ? (
          <EmptyState
            icon={Package}
            title="還沒有庫存項目"
            description="先建好提醒排程,再把它用的東西加進來;快用完時首頁會出現「該買了」。"
            action={
              <button type="button" onClick={add} className="inline-flex h-11 cursor-pointer items-center rounded-pill bg-primary px-6 font-semibold text-primary-foreground">
                新增庫存
              </button>
            }
          />
        ) : (
          <>
            {pets.map((p) => (
              <Section key={p.id} title={p.name} views={views.filter((v) => v.petIds.length === 1 && v.petIds[0] === p.id)} />
            ))}
            <Section title="共用" views={views.filter((v) => v.petIds.length !== 1)} />
          </>
        )}
      </main>
    </>
  );
}
```

`src/app/router.tsx`:加 `const InventoryPage = lazy(() => import("@/pages/more/InventoryPage"));` 與 `{ path: "inventory", element: <InventoryPage /> },`(放在 schedules 三條之後)。

`src/pages/MorePage.tsx`:匯入 `Package`(lucide),在「提醒設定」列後加 `{ to: "/more/inventory", label: "庫存", icon: Package, hint: "快用完時「該買了」進今日待辦" },`。

- [ ] **Step 5: Verify**

Run: `npm run typecheck && npm run build && npx vitest run src/hooks`
Expected: 乾淨、成功、PASS。`npm run dev` 開 `/more/inventory`:空狀態、沒有排程時按「新增」出現 toast。

- [ ] **Step 6: Commit**

```
git add src/hooks/useInventory.ts src/hooks/useInventory.test.tsx src/pages/more/InventoryPage.tsx src/app/router.tsx src/pages/MorePage.tsx
git commit -m "feat(inventory): inventory list page under 更多"
```

---

### Task 8: 庫存表單頁

**Files:**
- Create: `src/pages/more/inventoryForm.ts`、`src/pages/more/InventoryFormPage.tsx`
- Modify: `src/app/router.tsx`(兩條表單路由)
- Test: `src/pages/more/inventoryForm.test.ts`

**Interfaces:**
- Consumes: Task 1 repo/型別、Task 2 estimate/format/restock、Task 6 `RestockDialog`、Task 7 `useInventory`、`ChoiceChips`、`Field`、`ConfirmDialog`、`toNumberOrUndefined` / `toIntOrUndefined`(`@/components/form/formUtils`)、`templateSummary` 不需要。
- Produces: `inventoryFormSchema`、`InventoryFormValues`、`EMPTY_INVENTORY_FORM: DefaultValues<InventoryFormValues>`、`toFormValues(item, estimate): InventoryFormValues`、`toNewItem(v, today): NewInventoryItem`、`toPatch(v, shownStock: number, today): Partial<NewInventoryItem>`、`suggestedQty(schedule): number | undefined`。

- [ ] **Step 1: Write the failing form tests**

`src/pages/more/inventoryForm.test.ts`:

```ts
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
});

describe("toNewItem / toPatch / toFormValues", () => {
  it("trims the name and counts the stock from today", () => {
    expect(toNewItem(valid, "2026-10-06")).toEqual({ name: "飼料", unit: "g", packageSize: 2000, links: [{ scheduleId: "s1", qtyPerEvent: 50 }], stockQty: 100, stockAt: "2026-10-06", leadDays: 3, expenseCategory: "food" });
  });
  it("shows the estimated remaining rounded to one decimal, and only a changed stock restarts the countdown", () => {
    const shown = toFormValues(item, est);
    expect(shown.stockQty).toBe(33.3);
    expect(toPatch(shown, shown.stockQty, "2026-10-06")).toEqual({ name: "飼料", unit: "g", packageSize: 2000, links: item.links, leadDays: 3, expenseCategory: "food" });
    expect(toPatch({ ...shown, stockQty: 500 }, shown.stockQty, "2026-10-06")).toMatchObject({ stockQty: 500, stockAt: "2026-10-06" });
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
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run src/pages/more/inventoryForm.test.ts`
Expected: FAIL — 模組不存在。

- [ ] **Step 3: inventoryForm.ts**

```ts
import type { DefaultValues } from "react-hook-form";
import { z } from "zod";
import { INVENTORY_UNITS, type InventoryItem, type NewInventoryItem, type Schedule } from "@/data/types";
import { EXPENSE_CATEGORY_CODES } from "@/domain/expense/categories";
import type { InventoryEstimate } from "@/domain/inventory/estimate";

const positive = (what: string) => z.number({ error: `請填${what}` }).positive("要大於 0");

export const inventoryFormSchema = z.object({
  name: z.string().trim().min(1, "請填名稱").max(60, "最多 60 字"),
  unit: z.enum(INVENTORY_UNITS),
  packageSize: positive("一包多少"),
  links: z
    .array(z.object({ scheduleId: z.string().min(1, "請選排程"), qtyPerEvent: positive("每次用量") }))
    .min(1, "至少連結一個排程")
    .superRefine((links, ctx) => {
      const seen = new Set<string>();
      links.forEach((l, i) => {
        if (seen.has(l.scheduleId)) ctx.addIssue({ code: "custom", path: [i, "scheduleId"], message: "這個排程已經連結了" });
        seen.add(l.scheduleId);
      });
    }),
  stockQty: z.number({ error: "請填剩餘量" }).min(0, "不可為負"),
  leadDays: z.int({ error: "請填 0 到 60" }).min(0, "請填 0 到 60").max(60, "請填 0 到 60"),
  expenseCategory: z.enum(EXPENSE_CATEGORY_CODES),
});
export type InventoryFormValues = z.infer<typeof inventoryFormSchema>;

/** Number fields start empty (undefined) so the user sees a blank, not a guess. */
export const EMPTY_INVENTORY_FORM: DefaultValues<InventoryFormValues> = {
  name: "",
  unit: "g",
  links: [{ scheduleId: "", qtyPerEvent: undefined }],
  leadDays: 3,
  expenseCategory: "food",
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Edit form: the stock shown is what is estimated to be left now (rounded), not the number typed last time. */
export function toFormValues(item: InventoryItem, estimate: InventoryEstimate | null): InventoryFormValues {
  return {
    name: item.name,
    unit: item.unit,
    packageSize: item.packageSize,
    links: item.links.map((l) => ({ scheduleId: l.scheduleId, qtyPerEvent: l.qtyPerEvent })),
    stockQty: round1(estimate ? estimate.remaining : item.stockQty),
    leadDays: item.leadDays,
    expenseCategory: item.expenseCategory,
  };
}

export function toNewItem(v: InventoryFormValues, today: string): NewInventoryItem {
  return {
    name: v.name.trim(),
    unit: v.unit,
    packageSize: v.packageSize,
    links: v.links.map((l) => ({ scheduleId: l.scheduleId, qtyPerEvent: l.qtyPerEvent })),
    stockQty: v.stockQty,
    stockAt: today,
    leadDays: v.leadDays,
    expenseCategory: v.expenseCategory,
  };
}

/** Edit patch: the countdown restarts from today only when the shown stock was changed. */
export function toPatch(v: InventoryFormValues, shownStock: number, today: string): Partial<NewInventoryItem> {
  const { stockQty, stockAt, ...rest } = toNewItem(v, today);
  return v.stockQty === shownStock ? rest : { ...rest, stockQty, stockAt };
}

/** A per-event quantity to prefill from the schedule's default content: feeding `amount` or medication `dose`. */
export function suggestedQty(schedule: Schedule): number | undefined {
  const t = schedule.payloadTemplate;
  const v = t?.amount ?? t?.dose;
  return typeof v === "number" && v > 0 ? v : undefined;
}
```

Run: `npx vitest run src/pages/more/inventoryForm.test.ts`
Expected: PASS。

- [ ] **Step 4: InventoryFormPage**

```tsx
import { zodResolver } from "@hookform/resolvers/zod";
import { Package, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { toIntOrUndefined, toNumberOrUndefined } from "@/components/form/formUtils";
import { RestockDialog } from "@/components/inventory/RestockDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { inventoryRepo } from "@/data/repos/inventoryRepo";
import { INVENTORY_UNITS } from "@/data/types";
import { EXPENSE_CATEGORIES } from "@/domain/expense/categories";
import { estimateText } from "@/domain/inventory/format";
import { useInventory } from "@/hooks/useInventory";
import { EMPTY_INVENTORY_FORM, type InventoryFormValues, inventoryFormSchema, suggestedQty, toFormValues, toNewItem, toPatch } from "./inventoryForm";

const input = "h-12 text-base";
const select = "h-12 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export default function InventoryFormPage() {
  const { itemId } = useParams();
  const isEdit = Boolean(itemId);
  const navigate = useNavigate();
  const { views, pets, schedules, today, loading } = useInventory();
  const view = views.find((v) => v.item.id === itemId);
  const form = useForm<InventoryFormValues>({ resolver: zodResolver(inventoryFormSchema), defaultValues: EMPTY_INVENTORY_FORM });
  const links = useFieldArray({ control: form.control, name: "links" });
  const loadedRef = useRef(false);
  /** The stock the edit form was opened with; a different value on save restarts the countdown. */
  const shownStockRef = useRef(0);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [restockOpen, setRestockOpen] = useState(false);

  useEffect(() => {
    if (loadedRef.current || !isEdit || !view) return;
    loadedRef.current = true;
    const values = toFormValues(view.item, view.estimate);
    shownStockRef.current = values.stockQty;
    form.reset(values);
  }, [isEdit, view, form]);

  const err = form.formState.errors;
  const activeIds = new Set(pets.map((p) => p.id));
  const options = schedules.filter((s) => s.active && !s.deletedAt && activeIds.has(s.petId)).map((s) => ({ value: s.id, label: `${pets.find((p) => p.id === s.petId)?.name ?? ""} · ${s.title}` }));
  const chosen = form.watch("links").map((l) => l.scheduleId);

  function pickSchedule(i: number, scheduleId: string) {
    form.setValue(`links.${i}.scheduleId`, scheduleId, { shouldValidate: true, shouldDirty: true });
    const s = schedules.find((x) => x.id === scheduleId);
    const qty = s && suggestedQty(s);
    if (qty !== undefined && form.getValues(`links.${i}.qtyPerEvent`) === undefined) form.setValue(`links.${i}.qtyPerEvent`, qty, { shouldValidate: true });
  }

  async function onSubmit(v: InventoryFormValues) {
    if (isEdit && itemId) await inventoryRepo.update(itemId, toPatch(v, shownStockRef.current, today));
    else await inventoryRepo.add(toNewItem(v, today));
    toast.success(isEdit ? "已更新" : "已新增庫存");
    navigate("/more/inventory");
  }

  async function remove() {
    if (!itemId) return;
    await inventoryRepo.softDelete(itemId);
    toast.success("已刪除庫存項目");
    navigate("/more/inventory");
  }

  if (loading) return <TopBar title="庫存" back />;
  if (isEdit && !view && !loadedRef.current) {
    return (
      <>
        <TopBar title="庫存" back />
        <EmptyState icon={Package} title="找不到這個項目" description="它可能已經被刪除。" />
      </>
    );
  }

  const firstPetId = view?.petIds[0];
  const expensePet = pets.find((p) => p.id === firstPetId);

  return (
    <>
      <TopBar title={isEdit ? "編輯庫存" : "新增庫存"} back />
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 px-4 pb-8">
        <Field label="名稱" htmlFor="inv-name" error={err.name?.message}>
          <Input id="inv-name" className={input} placeholder="皇家處方糧、心絲蟲藥、貓砂…" {...form.register("name")} />
        </Field>

        <Field label="單位" error={err.unit?.message}>
          <Controller control={form.control} name="unit" render={({ field }) => <ChoiceChips ariaLabel="單位" options={INVENTORY_UNITS.map((u) => ({ value: u, label: u }))} value={field.value} onChange={(v) => v && field.onChange(v)} />} />
        </Field>

        <Field label="一包多少" htmlFor="inv-package" error={err.packageSize?.message}>
          <Input id="inv-package" type="number" inputMode="decimal" min="0" step="any" className={input} {...form.register("packageSize", { setValueAs: toNumberOrUndefined })} />
        </Field>

        <div className="space-y-3 rounded-card bg-card p-4 shadow-card">
          <h2 className="font-heading text-base">用這包的排程</h2>
          <p className="text-xs text-muted-foreground">每次打勾用掉多少;兩隻共用就各加一個排程。</p>
          {links.fields.map((f, i) => (
            <div key={f.id} className="flex items-end gap-2">
              <div className="min-w-0 flex-1 space-y-3">
                <Field label={`排程 ${i + 1}`} htmlFor={`inv-link-${i}-schedule`} error={err.links?.[i]?.scheduleId?.message}>
                  <select id={`inv-link-${i}-schedule`} className={select} value={chosen[i] ?? ""} onChange={(e) => pickSchedule(i, e.target.value)}>
                    <option value="">請選排程</option>
                    {options
                      .filter((o) => o.value === chosen[i] || !chosen.includes(o.value))
                      .map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label={`每次用量 ${i + 1}`} htmlFor={`inv-link-${i}-qty`} error={err.links?.[i]?.qtyPerEvent?.message}>
                  <Input id={`inv-link-${i}-qty`} type="number" inputMode="decimal" min="0" step="any" className={input} {...form.register(`links.${i}.qtyPerEvent`, { setValueAs: toNumberOrUndefined })} />
                </Field>
              </div>
              {links.fields.length > 1 && (
                <Button type="button" variant="ghost" className="size-12" aria-label={`刪除排程 ${i + 1}`} onClick={() => links.remove(i)}>
                  <Trash2 size={18} />
                </Button>
              )}
            </div>
          ))}
          {err.links?.message && (
            <p role="alert" className="text-sm text-destructive">
              {err.links.message}
            </p>
          )}
          {links.fields.length < options.length && (
            <Button type="button" variant="outline" className="h-11 rounded-pill" onClick={() => links.append({ scheduleId: "", qtyPerEvent: undefined as unknown as number })}>
              <Plus size={16} /> 加一個排程
            </Button>
          )}
        </div>

        <Field label={isEdit ? "校正剩餘量" : "目前剩餘量"} htmlFor="inv-stock" error={err.stockQty?.message} hint={isEdit && view ? `目前推估:${estimateText(view.estimate)}` : undefined}>
          <Input id="inv-stock" type="number" inputMode="decimal" min="0" step="any" className={input} {...form.register("stockQty", { setValueAs: toNumberOrUndefined })} />
        </Field>

        <Field label="前置天數" htmlFor="inv-lead" error={err.leadDays?.message} hint="用完前幾天提醒該買了">
          <Input id="inv-lead" type="number" inputMode="numeric" min="0" max="60" step="1" className={input} {...form.register("leadDays", { setValueAs: toIntOrUndefined })} />
        </Field>

        <Field label="支出分類" error={err.expenseCategory?.message}>
          <Controller control={form.control} name="expenseCategory" render={({ field }) => <ChoiceChips ariaLabel="支出分類" options={EXPENSE_CATEGORIES.map((c) => ({ value: c.code, label: c.label }))} value={field.value} onChange={(v) => v && field.onChange(v)} />} />
        </Field>

        <Button type="submit" className="h-12 w-full rounded-pill text-base font-semibold" disabled={form.formState.isSubmitting}>
          儲存
        </Button>
        {isEdit && (
          <>
            <Button type="button" variant="outline" className="h-12 w-full rounded-pill text-base font-semibold" onClick={() => setRestockOpen(true)}>
              買了一包
            </Button>
            <Button type="button" variant="ghost" className="h-12 w-full rounded-pill text-base text-destructive" onClick={() => setDeleteOpen(true)}>
              刪除
            </Button>
          </>
        )}
      </form>
      {view && (
        <RestockDialog
          item={restockOpen ? view.item : null}
          estimate={view.estimate}
          expensePet={expensePet ? { id: expensePet.id, name: expensePet.name } : null}
          onClose={() => {
            setRestockOpen(false);
            navigate("/more/inventory");
          }}
        />
      )}
      <ConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} title="刪除這個庫存項目?" description="不會動到排程與紀錄。" confirmLabel="確定刪除" destructive onConfirm={remove} />
    </>
  );
}
```

`src/app/router.tsx`:加 `const InventoryFormPage = lazy(() => import("@/pages/more/InventoryFormPage"));` 與 `{ path: "inventory/new", element: <InventoryFormPage /> }, { path: "inventory/:itemId", element: <InventoryFormPage /> },`。

注意:`RestockDialog` 關閉後導回清單(入庫後表單裡的「校正剩餘量」是舊的推估值,留在頁上會誤導)。

- [ ] **Step 5: Verify**

Run: `npm run typecheck && npm run build && npx vitest run src/pages`
Expected: 乾淨、成功、PASS。`npm run dev`:新增一筆、編輯、買了一包、刪除各走一次,375px 無水平捲動。

- [ ] **Step 6: Commit**

```
git add src/pages/more/inventoryForm.ts src/pages/more/inventoryForm.test.ts src/pages/more/InventoryFormPage.tsx src/app/router.tsx
git commit -m "feat(inventory): add and edit inventory items linked to schedules"
```

---

### Task 9: e2e、文件與規則

**Files:**
- Create: `tests/e2e/inventory.spec.ts`
- Modify: `docs/specs/狗狗健康記錄App-規劃文件-v3.md` §6.6、§9 M5;`CLAUDE.md` 規則段;`docs/superpowers/specs/2026-10-06-m5-inventory-design.md`(兩處與實作對齊:`inventoryRepo.restock` → `update`;名稱欄位不用 `RecentValues`;驗收 #3 的天數)

- [ ] **Step 1: Write the e2e spec**

```ts
import { expect, test, type Page } from "@playwright/test";

async function createPet(page: Page, name: string) {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill(name);
  await page.getByRole("radio", { name: "狗" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);
}

/** Daily 08:00 + 18:00 feeding schedule; picks the pet when there is more than one. */
async function createFeedingSchedule(page: Page, title: string, petName?: string) {
  await page.goto("/more/schedules/new");
  if (petName) await page.getByRole("radio", { name: petName }).click();
  await page.getByRole("radio", { name: "食物" }).click();
  await page.getByLabel("標題").fill(title);
  await page.getByRole("button", { name: "新增時段" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);
}

const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

test("an item linked to a schedule counts down, asks to buy, and a restock records an expense", async ({ page }) => {
  await createPet(page, "小黑");
  await createFeedingSchedule(page, "早餐");

  await page.goto("/more/inventory");
  await expect(page.getByText("還沒有庫存項目")).toBeVisible();
  await page.getByRole("button", { name: "新增庫存" }).first().click();
  await expect(page).toHaveURL(/\/more\/inventory\/new$/);
  await page.getByLabel("名稱").fill("皇家處方");
  await page.getByLabel("一包多少").fill("2000");
  await page.getByLabel("排程 1").selectOption({ label: "小黑 · 早餐" });
  await page.getByLabel("每次用量 1").fill("50");
  await page.getByLabel("目前剩餘量").fill("100");
  expect(await noOverflow(page)).toBe(false);
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/inventory$/);
  await expect(page.getByRole("link", { name: /皇家處方/ })).toContainText("早餐 · 約剩 1 天");
  expect(await noOverflow(page)).toBe(false);

  await page.goto("/");
  const box = page.getByRole("checkbox", { name: "該買 皇家處方 了" });
  await expect(box).toBeVisible();
  await box.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("包數")).toHaveValue("1");
  await dialog.getByLabel("金額(元,可留空)").fill("500");
  await dialog.getByRole("button", { name: "確定入庫" }).click();
  await expect(dialog).toBeHidden();
  await expect(box).toHaveCount(0);

  await page.goto("/expense");
  await expect(page.getByRole("list", { name: "支出明細" }).getByRole("button", { name: /皇家處方.*\$500/ })).toBeVisible();

  await page.goto("/more/inventory");
  await expect(page.getByRole("link", { name: /皇家處方/ })).toContainText("約剩 21 天");
});

test("two pets share one package; the row is unassigned and shows in every scope", async ({ page }) => {
  await createPet(page, "小黑");
  await createPet(page, "小白");
  await createFeedingSchedule(page, "早餐", "小黑");
  await createFeedingSchedule(page, "早餐", "小白");

  await page.goto("/more/inventory/new");
  await page.getByLabel("名稱").fill("大包飼料");
  await page.getByLabel("一包多少").fill("10000");
  await page.getByLabel("排程 1").selectOption({ label: "小黑 · 早餐" });
  await page.getByLabel("每次用量 1").fill("100");
  await page.getByRole("button", { name: "加一個排程" }).click();
  await page.getByLabel("排程 2").selectOption({ label: "小白 · 早餐" });
  await page.getByLabel("每次用量 2").fill("50");
  await page.getByLabel("目前剩餘量").fill("600");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/inventory$/);
  await expect(page.getByRole("heading", { name: "共用" })).toBeVisible();
  await expect(page.getByRole("link", { name: /大包飼料/ })).toContainText("約剩 2 天");

  await page.goto("/");
  await page.getByRole("button", { name: "全部" }).click();
  const row = page.getByRole("checkbox", { name: "該買 大包飼料 了(小黑、小白共用)" });
  await expect(row).toBeVisible();
  await page.getByRole("group", { name: "切換寵物" }).getByRole("button", { name: "小白" }).click();
  await expect(row).toBeVisible();
});

test("deactivating the only linked schedule removes the estimate and the todo", async ({ page }) => {
  await createPet(page, "小黑");
  await createFeedingSchedule(page, "早餐");
  await page.goto("/more/inventory/new");
  await page.getByLabel("名稱").fill("皇家處方");
  await page.getByLabel("一包多少").fill("2000");
  await page.getByLabel("排程 1").selectOption({ label: "小黑 · 早餐" });
  await page.getByLabel("每次用量 1").fill("50");
  await page.getByLabel("目前剩餘量").fill("0");
  await page.getByRole("button", { name: "儲存" }).click();
  await page.goto("/");
  await expect(page.getByRole("checkbox", { name: "該買 皇家處方 了" })).toBeVisible();

  await page.goto("/more/schedules");
  await page.getByRole("link", { name: /早餐/ }).click();
  await page.getByRole("switch", { name: "啟用" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);

  await page.goto("/more/inventory");
  await expect(page.getByRole("link", { name: /皇家處方/ })).toContainText("早餐(已停用) · 排程已停用,無法推估");
  await page.goto("/");
  await expect(page.getByRole("checkbox", { name: "該買 皇家處方 了" })).toHaveCount(0);
});
```

「約剩 2 天」:600 ÷ (100×2 + 50×2) = 2。「約剩 21 天」:入庫當天剩餘仍是 100,加 2000 後 2100 ÷ 100 = 21。Playwright 的 `name` 預設是子字串比對,所以首頁切換列(`role="group"`「切換寵物」)的寵物按鈕用寵物名就找得到。

- [ ] **Step 2: Run the e2e spec**

Run: `npx playwright test tests/e2e/inventory.spec.ts`
Expected: 3 passed。失敗時先看 `test-results/*/error-context.md` 的 accessibility snapshot 修正 locator,再查程式。

- [ ] **Step 3: Docs**

1. 規劃文件 v3 §6.6 的 `inventory_items` 段落改成:

```
**inventory(庫存,M5 已實作)**:name, unit('g' / 'ml' / '顆' / '包' / '片'), packageSize, links[{ scheduleId, qtyPerEvent }](一個以上;多隻寵物共用就連多個排程), stockQty, stockAt(推估基準日), leadDays(到貨前置), expenseCategory(入庫建支出用), lastPurchasedAt。推算:每日消耗 = Σ qtyPerEvent × 該排程每日次數;剩餘 = stockQty − 每日消耗 × 自 stockAt 經過天數;建議購買日 = 用完日 − leadDays。不扣實際紀錄。
```

2. 規劃文件 §9 M5 的「庫存與採購提醒」列加「(已實作,見 `docs/superpowers/specs/2026-10-06-m5-inventory-design.md`)」。
3. `CLAUDE.md` 規則段加一行:

```
- 庫存不扣紀錄:剩餘量由 `src/domain/inventory/estimate.ts` 照連結排程(可多條,每日消耗加總)按日推估,UI 經 `useInventory`;入庫 = `inventoryRepo.update(id, restockPatch(...))`,支出由 `RestockDialog` 另建 `expense` 紀錄;刪排程經 `inventoryRepo.unlinkSchedule` 拿掉連結。`inventory` 是同步表(`SYNC_TABLES`)也在備份裡。
```

4. 設計文件:§2 的 `restock(id, patch)` 改成「入庫走 `update`」;§5 名稱欄位拿掉 `RecentValues`(該元件綁定紀錄表單型別);§1.3 第 3 點「約剩 20 天(2000 ÷ 100)」改「約剩 21 天((100 + 2000) ÷ 100)」。

- [ ] **Step 4: Full gates**

Run: `npm run typecheck && npm run test && npm run build && npm run test:e2e`
Expected: 全過(單元 ≥ 544 + 新增;e2e 75 + 3)。

- [ ] **Step 5: Commit**

```
git add tests/e2e/inventory.spec.ts docs/specs/狗狗健康記錄App-規劃文件-v3.md CLAUDE.md docs/superpowers/specs/2026-10-06-m5-inventory-design.md
git commit -m "test(inventory): e2e for restock flow, shared items and inactive schedules; docs"
```

---

## 執行後

- 部署前:`npx wrangler deploy --dry-run`(Worker 只多了共用常數),再由使用者 `! npm run deploy`;回滾目標 `a162447f`。
- 手機驗收:設計文件 §1.3 第 2–10 點;另加「提醒細節顯示」(`ac1942b`):新增提醒時預設內容區塊已展開、首頁待辦列與提醒清單顯示細節。

## 執行紀錄(2026-10-06,Native)

- 九個 task 依序完成於 main `b7eee7b`…`8f4301e`;每個 task 先看測試 RED 再 GREEN。
- 執行中的裁決:Worker push 測試移到 suite 最後(前面測試斷言絕對 rev);Task 7/8 的手動 `npm run dev` 檢查以 e2e 取代(編輯頁「校正剩餘量」與「刪除」留給手機驗收)。
- 獨立 review(Opus,整支 diff):1 Critical、4 Important、7 Minor。修正於 `0edac92`:名稱上限 40 字(入庫寫進支出「品項」,備份還原會驗證);編輯頁每次存檔都從表單上的值重新起算(改連結/用量不回溯);表單保留並標示停用/已刪除的連結;編輯頁「買了一包」取消不離開;`startDate` 在未來的排程不扣庫存。
- 不修的裁決:舊版 PWA 遇到不認識的同步表會停住(cursor 不動,更新後自動恢復)——跳過會讓那些列永遠拉不回來,所以保留;部署備註要求家庭內所有裝置先更新。
- 延後的 minors:只連封存寵物/全部連結已刪除的項目落在「共用」組且文字誤導;金額 0 的提示與瀏覽器無法解析的數字輸入視為空白;`TodoList` 重算 estimate;`Group` 註解未更新、備份橫幅在全部寵物檢視時移到最上面、日曆頁今天也會出現「該買了」;共用 e2e 未驗證「在最上面」、編輯頁校正/刪除無 e2e;表單送出無 try/catch。
- spec 層待使用者裁示:排程停用/改規則會回溯套用到 `stockAt`(停用一週再啟用會補扣那一週)。
- Gates at `0edac92`:typecheck 乾淨、單元 583、build 成功、e2e 78。
