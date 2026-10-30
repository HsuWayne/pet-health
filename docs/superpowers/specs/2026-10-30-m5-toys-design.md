# M5 玩具箱 設計文件

日期:2026-10-30
依據:`docs/specs/狗狗健康記錄App-規劃文件-v3.md` §6.6(toys 模型)、§9 M5「玩具箱:清洗週期、封存、兩段式刪除」。
前置狀態:M5 庫存已上線並驗收(`2b252c22`,main `5079bfd`)。本文件是 M5 四項裡的第二項;皮膚熱區圖與出去玩 GPS 另寫。

## 1. 目標與範圍

把家裡的玩具列成清單,每個玩具可以設清洗週期;到期時出現在首頁待辦「該洗了」,打勾就記一筆清洗日。不玩的玩具先封存,封存後才能刪除(兩段式)。清洗歷史存在玩具本身,不建紀錄型別:玩具可以是全家共用的,紀錄一定掛在某一隻寵物下,兩者不相容(2026-10-30 使用者決定)。

### 1.1 做

| # | 項目 |
|---|---|
| 1 | 新資料表 `toys`:名稱、類別、歸屬(一隻寵物或共用)、照片、最愛、清洗週期、清洗日清單、封存 |
| 2 | 首頁待辦多一種列「該洗了」:只出現在今天,打勾直接記下今天的清洗日,列就消失 |
| 3 | 更多 → 玩具箱:清單頁(依寵物分組 + 共用組,最愛排前,已封存折在最下面);新增 / 編輯;編輯頁有「今天洗了」、清洗紀錄列表(可刪單筆)、封存 / 取消封存、已封存才有「刪除」 |
| 4 | 玩具照片一張,沿用寵物頭像那套拍照 / 相簿 / 暫存清理;照片參照的四處(本機 `photoRefs`、上傳篩選、Worker 清孤兒 SQL、備份)加 `toys` |
| 5 | `toys` 走既有同步協定(`SYNC_TABLES` 加一項)與備份格式(`SCHEMA_VERSION` 8) |
| 6 | 規劃文件 v3 §6.6、§9 與 `CLAUDE.md` 改成與本文件一致 |

### 1.2 不做

- 清洗紀錄型別、報告區塊、時間軸顯示(歷史只在玩具編輯頁看)。
- 多隻寵物多選(一隻或共用;以後要多選只動 `petId` 欄位與表單)。
- 玩具與出去玩路線、朋友的關聯(規劃文件已移除)。
- 清洗提醒進行事曆 ICS(待辦層就夠;ICS 只放排程)。
- 封存玩具的照片仍保留(封存是可逆的)。

### 1.3 驗收

手機上:

1. 更多 → 玩具箱 → 新增:拍一張照、名稱「繩結球」、類別「繩結」、歸屬第一隻、週期 7 天、上次清洗日 10 天前 → 儲存;清單在該寵物名下,紅字「已過 3 天沒洗」。
2. 首頁今天出現「該洗 繩結球 了」副標「上次 M/D」,排在排程提醒前面;打勾 → toast「已記清洗」,列消失;清單變「7 天後要洗」。
3. 編輯頁「清洗紀錄」有今天與 10 天前兩筆;刪掉今天那筆 → 首頁待辦又出現。
4. 新增一個「共用」玩具不設週期:清單在最上面的「共用」組,顯示「不提醒」;首頁沒有它的待辦。
5. 共用玩具設週期 1 天、按「今天洗了」→ 隔天首頁「全部寵物」檢視的最上面出現該洗列。
6. 編輯頁「封存」→ 清單搬到「已封存」;首頁待辦消失;「刪除」鈕出現 → 確認 → 清單沒有它。
7. 封存玩具「取消封存」→ 回到原分組。
8. 備份匯出含玩具與玩具照片,還原後一致。
9. 第二台裝置按「更新」後同步,玩具、照片、清洗紀錄一致;在第二台打勾,第一台看到。
10. 375px 寬玩具箱與表單無水平捲動;到期列與封存區文字都看得清楚。

## 2. 資料模型

`src/data/types.ts`:

```ts
export const TOY_CATEGORIES = ["chew", "ball", "rope", "plush", "puzzle", "other"] as const;
export type ToyCategory = (typeof TOY_CATEGORIES)[number];
export const TOY_CATEGORY_LABEL: Record<ToyCategory, string> = { chew: "咬咬", ball: "球類", rope: "繩結", plush: "絨毛", puzzle: "益智", other: "其他" };

export interface Toy {
  id: string;
  name: string;                 // 1–40 字
  category: ToyCategory;
  petId: string | null;         // null = 共用
  photoId?: string;
  favorite: boolean;
  cleaningIntervalDays?: number; // 1–365;沒有 = 不提醒
  cleanings: string[];          // 清洗日 dayKey,最新在前,最多 50 筆,不重複
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  dirty: 0 | 1;
  rev?: number;
}
export type NewToy = Omit<Toy, "id" | "createdAt" | "updatedAt" | "dirty" | "rev">;
```

- 上次清洗 = `cleanings[0]`,不另存欄位。
- `petId: null` 存 `null`(不是省略):這是「共用」的值,不是「沒有值」;備份 schema 以 `nullable()` 接受。
- `favorite` 是 boolean,不建索引(IndexedDB 不能索引 boolean;清單在 JS 排序)。
- Dexie `version(8)` 加 `toys: "id, updatedAt, dirty"`;`SCHEMA_VERSION = 8`。
- `src/data/repos/toyRepo.ts`:`add / update / softDelete / get / listActive()`(未軟刪,含已封存,依 createdAt)、`markCleaned(id, today)`(用 §3 的 `markCleanedPatch`)、`removeCleaning(id, day)`。每次寫入 `dirty: 1`。

## 3. 計算(`src/domain/toys/cleaning.ts`,純函式)

```ts
export interface CleaningStatus {
  lastCleaned: string | null;   // cleanings[0]
  dueDay: string;               // 基準日 + cleaningIntervalDays
  daysUntilDue: number;         // dueDay − today(負數 = 已過期)
  needsClean: boolean;          // today >= dueDay
}
export function cleaningStatus(toy: Toy, today: string): CleaningStatus | null;
export function markCleanedPatch(toy: Toy, today: string): { cleanings: string[] };
export function cleaningText(status: CleaningStatus | null): string;
```

- `cleaningStatus`:沒有 `cleaningIntervalDays` 或有 `archivedAt` → `null`。基準日 = `cleanings[0]`,沒洗過 = `createdAt` 的 dayKey。
- `markCleanedPatch`:`[today, ...cleanings.filter(d => d !== today)].slice(0, 50)`;同一天按兩次只留一筆。日期永遠由新到舊排,寫入前 `sort().reverse()` 以防手動加的舊日期。
- `cleaningText`:`null` → 「不提醒」;`daysUntilDue > 0` → 「N 天後要洗」;`=== 0` → 「今天要洗」;`< 0` → 「已過 N 天沒洗」。
- 同步只有整列覆蓋:兩台裝置在同一次同步間隔內都打勾,只留一台的 `cleanings`。可接受(同一天洗兩次本來就只算一筆)。

## 4. 待辦整合

`src/domain/todo/buildTodos.ts`:

- `TodoItem.kind` 加 `"toy_clean"`,`toyId?: string`;key `toy:<toyId>:<today>`。
- `BuildTodosInput` 加 `toys: Toy[]`(`useTodos` 多查 `toyRepo.listActive()`)。
- `toyCleanRows()`:只在今天;`cleaningStatus(toy, today)?.needsClean` 才出現;已封存跳過(`cleaningStatus` 已回 null);`petId` 非 null 但該寵物不在 `pets`(已封存或不在檢視內)跳過;共用 → `petId: null`,排在該組最上面(和 restock 一樣)。標題「該洗 X 了」,副標「上次 M/D」或「還沒洗過」;`editable: true`,`done: false`,`overdue: false`(列的紅字由 `daysUntilDue < 0` 決定,放 `tone: "warn"`)。
- 排序:`KIND_RANK = { anniversary: 0, backup: 1, restock: 2, toy_clean: 3, schedule: 4 }`;同種類依 `daysUntilDue` 升冪(最過期在前)、再依寵物順序。
- `TodoList`:`toy_clean` 列用 `Checkbox checked={false}`,勾了呼叫 `toyRepo.markCleaned(toyId, today)`,toast「已記清洗」。失敗 toast「沒記成」。不開對話框。

## 5. 頁面

路由 lazy:`/more/toys`、`/more/toys/new`、`/more/toys/:toyId`;`MorePage` 加「玩具箱」列(lucide `ToyBrick`)。

`src/hooks/useToys.ts`:`ToyView { toy, status: CleaningStatus | null, petName: string | null }`;回傳 `{ views, pets, today, loading }`;`views` 已照清單規則排好(未封存在前;同組最愛在前、再 createdAt)。

**清單頁 `ToysPage.tsx`**:

- 分組:「共用」(最上面)→ 各未封存寵物依寵物順序;`petId` 指向已封存寵物的玩具放在「其他」組(最後)。
- 每列:48px 縮圖(`PhotoThumb`;沒照片顯示類別圖示方塊)、名稱(最愛前面一顆實心星)、副標「類別 · 清洗狀態」;`needsClean` 列名稱與副標 `text-destructive`。整列 Link 到編輯頁。
- 「已封存(N)」:`<details>` 折疊,N = 0 不顯示;列同樣式但 `text-muted-foreground`。
- 空狀態:`EmptyState` 「還沒有玩具」+ 新增按鈕。TopBar 右上 `Plus`。

**表單頁 `ToyFormPage.tsx` + `toyForm.ts`**:

- 欄位:照片(拍照 / 相簿 / 移除;新增未儲存就離開時刪暫存照片,寫法照 `PetFormPage`)、名稱(必填 1–40)、類別 chips(`ChoiceChips`)、歸屬 chips(各未封存寵物 + 「共用」;編輯已封存寵物的玩具時,該寵物也列出並標「(已封存)」)、最愛(`Switch`)、清洗週期天數(整數 1–365,空 = 不提醒)、上次清洗日(`type="date"`,只在**新增**時顯示;填了就當 `cleanings` 第一筆)。
- `toyForm.ts`:`toyFormSchema`、`EMPTY_TOY_FORM`、`toFormValues(toy)`、`toNewToy(v, photoId)`、`toPatch(v, photoId)`(編輯不碰 `cleanings` 與 `archivedAt`)。
- 編輯頁下方:
  - 「今天洗了」按鈕 → `toyRepo.markCleaned`,toast「已記清洗」;當天已記過則按鈕 disabled 文字「今天洗過了」。
  - 「清洗紀錄」:`cleanings` 列表,每筆右側垃圾桶(aria-label「刪除 M/D 的清洗紀錄」)→ `removeCleaning`,不確認(可再按「今天洗了」或新增補回)。空時「還沒洗過」。
  - 「封存」/「取消封存」按鈕(outline)→ `update(id, { archivedAt })` / `{ archivedAt: undefined }`,toast「已封存」/「已取消封存」,留在頁面。
  - 「刪除」(ghost destructive)**只在 `archivedAt` 存在時顯示**;`ConfirmDialog` 「刪除這個玩具?」描述「清洗紀錄與照片會一起刪除。」→ `softDelete` + `photoRepo.remove(photoId)`,回清單。
- 儲存:新增 → `add`;編輯 → `update`,舊照片被換掉時 `photoRepo.remove(舊 id)`。回清單,toast「已新增玩具」/「已更新」。

## 6. 照片參照

照片只在這四處判定「還有人用」,全部加 `toys`(未軟刪、不論封存):

| 處 | 改法 |
|---|---|
| `src/domain/photoRefs.ts` | `referencedPhotoIds(pets, records, toys)` 加 `toys` 參數 |
| `src/data/repos/photoRepo.ts` | `listPending / countPending / sweepOrphans` 多讀 `db.toys` |
| `worker/photos/sweep.ts` | `REFERENCED` 多一段 `UNION SELECT json_extract(sr.data, '$.photoId') ... table_name = 'toys'`;綁定 `household_id` 三次,呼叫端的 `bind` 參數數量跟著改 |
| `src/data/repos/backupRepo.ts` | `exportAll` 的 `kept` 用新簽名 |

## 7. 同步與備份

- `src/domain/sync/types.ts` `SYNC_TABLES` 加 `"toys"`;`syncRepo` 的 `SYNC_STORES` / `wipeLocal` 加 `db.toys`。Worker 讀同一常數,無 D1 migration。舊版 PWA 遇到 `toys` 會停住同步直到更新(已接受限制,同庫存)。
- `src/domain/backup/schema.ts`:`toySchema`(name 1–40、category enum、petId `string().nullable()`、cleanings `string[]` 每筆 `YYYY-MM-DD` 且不重複、cleaningIntervalDays 1–365 可選);`backupDataSchema.toys default([])`;`counts.toys` optional;`pack.ts` counts;`unpack.ts` 檢查重複 id 與 `petId` 指向不存在的寵物(錯誤「找不到寵物」);`replaceAll` 加 `db.toys`。

## 8. 錯誤與邊界

- 週期天數填 0、小數、> 365 → 表單錯誤「請填 1–365 的整數天數」。
- 上次清洗日填未來 → 表單錯誤「不能是未來的日期」。
- `cleanings` 超過 50 筆(手動還原的備份)→ 讀取照舊,下一次 `markCleaned` 截到 50。
- `petId` 指向已刪除(軟刪)的寵物:清單放「其他」組,待辦跳過;表單歸屬 chips 標「(已刪除)」,儲存時可改。
- 照片下載中(第二台裝置剛同步)→ `PhotoThumb` 既有的佔位行為。
- 打勾後 `markCleaned` 失敗 → toast「沒記成」,列留著。

## 9. 測試

- `cleaning.test.ts`:無週期 / 已封存 → null;沒洗過用建立日;到期前 / 當天 / 過期的 `daysUntilDue` 與文字;`markCleanedPatch` 去重、排序、截 50。
- `toyRepo.test.ts`:add dirty、update、softDelete、`markCleaned` 同日兩次只一筆、`removeCleaning`。
- `buildTodos.test.ts`:到期才出現、已封存不出現、共用排最上、過期在前、寵物不在檢視內跳過。
- `photoRefs.test.ts`、`photoRepo.test.ts`:玩具照片算參照、軟刪玩具的不算。
- `worker/photos/sweep.test.ts`:toys 的 photoId 不被標孤兒、軟刪後會。
- `backup.test.ts` / `backupRepo.test.ts`:toys 進出、petId 找不到報錯、null petId 通過。
- `syncRepo.test.ts` / `sync-push.test.ts`:toys 列推拉(push 測試放 suite 最後)。
- `useToys.test.tsx`、`toyForm.test.ts`。
- e2e `tests/e2e/toys.spec.ts` 兩條:(1) 新增含週期與 10 天前清洗日 → 首頁「該洗」→ 打勾 → 編輯頁兩筆 → 刪今天那筆 → 待辦回來;(2) 新增共用無週期 → 共用組「不提醒」→ 封存 → 刪除鈕出現 → 刪除 → 清單空。兩條都在 375px 跑 `noOverflow`。

## 10. 文件同步

- 規劃文件 v3 §6.6 `toys` 改成本文件欄位(`cleanings[]` 取代 `lastCleanedAt`,加 `petId`);§9 M5 玩具箱標「已實作」。
- `CLAUDE.md` 規則段加一行:玩具清洗歷史存在 `toys.cleanings`(無紀錄型別),到期計算在 `src/domain/toys/cleaning.ts`,UI 經 `useToys`;照片參照判定的四處(`photoRefs`、`photoRepo`、Worker `sweep.ts`、備份)新增有照片的表時都要加。
