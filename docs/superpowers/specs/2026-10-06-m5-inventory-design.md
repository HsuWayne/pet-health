# M5 庫存與採購提醒 設計文件

日期:2026-10-06
依據:`docs/specs/狗狗健康記錄App-規劃文件-v3.md` §6.6(inventory_items 模型)、§9 M5「庫存與採購提醒:第 6.6 章模型;『該買了』進今日待辦」。
前置狀態:M0–M4 與常用詞 chips 已上線(`a162447f`);提醒細節顯示(`ac1942b`)在 main 未部署,與本功能一起部署驗收。本文件是 M5 四項裡的第一項,其餘三項(皮膚熱區圖、玩具箱、出去玩 GPS)各自另寫。

## 1. 目標與範圍

讓固定消耗的東西(飼料、處方糧、藥、貓砂、保健品)在快用完之前出現在首頁待辦「該買了」,打勾就入庫並順手記一筆支出。剩餘量**照排程按日推估**,不查紀錄表:使用者漏餵一餐不會反映,但不依賴有沒有打勾,也不用每次餵食時更新庫存。一個項目可以連結多個排程(兩隻狗共用一包飼料,各自的用量不同),每日消耗是各排程的加總。

### 1.1 做

| # | 項目 |
|---|---|
| 1 | 新資料表 `inventory`:每個項目連結一個以上的排程(每條連結各有每次用量),照排程反推每日消耗、可用天數、建議購買日 |
| 2 | 首頁待辦多一種列「該買了」:只出現在今天,打勾開「入庫」對話框(包數、金額可留空),確定後入庫,有金額就建一筆支出紀錄 |
| 3 | 更多 → 庫存:清單頁(只連一隻寵物的項目放該寵物下,連多隻的放「共用」組);新增 / 編輯 / 刪除項目;編輯頁有「買了一包」與「校正剩餘量」 |
| 4 | `inventory` 走既有同步協定(`SYNC_TABLES` 加一項)與備份格式(`SCHEMA_VERSION` 7) |
| 5 | 刪除排程時拿掉項目裡指向它的連結;項目一條連結都不剩時一併軟刪除 |
| 6 | 規劃文件 v3 §6.6、§9 與 `CLAUDE.md` 改成與本文件一致 |

### 1.2 不做

- 照實際打勾的紀錄扣庫存(使用者選了按日推估;以後要改只動 `src/domain/inventory/`)。
- 沒有連結排程的庫存項目(沒有排程就無法推估,也就不會有「該買了」;這種東西直接記支出就好)。
- 同一個項目連同一個排程兩次(表單擋掉;還原備份時視為格式錯誤)。
- 多個包裝規格、價格歷史、購買地點、庫存變動紀錄。
- 行事曆(ICS)裡的採購提醒:待辦只在 App 內;ICS 不動。
- 推播。

### 1.3 驗收

1. `npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e` 全過。
2. 建一個每天兩次的餵食排程,再建庫存「剩餘 100 g、每次 50 g、一包 2000 g、前置 3 天」:庫存頁顯示「約剩 1 天」,首頁今天出現「該買 ○○ 了」。
3. 打勾填 1 包、500 元:待辦消失,支出頁多一筆「○○ 500 元」(分類 = 項目的分類),庫存頁改顯示約剩 21 天((100 + 2000) ÷ 100)。
4. 打勾只填包數、金額留空:入庫但不建支出。
5. 兩隻狗各一個每天兩次的餵食排程,一個項目連結兩條(每次 100 g 與 50 g)、剩餘 3000 g:庫存頁在「共用」組顯示約剩 10 天;首頁「全部寵物」檢視時列在最上面且標題含兩隻名字;切到任一隻也看得到。
6. 把連結的排程停用:只剩那條時庫存頁該項目顯示「排程已停用,無法推估」、首頁不出現「該買了」;還有別條時天數依剩下的排程重算。重新啟用後恢復。
7. 刪除排程:只連它的項目從庫存頁消失;連多條的項目少掉那條連結。
8. 備份匯出含庫存;還原到空機後庫存頁內容相同;舊版(沒有 `inventory` 的)備份仍能還原。
9. 兩台裝置同一家庭:A 建項目、B 看得到;B 入庫、A 的天數跟著變。
10. 375px 寬庫存頁與表單沒有水平捲動,內容不被 Tab 列遮住。

## 2. 資料模型

`src/data/types.ts`:

```ts
export const INVENTORY_UNITS = ["g", "ml", "顆", "包", "片"] as const;
export type InventoryUnit = (typeof INVENTORY_UNITS)[number];

/** One schedule that consumes the item; its pet is the schedule's pet. */
export interface InventoryLink {
  scheduleId: string;
  qtyPerEvent: number;      // > 0, used per occurrence of that schedule
}

export interface InventoryItem {
  id: string;
  name: string;             // 1–40 chars (copied into the expense record's `item`, whose limit is 40)
  unit: InventoryUnit;
  packageSize: number;      // > 0, one package in `unit`
  links: InventoryLink[];   // >= 1, distinct scheduleIds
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

與規劃文件 §6.6 的差異:`scheduleId` + `qtyPerEvent` 變成 `links` 陣列(多寵物共用);沒有 `petId`(寵物從連結的排程即時推得);多 `stockAt`(推估基準日;校正剩餘量時不是購買)與 `expenseCategory`(入庫建支出用)。

Dexie 第 7 版(`src/data/db.ts`):其他表不變,加 `inventory: "id, updatedAt, dirty"`(`links` 是陣列不建索引;清單一次讀全部,量很小)。`SCHEMA_VERSION = 7`。

`src/data/repos/inventoryRepo.ts`(比照 `scheduleRepo`):`add`、`update`、`softDelete`、`get`、`listActive()`(未刪除,依 `createdAt` 排序)、`unlinkSchedule(scheduleId)`(把每個未刪除項目裡指向它的連結拿掉;拿掉後 `links` 為空的項目軟刪除;都設 `dirty: 1`)。

`scheduleRepo.softDelete(id)` 多一步:同一個交易內呼叫 `inventoryRepo.unlinkSchedule(id)`(交易範圍含 `db.inventory`)。

## 3. 計算(`src/domain/inventory/estimate.ts`,純函式)

```ts
/** Average occurrences per day of a schedule rule. */
export function dailyOccurrences(rule: ScheduleRule): number
// daily: times.length; weekly: weekdays.length / 7; interval: 1 / everyDays;
// monthly: 1 / (30 * (everyMonths ?? 1)); once: 0

export interface InventoryEstimate {
  dailyUse: number;     // sum over links whose schedule is usable of qtyPerEvent * dailyOccurrences
  remaining: number;    // max(0, stockQty - dailyUse * daysSince(stockAt, today))
  daysLeft: number;     // floor(remaining / dailyUse); Infinity when dailyUse is 0
  runOutDay: string;    // today + daysLeft (YYYY-MM-DD)
  buyBy: string;        // runOutDay - leadDays
  needsRestock: boolean; // today >= buyBy
}

/** A schedule counts when it exists, is active, not soft-deleted, has started (startDate <= today) and has not ended before today. */
export function usableSchedule(schedule: Schedule | undefined, today: string): schedule is Schedule

/** null when none of the item's linked schedules is usable. `schedules` may hold every active schedule; links are matched by id. */
export function estimateInventory(item: InventoryItem, schedules: Schedule[], today: string): InventoryEstimate | null

/** Distinct pet ids of the item's linked schedules (usable or not), in link order. */
export function linkedPetIds(item: InventoryItem, schedules: Schedule[]): string[]
```

- 經過天數用 `dayKey` 差(整數天),`stockAt` 之後的當天算 0 天;`stockAt` 在未來(時鐘回撥)取 `max(0, …)`。
- 可用的排程都是 `once`(`dailyUse` 為 0)→ `daysLeft = Infinity`,`needsRestock = false`,頁面顯示「單次排程,無法推估」;表單不擋 once(排程以後可能改)。
- `remaining` 用完(0)時 `daysLeft = 0`、`runOutDay = today`、`needsRestock = true`。
- 顯示用的格式化(「約剩 N 天」「到 M/D」「已用完」「排程已停用,無法推估」)放同目錄 `format.ts`。

`src/domain/inventory/restock.ts`:

```ts
/** The row patch for "bought `packs` packages today": the estimate's remaining plus the new stock, counted from today. */
export function restockPatch(item: InventoryItem, estimate: InventoryEstimate | null, packs: number, today: string): Partial<NewInventoryItem>
// stockQty = (estimate?.remaining ?? item.stockQty) + packs * item.packageSize; stockAt = today; lastPurchasedAt = today
```

## 4. 待辦整合

`src/domain/todo/buildTodos.ts`:

- `TodoItem.kind` 加 `"restock"`;新欄位 `inventoryId?: string`、`subtitle?: string`。
- `BuildTodosInput` 加 `inventory: InventoryItem[]`、`allSchedules: Schedule[]`(推估用,全部啟用中的排程,不受目前選的寵物影響;既有的 `schedules` 仍是範圍內的排程列用)與 `allPets: Pet[]`(全部未封存的寵物,共用標題裡的名字與封存過濾用;既有的 `pets` 仍是範圍內的)。
- 只在 `day === today` 產生:每個 `estimateInventory(item, allSchedules, today)?.needsRestock` 且 `linkedPetIds` 與範圍內 `pets` 有交集的項目一列。`key = restock:<itemId>:<today>`、`done: false`、`overdue: false`、`editable: true`、`subtitle = 約剩 N 天 | 已用完`。連結的寵物只有一隻 → `petId` 是那隻、`title = 該買 <name> 了`;多隻 → `petId = null`(「全部寵物」檢視時放最上面、不分組)、`title = 該買 <name> 了(<寵物名>、<寵物名>共用)`。
- 排序:`KIND_RANK` 為 anniversary 0、backup 1、restock 2、schedule 3;restock 彼此依 `daysLeft` 升冪再依寵物順序(`petId` null 排最前)。
- `dueScheduleCount` / `nextDueAt` 只看 `schedule` 列(不變):圖示徽章不算採購。

`src/hooks/useTodos.ts`:多兩個 `useLiveQuery`(`inventoryRepo.listActive()`、`scheduleRepo.listActive(null)`),連同 `usePets()` 的全部寵物傳進 `buildTodos`;回傳值多 `inventory: InventoryItem[]`、`allSchedules: Schedule[]`。

`src/components/todo/TodoList.tsx`:

- restock 列:`ShoppingCart` 圖示(lucide)代替 CategoryDot、標題、灰字副標;Checkbox 打勾開 `RestockDialog`。`Group` 的分組邏輯不變(`petId` null 的列和備份列一樣沒有子標題)。
- `src/components/inventory/RestockDialog.tsx`:包數(整數 ≥ 1,預設 1)、金額(整數元,可留空)、「確定入庫」。確定後呼叫 `inventoryRepo.update(item.id, restockPatch(...))`;有金額再 `recordRepo.add({ petId, type: "expense", occurredAt: nowIso(), photoIds: [], payload: { amount, category: item.expenseCategory, item: item.name }, source: "manual" })`,`petId` 取 `linkedPetIds` 的第一隻(支出掛一隻就好;共用的對話框註明「支出記在 <寵物名> 下」)。兩步不在同一交易(records 與 inventory 分屬不同表,失敗各自 toast);支出建立失敗時庫存已入,提示「已入庫,但支出沒記成」。取消對話框 → 不打勾。
- 沒有「取消打勾」:入庫後列消失;反悔去庫存頁「校正剩餘量」。
- 編輯頁的「買了一包」按鈕共用同一個 `RestockDialog`。

## 5. 頁面

路由(與 `/more/schedules` 同層):`/more/inventory`、`/more/inventory/new`、`/more/inventory/:id`。`MorePage` 的清單在「提醒設定」之後加 `{ to: "/more/inventory", label: "庫存", icon: Package, hint: "該買了會進今日待辦" }`。

**`src/hooks/useInventory.ts`**:`inventoryRepo.listActive()` + `scheduleRepo.listAll(null)` + `usePets()` + `useToday()`,每個項目算好 `estimate`、`petIds`、`scheduleTitles`;清單頁與表單頁共用。

**清單頁 `src/pages/more/InventoryPage.tsx`**:不分「目前寵物 / 全部」(庫存本來就跨寵物),分組:每隻寵物一組(只連那隻的項目),最後「共用」組(連多隻的);每列:名稱、灰字「排程標題(多個用「、」) · 約剩 N 天(到 M/D)」;`needsRestock` 用 `text-destructive`;estimate 為 null 顯示「排程已停用,無法推估」。空狀態「還沒有庫存項目」+ 說明「先建好提醒排程,再把它用的東西加進來」。右上「新增」(沒有啟用中的排程時按了提示先建排程)。

**表單頁 `src/pages/more/InventoryFormPage.tsx` + `inventoryForm.ts`**(zod schema、`toNewItem`、`toPatch`,比照 `scheduleForm.ts`):

| 欄位 | 控制項 | 規則 |
|---|---|---|
| 名稱 | Input(不接 `RecentValues`:該元件綁定紀錄表單型別)| 1–40 字(入庫會把名稱寫進支出的「品項」,上限 40)|
| 單位 | ChoiceChips | 五選一,預設 g |
| 一包多少 | number | > 0 |
| 用這包的排程 | 動態列表(`useFieldArray`):每列 = select(全部寵物的啟用中排程「寵物名 · 排程標題」,已選過的排程不再列)+ 每次用量 number + 刪除列按鈕;底下「加一個排程」 | 至少一列;每列排程必選、用量 > 0;新增第一列時若排程型別預設內容有數值的 `amount`(餵食)或 `dose`(用藥)且用量仍是空的,帶入 |
| 目前剩餘量 | number | ≥ 0;新增時必填;編輯頁標成「校正剩餘量」,預設顯示目前推估值(四捨五入到 0.1);每次存檔都以表單上的值從今天重新起算(改了連結或用量才不會回溯套用到舊的 `stockAt`)|
| 前置天數 | number | 0–60 整數,預設 3 |
| 支出分類 | ChoiceChips(`EXPENSE_CATEGORIES`)| 預設 food |

編輯頁底部:「買了一包」(開 `RestockDialog`)、「刪除」(`ConfirmDialog`,軟刪除)。存檔後回清單頁。

## 6. 同步與備份

- `src/domain/sync/types.ts`:`SYNC_TABLES = ["pets", "records", "schedules", "inventory"]`。Worker 共用這個常數;`sync_rows.table_name` 是自由文字,D1 不加 migration。`worker/sync/routes.ts` 的 records 專屬邏輯(`occurrenceKey` 去重)不碰 inventory。
- `src/data/repos/syncRepo.ts`:`SYNC_STORES` 與 `wipeLocal` 加 `db.inventory`。
- `src/domain/backup/schema.ts`:`inventorySchema`(欄位同 §2,不含 `dirty/rev`;`links` 至少一條且 `scheduleId` 不重複)、`backupDataSchema.inventory: z.array(inventorySchema).default([])`、`counts.inventory` optional。`pack.ts` 填 counts;`unpack.ts` 檢查 id 重複與每條 `links[].scheduleId` 存在於同一份備份;`backupRepo` 匯出含 inventory、還原 `bulkAdd` 加 `dirty: 1`。
- 合併規則不變(整列 `updatedAt` 後寫入贏)。兩台同時入庫會有一台的入庫被蓋掉;接受(見規劃文件 §16.6 的既有取捨),清單頁的數字會讓使用者看出來再校正。

## 7. 錯誤與邊界

- 連結的排程被另一台裝置刪除(同步拉下 `deletedAt`):`unlinkSchedule` 只在本機刪排程時跑,連結會留著;`usableSchedule` 視它為不可用,清單頁該排程標題顯示「(已刪除)」,其他連結照算;全部不可用時 estimate 為 null、無待辦;使用者編輯項目時表單把失效的連結列標成「排程已刪除」讓他刪掉。
- 排程換了寵物(排程表單編輯時可以改寵物):寵物是即時從排程推的,清單與待辦自動跟著換,不需要處理。
- 排程停用、重新啟用、改規則或起訖日(使用者 2026-10-08 裁示「暫停期間不消耗」):`scheduleRepo.update` 在套用變更前,先用**改之前**的排程算出每個連結項目今天的剩餘量,存成 `stockQty` 並把 `stockAt` 設為今天(`inventoryRepo.rebaselineForSchedule`);沒有推估值(唯一連結本來就停用)時只重設 `stockAt`。停用時剩餘量凍結,啟用時從今天接續,改規則時舊速率算到今天、新速率往後。只改標題等不影響次數的欄位不重設。
- 已封存的寵物:`usePets` 不含它,其排程不在 `allSchedules`(`scheduleRepo.listActive` 不過濾封存,所以 `buildTodos` 與 `useInventory` 以 `pets` 過濾 `allSchedules`),連結視為不可用。
- 表單數值用 `toNumberOrUndefined`,空字串視為未填。

## 8. 測試

單元(Vitest):
- `estimate.test.ts`:五種規則的 `dailyOccurrences`;`estimateInventory` 的當天、經過 N 天、用完、`leadDays` 邊界(`today === buyBy` 為真)、once 規則、兩條連結加總、一條停用只算另一條、全部停用/結束/缺排程 → null;`linkedPetIds` 去重。
- `restock.test.ts`:有 estimate 時從 remaining 加、無 estimate 時從 `stockQty` 加、`stockAt`/`lastPurchasedAt` = today。
- `buildTodos.test.ts`:restock 列只在今天、排序在生日之後排程之前、停用排程不產生、單隻 vs 共用的 `petId` 與標題、單隻檢視時共用項目仍出現、`dueScheduleCount` 不算它。
- `inventoryRepo.test.ts`:CRUD、`restock`、`unlinkSchedule`(拿掉連結 / 最後一條時軟刪)、`scheduleRepo.softDelete` 連帶。
- `inventoryForm.test.ts`:schema 邊界(至少一列、排程重複、用量 > 0)與 `toNewItem`/`toPatch`。
- `backup.test.ts` / `backupRepo.test.ts`:往返含 inventory;沒有 `inventory` 的舊備份能還原;連結指向不存在的排程 → 錯誤。
- `syncRepo.test.ts`:inventory 列 collectDirty / applyPulled / wipeLocal。
- Worker:`worker/sync/*.test.ts` 加 inventory 列 push/pull 一例。

e2e(Playwright,375px):`tests/e2e/inventory.spec.ts`
1. 建餵食排程(每天 08:00、18:00)→ 更多 → 庫存 → 新增:名稱「皇家處方」、一包 2000、連結該排程每次 50、剩餘 100、前置 3 → 清單顯示「約剩 1 天」。
2. 首頁今天出現「該買 皇家處方 了」;打勾 → 對話框填 1 包、500 元 → 列消失;支出頁多一筆 500 元「皇家處方」;庫存頁顯示約剩 20 天。
3. 兩隻狗各一個餵食排程,一個項目連兩條(100 與 50)、剩餘 3000 → 「共用」組約剩 10 天;首頁全部寵物檢視列在最上面、標題含兩隻名字。
4. 停用排程 → 庫存頁顯示無法推估、首頁無該列。
5. `noOverflow` 檢查清單頁與表單頁。

手機驗收(另列給使用者):iPhone 建項目 → 隔天看待辦;兩台裝置同步;備份還原。

## 9. 文件同步

- 規劃文件 v3 §6.6 的 inventory_items 改成 §2 的欄位(`links` 陣列、`stockAt`、`expenseCategory`,拿掉「屆時實作」);§9 M5 標記庫存已實作。
- `CLAUDE.md` 規則段加:「庫存不扣紀錄:剩餘量由 `src/domain/inventory/estimate.ts` 照連結排程(可多條,每日消耗加總)按日推估,UI 經 `useInventory`;入庫 = `inventoryRepo.update(id, restockPatch(...))`,支出由 `RestockDialog` 另建 `expense` 紀錄;刪排程經 `inventoryRepo.unlinkSchedule` 拿掉連結。`inventory` 是同步表(`SYNC_TABLES`)也在備份裡。」
