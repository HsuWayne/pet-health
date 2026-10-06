# M5 庫存與採購提醒 設計文件

日期:2026-10-06
依據:`docs/specs/狗狗健康記錄App-規劃文件-v3.md` §6.6(inventory_items 模型)、§9 M5「庫存與採購提醒:第 6.6 章模型;『該買了』進今日待辦」。
前置狀態:M0–M4 與常用詞 chips 已上線(`a162447f`,main `7c09d97`)。本文件是 M5 四項裡的第一項,其餘三項(皮膚熱區圖、玩具箱、出去玩 GPS)各自另寫。

## 1. 目標與範圍

讓固定消耗的東西(飼料、處方糧、藥、貓砂、保健品)在快用完之前出現在首頁待辦「該買了」,打勾就入庫並順手記一筆支出。剩餘量**照排程按日推估**,不查紀錄表:使用者漏餵一餐不會反映,但不依賴有沒有打勾,也不用每次餵食時更新庫存。

### 1.1 做

| # | 項目 |
|---|---|
| 1 | 新資料表 `inventory`:每個項目連結一個排程,照排程反推每日消耗、可用天數、建議購買日 |
| 2 | 首頁待辦多一種列「該買了」:只出現在今天,打勾開「入庫」對話框(包數、金額可留空),確定後入庫,有金額就建一筆支出紀錄 |
| 3 | 更多 → 庫存:依寵物分組的清單頁;新增 / 編輯 / 刪除項目;編輯頁有「買了一包」與「校正剩餘量」 |
| 4 | `inventory` 走既有同步協定(`SYNC_TABLES` 加一項)與備份格式(`SCHEMA_VERSION` 7) |
| 5 | 刪除排程時連結的庫存項目一併軟刪除 |
| 6 | 規劃文件 v3 §6.6、§9 與 `CLAUDE.md` 改成與本文件一致 |

### 1.2 不做

- 照實際打勾的紀錄扣庫存(使用者選了按日推估;以後要改只動 `src/domain/inventory/`)。
- 沒有連結排程的庫存項目(沒有排程就無法推估,也就不會有「該買了」;這種東西直接記支出就好)。
- 多隻寵物共用一個項目(每個項目掛在連結排程的寵物下,與規劃文件 §6 一致)。
- 多個包裝規格、價格歷史、購買地點、庫存變動紀錄。
- 行事曆(ICS)裡的採購提醒:待辦只在 App 內;ICS 不動。
- 推播。

### 1.3 驗收

1. `npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e` 全過。
2. 建一個每天兩次的餵食排程,再建庫存「剩餘 100 g、每次 50 g、一包 2000 g、前置 3 天」:庫存頁顯示「約剩 1 天」,首頁今天出現「該買 ○○ 了」。
3. 打勾填 1 包、500 元:待辦消失,支出頁多一筆「○○ 500 元」(分類 = 項目的分類),庫存頁改顯示約剩 20 天(2000 ÷ 100)。
4. 打勾只填包數、金額留空:入庫但不建支出。
5. 把連結的排程停用:庫存頁該項目顯示「排程已停用,無法推估」,首頁不出現「該買了」;重新啟用後恢復。
6. 刪除排程:庫存頁該項目消失。
7. 備份匯出含庫存;還原到空機後庫存頁內容相同;舊版(沒有 `inventory` 的)備份仍能還原。
8. 兩台裝置同一家庭:A 建項目、B 看得到;B 入庫、A 的天數跟著變。
9. 375px 寬庫存頁與表單沒有水平捲動,內容不被 Tab 列遮住。

## 2. 資料模型

`src/data/types.ts`:

```ts
export const INVENTORY_UNITS = ["g", "ml", "顆", "包", "片"] as const;
export type InventoryUnit = (typeof INVENTORY_UNITS)[number];

export interface InventoryItem {
  id: string;
  petId: string;            // copied from the linked schedule at create time
  scheduleId: string;       // the schedule whose occurrences consume this item
  name: string;             // 1–60 chars
  unit: InventoryUnit;
  packageSize: number;      // > 0, one package in `unit`
  qtyPerEvent: number;      // > 0, used per schedule occurrence
  stockQty: number;         // >= 0, the quantity on hand at `stockAt`
  stockAt: string;          // YYYY-MM-DD the estimate counts down from (create, restock, correction)
  leadDays: number;         // 0–60 integer, days before run-out to show "buy"; default 3
  expenseCategory: ExpenseCategory; // category of the expense a restock creates; default "food"
  lastPurchasedAt?: string; // YYYY-MM-DD
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  dirty: Dirty;
  rev?: number;
}
export type NewInventoryItem = Omit<InventoryItem, "id" | "createdAt" | "updatedAt" | "deletedAt" | "dirty" | "rev">;
```

與規劃文件 §6.6 的差異:多 `stockAt`(推估基準日;文件只有 `lastPurchasedAt`,但校正剩餘量時不是購買)與 `expenseCategory`(入庫建支出用);`petId` 由排程決定不另外選。

Dexie 第 7 版(`src/data/db.ts`):其他表不變,加 `inventory: "id, petId, scheduleId, updatedAt, dirty"`。`SCHEMA_VERSION = 7`。

`src/data/repos/inventoryRepo.ts`(比照 `scheduleRepo`):`add`、`update`、`softDelete`、`get`、`listActive(petId | null)`(未刪除,依 `createdAt` 排序)、`listBySchedule(scheduleId)`、`restock(id, packs, today)`。`restock` 的語意見 §4。每次寫入 `dirty: 1`。

`scheduleRepo.softDelete(id)` 多一步:同一個交易內把 `listBySchedule(id)` 的項目都軟刪除。`scheduleRepo.update(id, patch)` 的 `patch.petId` 與現值不同時,同一交易內把這些項目的 `petId` 改成新值(見 §7)。

## 3. 計算(`src/domain/inventory/estimate.ts`,純函式)

```ts
/** Average occurrences per day of a schedule rule. */
export function dailyOccurrences(rule: ScheduleRule): number
// daily: times.length; weekly: weekdays.length / 7; interval: 1 / everyDays;
// monthly: 1 / (30 * (everyMonths ?? 1)); once: 0

export interface InventoryEstimate {
  dailyUse: number;     // qtyPerEvent * dailyOccurrences
  remaining: number;    // max(0, stockQty - dailyUse * daysSince(stockAt, today))
  daysLeft: number;     // remaining / dailyUse, floored; Infinity when dailyUse is 0
  runOutDay: string;    // today + daysLeft (YYYY-MM-DD)
  buyBy: string;        // runOutDay - leadDays
  needsRestock: boolean; // today >= buyBy
}

/** null when the schedule is missing, inactive, soft-deleted, or ended before today. */
export function estimateInventory(item: InventoryItem, schedule: Schedule | undefined, today: string): InventoryEstimate | null
```

- 經過天數用 `dayKey` 差(整數天),`stockAt` 之後的當天算 0 天。
- `dailyUse` 為 0(規則是 `once`)→ `daysLeft = Infinity`,`needsRestock = false`,頁面顯示「單次排程,無法推估」;表單不擋 once(排程以後可能改)。
- `remaining` 用完(0)時 `daysLeft = 0`、`runOutDay = today`、`needsRestock = true`。
- 排程 `endDate < today` 或 `scheduleEnded` 為真 → `null`。
- 顯示用的格式化(「約剩 N 天」「到 M/D」「已用完」)放同目錄 `format.ts`。

`src/domain/inventory/restock.ts`:

```ts
/** The row patch for "bought `packs` packages today": the estimate's remaining plus the new stock, counted from today. */
export function restockPatch(item: InventoryItem, estimate: InventoryEstimate | null, packs: number, today: string): Partial<NewInventoryItem>
// stockQty = (estimate?.remaining ?? item.stockQty) + packs * item.packageSize; stockAt = today; lastPurchasedAt = today
```

## 4. 待辦整合

`src/domain/todo/buildTodos.ts`:

- `TodoItem.kind` 加 `"restock"`;新欄位 `inventoryId?: string`、`subtitle?: string`。
- `BuildTodosInput` 加 `inventory: InventoryItem[]`(排程用既有的 `schedules` 比對 `scheduleId`;停用的排程不在 `schedules` 裡,自然得到 `null`)。
- 只在 `day === today` 產生:每個 `estimateInventory(...)?.needsRestock` 的項目一列,`key = restock:<itemId>:<today>`、`title = 該買 <name> 了`、`subtitle = 約剩 N 天 | 已用完`、`petId = item.petId`、`done: false`、`overdue: false`、`editable: true`。
- 排序:`KIND_RANK` 為 anniversary 0、backup 1、restock 2、schedule 3;restock 彼此依 `daysLeft` 升冪再依寵物順序。
- `dueScheduleCount` / `nextDueAt` 只看 `schedule` 列(不變):圖示徽章不算採購。

`src/hooks/useTodos.ts`:多一個 `useLiveQuery(() => inventoryRepo.listActive(petQuery))`,傳進 `buildTodos`;回傳值多 `inventory: InventoryItem[]`。

`src/components/todo/TodoList.tsx`:

- restock 列:`ShoppingCart` 圖示(lucide)代替 CategoryDot、標題、灰字副標;Checkbox 打勾開 `RestockDialog`。
- `src/components/inventory/RestockDialog.tsx`:包數(整數 ≥ 1,預設 1)、金額(整數元,可留空)、「確定入庫」。確定後呼叫 `inventoryRepo.restock(item.id, packs, today)`;有金額再 `recordRepo.add({ petId, type: "expense", occurredAt: nowIso(), photoIds: [], payload: { amount, category: item.expenseCategory, item: item.name }, source: "manual" })`。兩步不在同一交易(records 與 inventory 分屬不同表,失敗各自 toast);支出建立失敗時庫存已入,提示「已入庫,但支出沒記成」。取消對話框 → 不打勾。
- 沒有「取消打勾」:入庫後列消失;反悔去庫存頁「校正剩餘量」。
- 編輯頁的「買了一包」按鈕共用同一個 `RestockDialog`。

## 5. 頁面

路由(與 `/more/schedules` 同層):`/more/inventory`、`/more/inventory/new`、`/more/inventory/:id`。`MorePage` 的清單在「提醒設定」之後加 `{ to: "/more/inventory", label: "庫存", icon: Package, hint: "該買了會進今日待辦" }`。

**清單頁 `src/pages/more/InventoryPage.tsx`**:`useInventory(selection)` hook(`inventoryRepo.listActive` + `scheduleRepo.listAll` + `useToday`,算好 estimate),依寵物分組(比照 `SchedulesPage`),每列:名稱、灰字「排程標題 · 約剩 N 天(到 M/D)」;`needsRestock` 用 `text-destructive`;estimate 為 null 顯示「排程已停用,無法推估」。空狀態「還沒有庫存項目」+ 說明「先建好提醒排程,再把它用的東西加進來」。右上「新增」(沒有啟用中的排程時按了提示先建排程)。

**表單頁 `src/pages/more/InventoryFormPage.tsx` + `inventoryForm.ts`**(zod schema、`toNewItem`、`toPatch`,比照 `scheduleForm.ts`):

| 欄位 | 控制項 | 規則 |
|---|---|---|
| 連結排程 | select,列全部寵物的啟用中排程「寵物名 · 排程標題」 | 必填;編輯時可改 |
| 名稱 | Input + `RecentValues`(type `"expense"`、field `"item"`,跨寵物)| 1–60 字 |
| 單位 | ChoiceChips | 五選一,預設 g |
| 一包多少 | number | > 0 |
| 每次用量 | number | > 0;選排程時若型別預設內容有數值的 `amount`(餵食)或 `dose`(用藥)且表單仍是空的,帶入 |
| 目前剩餘量 | number | ≥ 0;新增時必填;編輯頁標成「校正剩餘量」,預設顯示目前推估值,改了才更新 `stockQty` 與 `stockAt` |
| 前置天數 | number | 0–60 整數,預設 3 |
| 支出分類 | ChoiceChips(`EXPENSE_CATEGORIES`)| 預設 food |

編輯頁底部:「買了一包」(開 `RestockDialog`)、「刪除」(`ConfirmDialog`,軟刪除)。存檔後回清單頁。

## 6. 同步與備份

- `src/domain/sync/types.ts`:`SYNC_TABLES = ["pets", "records", "schedules", "inventory"]`。Worker 共用這個常數;`sync_rows.table_name` 是自由文字,D1 不加 migration。`worker/sync/routes.ts` 的 records 專屬邏輯(`occurrenceKey` 去重)不碰 inventory。
- `src/data/repos/syncRepo.ts`:`SYNC_STORES` 與 `wipeLocal` 加 `db.inventory`。
- `src/domain/backup/schema.ts`:`inventorySchema`(欄位同 §2,不含 `dirty/rev`)、`backupDataSchema.inventory: z.array(inventorySchema).default([])`、`counts.inventory` optional。`pack.ts` 填 counts;`unpack.ts` 檢查 id 重複與 `petId`/`scheduleId` 是否存在於同一份備份;`backupRepo` 匯出含 inventory、還原 `bulkAdd` 加 `dirty: 1`。
- 合併規則不變(整列 `updatedAt` 後寫入贏)。兩台同時入庫會有一台的入庫被蓋掉;接受(見規劃文件 §16.6 的既有取捨),清單頁的數字會讓使用者看出來再校正。

## 7. 錯誤與邊界

- 連結的排程被另一台裝置刪除(同步拉下 `deletedAt`):本機項目不會自動刪(`scheduleRepo.softDelete` 只在本機動作時跑);清單頁顯示「排程已刪除」,estimate 為 null,無待辦;使用者可改連結或刪除。
- 排程換了寵物(排程表單編輯時可以改寵物):`scheduleRepo.update` 的 patch 帶了不同的 `petId` 時,同一交易內把 `listBySchedule(id)` 的項目一併改成新的 `petId`(`dirty: 1`),清單頁與待辦跟著換寵物。
- `stockAt` 在未來(手機時鐘回撥):經過天數取 `max(0, …)`。
- 表單數值用 `toNumberOrUndefined`,空字串視為未填。
- 已封存的寵物:`usePets` 本來就不含,其排程與庫存不進待辦與清單。

## 8. 測試

單元(Vitest):
- `estimate.test.ts`:五種規則的 `dailyOccurrences`;`estimateInventory` 的當天、經過 N 天、用完、`leadDays` 邊界(`today === buyBy` 為真)、once 規則、停用/結束/缺排程 → null。
- `restock.test.ts`:有 estimate 時從 remaining 加、無 estimate 時從 `stockQty` 加、`stockAt`/`lastPurchasedAt` = today。
- `buildTodos.test.ts`:restock 列只在今天、排序在生日之後排程之前、停用排程不產生、`dueScheduleCount` 不算它。
- `inventoryRepo.test.ts`:CRUD、`restock`、`scheduleRepo.softDelete` 連帶軟刪。
- `inventoryForm.test.ts`:schema 邊界與 `toNewItem`/`toPatch`。
- `backup.test.ts` / `backupRepo.test.ts`:往返含 inventory;沒有 `inventory` 的舊備份能還原。
- `syncRepo.test.ts`:inventory 列 collectDirty / applyPulled / wipeLocal。
- Worker:`worker/sync/*.test.ts` 加 inventory 列 push/pull 一例。

e2e(Playwright,375px):`tests/e2e/inventory.spec.ts`
1. 建餵食排程(每天 08:00、18:00)→ 更多 → 庫存 → 新增:連結該排程、名稱「皇家處方」、每次 50、一包 2000、剩餘 100、前置 3 → 清單顯示「約剩 1 天」。
2. 首頁今天出現「該買 皇家處方 了」;打勾 → 對話框填 1 包、500 元 → 列消失;支出頁多一筆 500 元「皇家處方」;庫存頁顯示約剩 20 天。
3. 停用排程 → 庫存頁顯示無法推估、首頁無該列。
4. `noOverflow` 檢查清單頁與表單頁。

手機驗收(另列給使用者):iPhone 建項目 → 隔天看待辦;兩台裝置同步;備份還原。

## 9. 文件同步

- 規劃文件 v3 §6.6 的 inventory_items 改成 §2 的欄位(加 `stockAt`、`expenseCategory`,拿掉「屆時實作」);§9 M5 標記庫存已實作。
- `CLAUDE.md` 規則段加:「庫存不扣紀錄:剩餘量由 `src/domain/inventory/estimate.ts` 照連結排程按日推估,UI 經 `useInventory`;入庫走 `inventoryRepo.restock`,支出由 `RestockDialog` 另建 `expense` 紀錄。`inventory` 是同步表(`SYNC_TABLES`)也在備份裡。」
