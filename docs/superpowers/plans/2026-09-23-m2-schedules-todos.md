# M2 排程與待辦 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 M1 之上加入「排程 → 今日與逾期待辦 → 打勾建紀錄 → ICS 匯出到行事曆 → App icon 角標」,並先清掉 M1 延後的八個 prep 項目,讓 App 通過規劃文件的 S3 驗收。

**Architecture:** 新增 `schedules` 表(Dexie v4);待辦不落地,每次由「active 排程 × 日期窗」用純函式 `occurrencesOn` 展開,再用 `occurrenceKey` 精確查 `records` 決定打勾狀態(`buildTodos` 純函式)。打勾即建 `source: 'todo'` 的紀錄,取消即軟刪除。生日、到家日、紀念日與備份提醒是從既有資料推導的虛擬待辦。ICS 由 `src/domain/ics/` 自製產生器輸出,經 Web Share 分享。所有 UI 只經 `src/data/repos/*` 與 `src/hooks/useTodos`。

**Tech Stack:** 同 M1(Vite 8、React 19、TS 5、Tailwind v4、shadcn Base UI、React Router 8、Dexie 4、react-hook-form + zod 4、date-fns 4、fflate、Vitest 5 + fake-indexeddb、Playwright)。不新增相依。

**Spec:** `docs/superpowers/specs/2026-09-23-m2-schedules-todos-design.md`(本計畫依它論證;執行者兩份都要讀)。上層規劃文件:`docs/specs/狗狗健康記錄App-規劃文件-v3.md` 第 6.4、7、8.3、9 章。設計規範:`design-system/pet-health/MASTER.md`。

## Global Constraints

- 承接 M0 與 M1 計畫的 Global Constraints 全部條目,重點如下。
- 介面文字一律繁體中文;程式碼、識別字、註解、commit message 一律英文。不做 i18n。
- 所有畫面在 375px 寬度下不得有水平捲動;觸控目標最小 44×44px,相鄰目標間距至少 8px。
- 圖示只用 lucide-react;色彩只用 `src/styles/tokens.css` 的 token,不寫裸 hex。
- UI 不直接 import `@/data/db`;一律經 `src/data/repos/*`。`src/domain/` 只有純函式,不碰 DOM 與資料庫。
- 主鍵一律 `crypto.randomUUID()`;時間存 ISO 8601 字串;本地時間轉換一律經 `src/domain/time.ts`。
- 表單一律 react-hook-form + zodResolver;數字欄位 `inputMode="numeric"` 或 `"decimal"`。
- 可選欄位沒有值時省略屬性或設 `undefined`,不存 `null`(唯一索引 `occurrenceKey` 依賴這點)。
- IndexedDB 不能用 boolean 當索引鍵,`schedules` 表的索引是 `"id, petId, updatedAt"`,`active` 在 JS 端過濾(spec 3.1 寫的 `active` 索引以此修正)。
- `occurrenceKey` 格式固定 `${scheduleId}:${dayKey}:${HH:mm}`;時間字串一律 `"HH:mm"` 24 小時制零填充;`weekdays` 用 0 = 日 … 6 = 六。
- 檔案匯出一律走 `shareOrDownload`(`src/platform/share.ts`),不用 `<a download>`。
- 任何資料表欄位變動要同步改 `src/domain/backup/schema.ts` 並加一個 Dexie `version()`;`SCHEMA_VERSION` 只從 `@/data/repos/backupRepo` 讀。
- 檢查指令:`npm run typecheck`、`npm run test`、`npm run build`,三者過了才 commit。e2e:`npm run test:e2e`(會先 build)。
- 每個 task 的 commit 結尾加 `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`。
- 審查包(給 reviewer 的 diff)要排除 `package-lock.json` 與規劃文件:`git diff -U10 BASE..HEAD -- . ':!package-lock.json' ':!docs/specs'`。

## Review Focus

Spec 沒有明說、但使用者一定會遇到的情況;每條都已在所屬 task 加了測試:

1. 封存寵物的排程不能出現在待辦與角標:`buildTodos` 只認傳入的 `pets`,排程的 `petId` 不在其中就丟掉(Task 9 測試「archived pet's schedule is dropped」)。
2. 排程改了型別後,先前打勾產生的舊紀錄型別不同:打勾狀態只看 `occurrenceKey`,不比對 `record.type`(Task 9 測試「done state ignores record type」)。
3. 使用者手動刪掉了打勾產生的紀錄後再取消打勾:`uncomplete` 對不存在的 `recordId` 是 no-op;同一時段再次打勾若紀錄已存在回 `"exists"`(Task 8 測試)。
4. daily 規則含重複時段(`["08:00","08:00"]`)只能產生一個時段、一個 key(Task 7 測試「dedupes daily times」)。
5. ICS 的 SUMMARY 含 `;`、`,` 與超過 75 octets 的中文:必須跳脫並在字元邊界折行,不能切在 UTF-8 中間(Task 11 測試「escapes and folds」)。

---

## 檔案結構

```
src/data/types.ts                       + Weekday, ScheduleRule, Schedule, NewSchedule
src/data/db.ts                          + schedules 表、version(4)、SCHEMA_VERSION = 4
src/data/repos/scheduleRepo.ts          新:排程 CRUD
src/data/repos/recordRepo.ts            + listByOccurrenceKeys、listRecent petIds 篩選
src/data/repos/todoRepo.ts              新:complete / uncomplete
src/data/repos/photoRepo.ts             + sweepOrphans
src/data/repos/backupRepo.ts            + schedules 匯出/還原
src/domain/schedule/occurrences.ts      新:occurrencesOn、occurrenceKey、occurrenceIso
src/domain/schedule/ruleText.ts         新:規則中文摘要
src/domain/todo/buildTodos.ts           新:TodoItem、todoWindow、expectedKeys、buildTodos
src/domain/ics/buildIcs.ts              新:ICS 產生器
src/domain/backup/schema.ts             + scheduleSchema、日期 regex、manifest counts.schedules
src/domain/backup/pack.ts               + counts.schedules
src/domain/backup/unpack.ts             + 重複 id、photoIds、schedules.petId 前置檢查
src/platform/badge.ts                   新:Badging API 包裝
src/hooks/useTodos.ts                   新:待辦資料組裝 hook(TodoList 與角標共用)
src/components/todo/TodoList.tsx        新:待辦清單
src/components/todo/TodoBadge.tsx       新:角標更新(在 AppShell 內)
src/components/record/recordSummary.ts  新:安全摘要(try/catch)
src/components/ui/checkbox.tsx          觸控區 44px
src/components/ui/switch.tsx            觸控區 44px
src/pages/HomePage.tsx                  換成 TodoList;移除 BackupStatusCard
src/components/BackupStatusCard.tsx     刪除
src/pages/CalendarPage.tsx              月曆模式加 TodoList(選取日)
src/pages/MorePage.tsx                  + 提醒設定列
src/pages/more/scheduleForm.ts          新:表單 zod 與轉換
src/pages/more/ScheduleFormPage.tsx     新:新增/編輯排程
src/pages/more/SchedulesPage.tsx        新:排程列表 + ICS 匯出
src/pages/more/BackupPage.tsx           匯出前自檢;摘要多顯示提醒數
src/app/router.tsx                      /more/* lazy;新增三條排程路由
src/app/AppShell.tsx                    啟動時 sweepOrphans;掛 TodoBadge
tests/e2e/schedule.spec.ts              新
tests/e2e/home.spec.ts                  備份提醒改為待辦列
CLAUDE.md                               + M2 規則兩條
```

---

## 第一批:M2-prep(M1 延後項目)

### Task 1: listRecent 的寵物篩選

**Files:**
- Modify: `src/data/repos/recordRepo.ts`(`listRecent`)
- Modify: `src/pages/HomePage.tsx`(`allRecent` / `recent`)
- Test: `src/data/repos/recordRepo.test.ts`

**Interfaces:**
- Produces: `recordRepo.listRecent(petId: string | null, limit: number, petIds?: string[]): Promise<PetRecord[]>` — `petIds` 只在 `petId === null` 時使用,只回傳這些寵物的紀錄。

- [ ] **Step 1: 寫失敗測試**

在 `src/data/repos/recordRepo.test.ts` 的 `describe("recordRepo")` 內加:

```ts
  it("listRecent with petIds keeps only those pets in all-pets mode", async () => {
    await recordRepo.add(rec("p1", "2026-09-17T01:00:00.000Z"));
    await recordRepo.add(rec("archived", "2026-09-17T05:00:00.000Z"));
    await recordRepo.add(rec("p2", "2026-09-17T03:00:00.000Z"));
    const list = await recordRepo.listRecent(null, 3, ["p1", "p2"]);
    expect(list.map((r) => r.petId)).toEqual(["p2", "p1"]);
  });
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run src/data/repos/recordRepo.test.ts`
Expected: FAIL — 回傳含 `"archived"`。

- [ ] **Step 3: 實作**

`src/data/repos/recordRepo.ts` 的 `listRecent` 改為:

```ts
  /** petIds: in all-pets mode (petId === null) keep only these pets' records. */
  listRecent(petId: string | null, limit: number, petIds?: string[]): Promise<PetRecord[]> {
    const keep = petId === null && petIds ? new Set(petIds) : null;
    const q =
      petId === null
        ? db.records.orderBy("occurredAt")
        : db.records.where("[petId+occurredAt]").between([petId, Dexie.minKey], [petId, Dexie.maxKey]);
    return q
      .reverse()
      .filter((r) => alive(r) && (keep === null || keep.has(r.petId)))
      .limit(limit)
      .toArray();
  },
```

- [ ] **Step 4: 首頁改用 repo 篩選**

`src/pages/HomePage.tsx`:把

```tsx
  const allRecent = useLiveQuery(() => (selection ? recordRepo.listRecent(petQuery, selection === ALL_PETS ? 30 : 3) : Promise.resolve([])), [selection]);
```

改為

```tsx
  const petIdsKey = pets.map((p) => p.id).join(",");
  const recent = useLiveQuery(
    () => (selection ? recordRepo.listRecent(petQuery, 3, selection === ALL_PETS ? petIdsKey.split(",") : undefined) : Promise.resolve([])),
    [selection, petIdsKey],
  );
```

並刪掉 `const recent = useMemo(() => keepActive(allRecent)?.slice(0, 3), ...)` 那一行與其上方的「All-pets mode fetches a wider window」註解。`keepActive` 與 `activeIds` 仍被 `todayRecords` 使用,保留。

- [ ] **Step 5: 驗證**

Run: `npx vitest run src/data/repos/recordRepo.test.ts && npm run typecheck`
Expected: PASS,typecheck 無錯。

- [ ] **Step 6: Commit**

```bash
git add src/data/repos/recordRepo.ts src/data/repos/recordRepo.test.ts src/pages/HomePage.tsx
git commit -m "fix: filter all-pets recent records by active pet ids in the repo"
```

---

### Task 2: photoRepo.sweepOrphans 與啟動清理

**Files:**
- Modify: `src/data/repos/photoRepo.ts`
- Modify: `src/app/AppShell.tsx`
- Test: `src/data/repos/photoRepo.test.ts`

**Interfaces:**
- Produces: `photoRepo.sweepOrphans(olderThanMs = 3_600_000): Promise<number>` — 刪除沒有任何寵物頭像或未刪除紀錄引用、且建立超過一小時的照片,回傳刪除數。

- [ ] **Step 1: 寫失敗測試**

`src/data/repos/photoRepo.test.ts`:import 補 `petRepo`、`recordRepo`;`beforeEach` 改為同時清 `db.pets`、`db.records`、`db.photos`;加測試:

```ts
  it("sweepOrphans deletes unreferenced photos older than an hour", async () => {
    const avatar = await photoRepo.add(new Blob([new Uint8Array([1])]), 1, 1);
    const attached = await photoRepo.add(new Blob([new Uint8Array([2])]), 1, 1);
    const oldOrphan = await photoRepo.add(new Blob([new Uint8Array([3])]), 1, 1);
    const freshOrphan = await photoRepo.add(new Blob([new Uint8Array([4])]), 1, 1);
    const pet = await petRepo.create({ name: "A", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], photoId: avatar.id });
    await recordRepo.add({ petId: pet.id, type: "water", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [attached.id], payload: { amountMl: 1 }, source: "manual" });
    const twoHoursAgo = new Date(Date.now() - 2 * 3_600_000).toISOString();
    await db.photos.update(oldOrphan.id, { createdAt: twoHoursAgo });

    expect(await photoRepo.sweepOrphans()).toBe(1);
    expect((await photoRepo.listAll()).map((p) => p.id).sort()).toEqual([avatar.id, attached.id, freshOrphan.id].sort());
  });
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run src/data/repos/photoRepo.test.ts`
Expected: FAIL — `sweepOrphans is not a function`。

- [ ] **Step 3: 實作**

`src/data/repos/photoRepo.ts` 的 `photoRepo` 物件內加:

```ts
  /**
   * Delete photos no pet avatar and no live record points at. Only rows older than
   * `olderThanMs` go, so a photo picked in a form that is still open survives.
   */
  async sweepOrphans(olderThanMs = 3_600_000): Promise<number> {
    const [pets, records, ids] = await Promise.all([db.pets.toArray(), db.records.toArray(), db.photos.toCollection().primaryKeys()]);
    const referenced = new Set<string>();
    for (const p of pets) if (p.photoId) referenced.add(p.photoId);
    for (const r of records) if (!r.deletedAt) r.photoIds.forEach((id) => referenced.add(id));
    const cutoff = Date.now() - olderThanMs;
    const orphans: string[] = [];
    for (const id of ids as string[]) {
      if (referenced.has(id)) continue;
      const row = (await db.photos.get(id)) as unknown as StoredPhoto | undefined;
      if (row && new Date(row.createdAt).getTime() < cutoff) orphans.push(id);
    }
    await db.photos.bulkDelete(orphans);
    return orphans.length;
  },
```

- [ ] **Step 4: 啟動時背景執行**

`src/app/AppShell.tsx`:

```tsx
import { useEffect } from "react";
import { Outlet } from "react-router";
import { RecordSheetProvider } from "@/components/record/RecordSheetProvider";
import { Toaster } from "@/components/ui/sonner";
import { photoRepo } from "@/data/repos/photoRepo";
import { BottomNav } from "./BottomNav";
import { InstallHint } from "./InstallHint";
import { UpdatePrompt } from "./UpdatePrompt";

export function AppShell() {
  // Photos left behind by a killed app (picked but never saved) are cleaned once per launch.
  useEffect(() => {
    void photoRepo.sweepOrphans().catch((err: unknown) => console.error(err));
  }, []);
  return (
    <RecordSheetProvider>
      <div className="min-h-dvh pb-[calc(56px+env(safe-area-inset-bottom)+16px)]">
        <InstallHint />
        <Outlet />
        <BottomNav />
        <UpdatePrompt />
        <Toaster position="top-center" />
      </div>
    </RecordSheetProvider>
  );
}
```

- [ ] **Step 5: 驗證**

Run: `npx vitest run src/data/repos/photoRepo.test.ts && npm run typecheck`
Expected: PASS。

- [ ] **Step 6: Commit**

```bash
git add src/data/repos/photoRepo.ts src/data/repos/photoRepo.test.ts src/app/AppShell.tsx
git commit -m "feat: sweep orphan photos once per launch"
```

---

### Task 3: 備份強化(日期 schema、前置檢查、匯出自檢)

**Files:**
- Modify: `src/domain/backup/schema.ts`
- Modify: `src/domain/backup/unpack.ts`
- Modify: `src/pages/more/BackupPage.tsx`
- Test: `src/domain/backup/backup.test.ts`

**Interfaces:**
- Produces: `unpackBackup` 多回報三類錯誤:`pets: id X 重複`(各表同)、`records[i] (type): 找不到照片 X`、日期格式錯誤。

- [ ] **Step 1: 寫失敗測試**

`src/domain/backup/backup.test.ts` 的 `describe` 內加:

```ts
  it("rejects duplicate ids and photo references that are not in the zip", () => {
    const broken: BackupData = {
      ...data,
      pets: [data.pets[0], { ...data.pets[0] }],
      records: [{ ...data.records[0], photoIds: ["missing"] }],
    };
    const zip = packBackup(broken, photos, now, 2);
    const result = unpackBackup(zip, schemas, 2);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toContain("pets: id p1 重複");
      expect(result.errors).toContain("records[0] (water): 找不到照片 missing");
    }
  });

  it("ignores photo references on soft-deleted records", () => {
    const withDeleted: BackupData = { ...data, records: [{ ...data.records[0], photoIds: ["gone"], deletedAt: now }] };
    const result = unpackBackup(packBackup(withDeleted, photos, now, 2), schemas, 2);
    expect(result.ok).toBe(true);
  });

  it("rejects malformed day strings in pet fields", () => {
    const badPet: BackupData = { ...data, pets: [{ ...data.pets[0], anniversaries: [{ id: "a1", name: "x", icon: "Cake", date: "2026/01/01", remind: true }] }] };
    const result = unpackBackup(packBackup(badPet, photos, now, 2), schemas, 2);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join("\n")).toContain("pets[0].anniversaries[0].date");
  });
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run src/domain/backup/backup.test.ts`
Expected: 三個新測試 FAIL。

- [ ] **Step 3: schema 的日期欄位改用 `day`**

`src/domain/backup/schema.ts` 的 `petSchema` 內:

```ts
  chip: z
    .object({ number: z.string(), brand: z.string().optional(), registeredAt: day.optional(), registeredBy: z.string().optional() })
    .optional(),
  chipHistory: z.array(z.object({ date: day, event: z.string(), note: z.string().optional() })),
  ...
  anniversaries: z.array(z.object({ id: z.string(), name: z.string(), icon: z.string(), date: day, remind: z.boolean() })),
```

- [ ] **Step 4: unpack 前置檢查**

`src/domain/backup/unpack.ts`:在 `issues` 函式後加

```ts
function duplicateIds(rows: { id: string }[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const { id } of rows) {
    if (seen.has(id)) dup.add(id);
    seen.add(id);
  }
  return [...dup];
}
```

在 `const petIds = new Set(...)` 之前加:

```ts
  for (const [table, rows] of [
    ["pets", data.data.pets],
    ["records", data.data.records],
    ["photos", data.data.photos],
  ] as const) {
    for (const id of duplicateIds(rows)) errors.push(`${table}: id ${id} 重複`);
  }
  const photoIds = new Set(data.data.photos.map((p) => p.id));
```

在 `data.data.records.forEach((r, i) => {` 內、寵物檢查之後加:

```ts
    if (!r.deletedAt) for (const pid of r.photoIds) if (!photoIds.has(pid)) errors.push(`records[${i}] (${r.type}): 找不到照片 ${pid}`);
```

- [ ] **Step 5: 匯出前自檢**

`src/pages/more/BackupPage.tsx`:import 加 `import { backupDataSchema } from "@/domain/backup/schema";`(可與既有 `BackupBundle` type import 合併為一行 `import { type BackupBundle, backupDataSchema } from "@/domain/backup/schema";`)。`exportBackup` 內 `const { data, photos } = await backupRepo.exportAll();` 之後加:

```ts
      // A row the restore side would refuse must never make it into a backup file.
      const check = backupDataSchema.safeParse(data);
      if (!check.success) {
        console.error(check.error);
        toast.error("資料檢查未通過,沒有產生備份檔");
        return;
      }
```

- [ ] **Step 6: 驗證**

Run: `npx vitest run src/domain/backup && npm run typecheck`
Expected: PASS(含既有測試)。

- [ ] **Step 7: Commit**

```bash
git add src/domain/backup src/pages/more/BackupPage.tsx
git commit -m "fix: stricter backup validation and an export-time self check"
```

---

### Task 4: /more/* 路由 lazy 載入

**Files:**
- Modify: `src/app/router.tsx`

- [ ] **Step 1: 改寫 router**

`src/app/router.tsx` 全文:

```tsx
import { lazy, Suspense } from "react";
import { createBrowserRouter, Outlet } from "react-router";
import { AppShell } from "./AppShell";
import HomePage from "@/pages/HomePage";
import CalendarPage from "@/pages/CalendarPage";
import ReportPage from "@/pages/ReportPage";
import ExpensePage from "@/pages/ExpensePage";
import MorePage from "@/pages/MorePage";

// Sub-pages of 更多 are rarely opened; keep them out of the main chunk.
const PetsPage = lazy(() => import("@/pages/more/PetsPage"));
const PetFormPage = lazy(() => import("@/pages/more/PetFormPage"));
const QuickRecordSettingsPage = lazy(() => import("@/pages/more/QuickRecordSettingsPage"));
const BackupPage = lazy(() => import("@/pages/more/BackupPage"));

function LazyOutlet() {
  return (
    <Suspense fallback={null}>
      <Outlet />
    </Suspense>
  );
}

export const router = createBrowserRouter([
  {
    path: "/",
    element: <AppShell />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "calendar", element: <CalendarPage /> },
      { path: "report", element: <ReportPage /> },
      { path: "expense", element: <ExpensePage /> },
      {
        path: "more",
        element: <LazyOutlet />,
        children: [
          { index: true, element: <MorePage /> },
          { path: "pets", element: <PetsPage /> },
          { path: "pets/new", element: <PetFormPage /> },
          { path: "pets/:petId", element: <PetFormPage /> },
          { path: "quick-record", element: <QuickRecordSettingsPage /> },
          { path: "backup", element: <BackupPage /> },
        ],
      },
    ],
  },
]);
```

- [ ] **Step 2: 驗證 build 有拆 chunk**

Run: `npm run build && ls dist/assets | grep -E "PetsPage|PetFormPage|BackupPage|QuickRecordSettingsPage"`
Expected: 四個檔名各出現一次;build 輸出的主 chunk 比 M1 的 878 kB 小。

- [ ] **Step 3: e2e 抽查**

Run: `npx playwright test tests/e2e/pets.spec.ts tests/e2e/backup.spec.ts`
Expected: PASS。

- [ ] **Step 4: Commit**

```bash
git add src/app/router.tsx
git commit -m "perf: lazy-load the more sub-pages"
```

---

### Task 5: 44px 觸控區與安全摘要

**Files:**
- Modify: `src/components/ui/checkbox.tsx`、`src/components/ui/switch.tsx`
- Create: `src/components/record/recordSummary.ts`
- Modify: `src/components/record/RecordCard.tsx`
- Test: `src/components/record/recordSummary.test.ts`

**Interfaces:**
- Produces: `summaryText(def: RecordTypeDef | undefined, record: PetRecord): string`。

- [ ] **Step 1: 寫失敗測試**

`src/components/record/recordSummary.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import type { RecordTypeDef } from "@/record-types";
import { summaryText } from "./recordSummary";

const record: PetRecord = { id: "r", petId: "p", type: "x", occurredAt: "2026-09-23T00:00:00.000Z", photoIds: [], payload: {}, source: "manual", createdAt: "", updatedAt: "" };

describe("summaryText", () => {
  it("returns the type code when the type is unknown", () => {
    expect(summaryText(undefined, record)).toBe("x");
  });
  it("shields the card from a summary that throws", () => {
    const def = { summary: () => { throw new Error("bad payload"); } } as unknown as RecordTypeDef;
    expect(summaryText(def, record)).toBe("無法顯示摘要");
  });
  it("passes a normal summary through", () => {
    const def = { summary: () => "ok" } as unknown as RecordTypeDef;
    expect(summaryText(def, record)).toBe("ok");
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run src/components/record/recordSummary.test.ts`
Expected: FAIL — 找不到模組。

- [ ] **Step 3: 實作 summaryText 並接進 RecordCard**

`src/components/record/recordSummary.ts`:

```ts
import type { PetRecord } from "@/data/types";
import type { RecordTypeDef } from "@/record-types";

/** A summary that throws (payload from an older build, a bad import) must not take the whole list down. */
export function summaryText(def: RecordTypeDef | undefined, record: PetRecord): string {
  if (!def) return record.type;
  try {
    return def.summary(record);
  } catch {
    return "無法顯示摘要";
  }
}
```

`src/components/record/RecordCard.tsx`:import 加 `import { summaryText } from "./recordSummary";`,把 `const summary = def ? def.summary(record) : record.type;` 改為 `const summary = summaryText(def, record);`。

- [ ] **Step 4: 觸控區**

`src/components/ui/checkbox.tsx`:class 字串中的 `after:absolute after:-inset-x-3 after:-inset-y-2` 改為 `after:absolute after:-inset-3.5`(16px 方塊 + 28px = 44px)。
`src/components/ui/switch.tsx`:`after:absolute after:-inset-x-3 after:-inset-y-2` 改為 `after:absolute after:-inset-x-3 after:-inset-y-3.5`(18.4px + 28px ≈ 46px)。

- [ ] **Step 5: 驗證**

Run: `npx vitest run src/components/record && npm run typecheck && npx playwright test tests/e2e/quick.spec.ts tests/e2e/record.spec.ts`
Expected: PASS。

- [ ] **Step 6: Commit**

```bash
git add src/components/ui/checkbox.tsx src/components/ui/switch.tsx src/components/record/recordSummary.ts src/components/record/recordSummary.test.ts src/components/record/RecordCard.tsx
git commit -m "fix: 44px hit areas for checkbox and switch, guard record summaries"
```

---

## 第二批:資料層與純函式

### Task 6: Schedule 型別、Dexie v4、scheduleRepo

**Files:**
- Modify: `src/data/types.ts`
- Modify: `src/data/db.ts`
- Create: `src/data/repos/scheduleRepo.ts`
- Test: `src/data/repos/scheduleRepo.test.ts`

**Interfaces:**
- Produces(後續所有 task 都用):

```ts
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type ScheduleRule =
  | { kind: "daily"; times: string[] }
  | { kind: "weekly"; weekdays: Weekday[]; time: string }
  | { kind: "monthly"; dayOfMonth: number; time: string }
  | { kind: "interval"; everyDays: number; time: string }
  | { kind: "once"; date: string; time: string };
export interface Schedule { id; petId; recordType; title; rule; alertMinutesBefore; payloadTemplate?; active; startDate; endDate?; createdAt; updatedAt; deletedAt? }
export type NewSchedule = Omit<Schedule, "id" | "createdAt" | "updatedAt" | "deletedAt">;
scheduleRepo.add(input: NewSchedule): Promise<Schedule>
scheduleRepo.update(id: string, patch: Partial<NewSchedule>): Promise<void>
scheduleRepo.softDelete(id: string): Promise<void>
scheduleRepo.get(id: string): Promise<Schedule | undefined>
scheduleRepo.listActive(petId: string | null): Promise<Schedule[]>   // active && !deletedAt, createdAt asc
scheduleRepo.listAll(petId: string | null): Promise<Schedule[]>      // !deletedAt, createdAt asc
```

- [ ] **Step 1: 型別**

`src/data/types.ts` 末尾加:

```ts
/** 0 = Sunday … 6 = Saturday (JS Date.getDay convention). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Times are "HH:mm" (24h, zero padded); dates are YYYY-MM-DD. */
export type ScheduleRule =
  | { kind: "daily"; times: string[] }
  | { kind: "weekly"; weekdays: Weekday[]; time: string }
  | { kind: "monthly"; dayOfMonth: number; time: string } // clamps to the last day of shorter months
  | { kind: "interval"; everyDays: number; time: string } // counted from startDate
  | { kind: "once"; date: string; time: string };

export interface Schedule {
  id: string;
  petId: string;
  recordType: string;
  title: string;
  rule: ScheduleRule;
  alertMinutesBefore: number; // 0 = no alarm in the exported calendar
  payloadTemplate?: Record<string, unknown>; // overlaid on the type's defaultPayload when a todo is ticked
  active: boolean;
  startDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD, inclusive
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export type NewSchedule = Omit<Schedule, "id" | "createdAt" | "updatedAt" | "deletedAt">;
```

- [ ] **Step 2: Dexie v4**

`src/data/db.ts`:import 加 `Schedule`;class 內加 `schedules!: EntityTable<Schedule, "id">;`;constructor 末尾加

```ts
    // M2: schedules. `active` is a boolean and cannot be an IndexedDB key; filter it in JS.
    this.version(4).stores({
      settings: "key",
      pets: "id, archivedAt, updatedAt",
      records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey",
      photos: "id",
      schedules: "id, petId, updatedAt",
    });
```

`export const SCHEMA_VERSION = 4;`

- [ ] **Step 3: 寫失敗測試**

`src/data/repos/scheduleRepo.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import type { NewSchedule } from "@/data/types";

function sched(petId: string, extra: Partial<NewSchedule> = {}): NewSchedule {
  return { petId, recordType: "medication", title: "藥", rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", ...extra };
}

describe("scheduleRepo", () => {
  beforeEach(async () => {
    await db.schedules.clear();
  });

  it("adds a schedule and reads it back", async () => {
    const s = await scheduleRepo.add(sched("p1"));
    expect(s.id).toHaveLength(36);
    expect(await scheduleRepo.get(s.id)).toEqual(s);
  });

  it("listActive filters by pet, active and deleted; listAll keeps inactive", async () => {
    const a = await scheduleRepo.add(sched("p1"));
    const b = await scheduleRepo.add(sched("p1", { active: false }));
    await scheduleRepo.add(sched("p2"));
    const gone = await scheduleRepo.add(sched("p1"));
    await scheduleRepo.softDelete(gone.id);

    expect((await scheduleRepo.listActive("p1")).map((s) => s.id)).toEqual([a.id]);
    expect((await scheduleRepo.listActive(null)).map((s) => s.petId)).toEqual(["p1", "p2"]);
    expect((await scheduleRepo.listAll("p1")).map((s) => s.id)).toEqual([a.id, b.id]);
  });

  it("update removes an optional field set to undefined", async () => {
    const s = await scheduleRepo.add(sched("p1", { endDate: "2026-12-31", payloadTemplate: { name: "x" } }));
    await scheduleRepo.update(s.id, { endDate: undefined, payloadTemplate: undefined, title: "新" });
    const row = await scheduleRepo.get(s.id);
    expect(row?.title).toBe("新");
    expect(row).not.toHaveProperty("endDate");
    expect(row).not.toHaveProperty("payloadTemplate");
    expect(row!.updatedAt > s.updatedAt || row!.updatedAt === s.updatedAt).toBe(true);
  });
});
```

- [ ] **Step 4: 跑測試確認失敗**

Run: `npx vitest run src/data/repos/scheduleRepo.test.ts`
Expected: FAIL — 找不到模組。

- [ ] **Step 5: 實作 scheduleRepo**

`src/data/repos/scheduleRepo.ts`:

```ts
import { db } from "@/data/db";
import type { NewSchedule, Schedule } from "@/data/types";
import { nowIso } from "@/domain/time";

function alive(s: Schedule): boolean {
  return !s.deletedAt;
}

function byCreated(a: Schedule, b: Schedule): number {
  return a.createdAt.localeCompare(b.createdAt);
}

async function rows(petId: string | null): Promise<Schedule[]> {
  return petId === null ? db.schedules.toArray() : db.schedules.where("petId").equals(petId).toArray();
}

export const scheduleRepo = {
  async add(input: NewSchedule): Promise<Schedule> {
    const now = nowIso();
    const schedule: Schedule = { ...input, id: crypto.randomUUID(), createdAt: now, updatedAt: now };
    await db.schedules.add(schedule);
    return schedule;
  },
  /** Keys set to undefined are removed from the row (Dexie update semantics). */
  async update(id: string, patch: Partial<NewSchedule>): Promise<void> {
    await db.schedules.update(id, { ...patch, updatedAt: nowIso() });
  },
  async softDelete(id: string): Promise<void> {
    const now = nowIso();
    await db.schedules.update(id, { deletedAt: now, updatedAt: now });
  },
  get(id: string): Promise<Schedule | undefined> {
    return db.schedules.get(id);
  },
  async listActive(petId: string | null): Promise<Schedule[]> {
    return (await rows(petId)).filter((s) => alive(s) && s.active).sort(byCreated);
  },
  async listAll(petId: string | null): Promise<Schedule[]> {
    return (await rows(petId)).filter(alive).sort(byCreated);
  },
};
```

- [ ] **Step 6: 驗證**

Run: `npx vitest run src/data/repos && npm run typecheck`
Expected: PASS(既有 backupRepo 測試也過;它們 clear 四張表,schedules 表存在但不影響)。

- [ ] **Step 7: Commit**

```bash
git add src/data/types.ts src/data/db.ts src/data/repos/scheduleRepo.ts src/data/repos/scheduleRepo.test.ts
git commit -m "feat: schedules table (Dexie v4) and scheduleRepo"
```

---

### Task 7: occurrencesOn 純函式

**Files:**
- Create: `src/domain/schedule/occurrences.ts`
- Test: `src/domain/schedule/occurrences.test.ts`

**Interfaces:**
- Consumes: `Schedule`(Task 6)、`fromDayKey`(`src/domain/time.ts`)。
- Produces:

```ts
occurrencesOn(schedule: Schedule, dayKey: string): string[]   // sorted unique "HH:mm"
occurrenceKey(scheduleId: string, dayKey: string, time: string): string  // `${scheduleId}:${dayKey}:${time}`
occurrenceIso(dayKey: string, time: string): string           // local wall-clock -> ISO
```

- [ ] **Step 1: 寫失敗測試**

`src/domain/schedule/occurrences.test.ts`(2026-09-23 是週三):

```ts
import { describe, expect, it } from "vitest";
import type { Schedule, ScheduleRule } from "@/data/types";
import { occurrenceIso, occurrenceKey, occurrencesOn } from "@/domain/schedule/occurrences";
import { dayKey, timeLabel } from "@/domain/time";

function sched(rule: ScheduleRule, extra: Partial<Schedule> = {}): Schedule {
  return { id: "s1", petId: "p1", recordType: "medication", title: "藥", rule, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", createdAt: "", updatedAt: "", ...extra };
}

describe("occurrencesOn", () => {
  it("daily returns every time, sorted and deduped", () => {
    expect(occurrencesOn(sched({ kind: "daily", times: ["18:00", "08:00", "08:00"] }), "2026-09-23")).toEqual(["08:00", "18:00"]);
  });

  it("weekly matches the weekday only", () => {
    const s = sched({ kind: "weekly", weekdays: [1, 4], time: "20:00" });
    expect(occurrencesOn(s, "2026-09-23")).toEqual([]); // Wed
    expect(occurrencesOn(s, "2026-09-24")).toEqual(["20:00"]); // Thu
    expect(occurrencesOn(s, "2026-09-28")).toEqual(["20:00"]); // Mon
  });

  it("monthly clamps to the last day of shorter months", () => {
    const s = sched({ kind: "monthly", dayOfMonth: 31, time: "09:00" });
    expect(occurrencesOn(s, "2026-09-30")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2026-09-29")).toEqual([]);
    expect(occurrencesOn(s, "2026-10-31")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2027-02-28")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2028-02-29")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2028-02-28")).toEqual([]);
    expect(occurrencesOn(sched({ kind: "monthly", dayOfMonth: 15, time: "09:00" }), "2026-09-15")).toEqual(["09:00"]);
  });

  it("interval counts from startDate", () => {
    const s = sched({ kind: "interval", everyDays: 30, time: "09:00" }, { startDate: "2026-09-23" });
    expect(occurrencesOn(s, "2026-09-22")).toEqual([]);
    expect(occurrencesOn(s, "2026-09-23")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2026-10-22")).toEqual([]);
    expect(occurrencesOn(s, "2026-10-23")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2026-10-24")).toEqual([]);
  });

  it("once matches its date only", () => {
    const s = sched({ kind: "once", date: "2026-10-03", time: "10:30" });
    expect(occurrencesOn(s, "2026-10-03")).toEqual(["10:30"]);
    expect(occurrencesOn(s, "2026-10-04")).toEqual([]);
  });

  it("respects startDate, endDate (inclusive) and active", () => {
    const daily: ScheduleRule = { kind: "daily", times: ["08:00"] };
    expect(occurrencesOn(sched(daily, { startDate: "2026-09-23" }), "2026-09-22")).toEqual([]);
    expect(occurrencesOn(sched(daily, { endDate: "2026-09-25" }), "2026-09-25")).toEqual(["08:00"]);
    expect(occurrencesOn(sched(daily, { endDate: "2026-09-25" }), "2026-09-26")).toEqual([]);
    expect(occurrencesOn(sched(daily, { active: false }), "2026-09-23")).toEqual([]);
  });
});

describe("occurrenceKey / occurrenceIso", () => {
  it("builds the key in the fixed format", () => {
    expect(occurrenceKey("s1", "2026-09-23", "08:00")).toBe("s1:2026-09-23:08:00");
  });
  it("round-trips local wall-clock time", () => {
    const iso = occurrenceIso("2026-09-23", "08:05");
    expect(dayKey(iso)).toBe("2026-09-23");
    expect(timeLabel(iso)).toBe("08:05");
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run src/domain/schedule`
Expected: FAIL — 找不到模組。

- [ ] **Step 3: 實作**

`src/domain/schedule/occurrences.ts`:

```ts
import { differenceInCalendarDays, getDaysInMonth } from "date-fns";
import type { Schedule, Weekday } from "@/data/types";
import { fromDayKey } from "@/domain/time";

/** The "HH:mm" times a schedule fires on the given local day, sorted and unique. */
export function occurrencesOn(schedule: Schedule, dayKey: string): string[] {
  if (!schedule.active) return [];
  if (dayKey < schedule.startDate) return [];
  if (schedule.endDate && dayKey > schedule.endDate) return [];
  const rule = schedule.rule;
  const date = fromDayKey(dayKey);
  switch (rule.kind) {
    case "daily":
      return [...new Set(rule.times)].sort();
    case "weekly":
      return rule.weekdays.includes(date.getDay() as Weekday) ? [rule.time] : [];
    case "monthly":
      return date.getDate() === Math.min(rule.dayOfMonth, getDaysInMonth(date)) ? [rule.time] : [];
    case "interval":
      return differenceInCalendarDays(date, fromDayKey(schedule.startDate)) % rule.everyDays === 0 ? [rule.time] : [];
    case "once":
      return rule.date === dayKey ? [rule.time] : [];
  }
}

/** Stored on the record a ticked todo creates; unique index on records. */
export function occurrenceKey(scheduleId: string, dayKey: string, time: string): string {
  return `${scheduleId}:${dayKey}:${time}`;
}

/** Local day + "HH:mm" -> ISO string (the record's occurredAt). */
export function occurrenceIso(dayKey: string, time: string): string {
  const [h, m] = time.split(":").map(Number);
  const d = fromDayKey(dayKey);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}
```

- [ ] **Step 4: 驗證**

Run: `npx vitest run src/domain/schedule && npm run typecheck`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/domain/schedule
git commit -m "feat: occurrencesOn and occurrence keys for schedules"
```

---

### Task 8: recordRepo.listByOccurrenceKeys 與 todoRepo

**Files:**
- Modify: `src/data/repos/recordRepo.ts`
- Create: `src/data/repos/todoRepo.ts`
- Test: `src/data/repos/recordRepo.test.ts`、`src/data/repos/todoRepo.test.ts`

**Interfaces:**
- Consumes: `occurrenceIso`(Task 7)、`Schedule`(Task 6)、`RecordTypeDef`(`@/record-types/types`,只用 `payloadSchema` 與 `defaultPayload`)。
- Produces:

```ts
recordRepo.listByOccurrenceKeys(keys: string[]): Promise<PetRecord[]>
todoRepo.complete(item: { key: string; dayKey: string; time?: string }, schedule: Schedule, def: Pick<RecordTypeDef, "payloadSchema" | "defaultPayload">): Promise<"created" | "exists" | "invalid-template">
todoRepo.uncomplete(item: { recordId?: string }): Promise<void>
```

(`TodoItem` 在 Task 9 定義,結構相容這兩個參數型別。)

- [ ] **Step 1: 寫失敗測試(recordRepo)**

`src/data/repos/recordRepo.test.ts` 加:

```ts
  it("listByOccurrenceKeys returns live records for exactly those keys", async () => {
    const a = await recordRepo.add(rec("p1", "2026-09-23T00:00:00.000Z", "medication", { occurrenceKey: "s1:2026-09-23:08:00", source: "todo" }));
    await recordRepo.add(rec("p1", "2026-09-23T10:00:00.000Z", "medication", { occurrenceKey: "s1:2026-09-23:18:00", source: "todo" }));
    const gone = await recordRepo.add(rec("p1", "2026-09-22T00:00:00.000Z", "medication", { occurrenceKey: "s1:2026-09-22:08:00", source: "todo" }));
    await recordRepo.softDelete(gone.id);
    const list = await recordRepo.listByOccurrenceKeys(["s1:2026-09-23:08:00", "s1:2026-09-22:08:00", "nope"]);
    expect(list.map((r) => r.id)).toEqual([a.id]);
    expect(await recordRepo.listByOccurrenceKeys([])).toEqual([]);
  });
```

- [ ] **Step 2: 寫失敗測試(todoRepo)**

`src/data/repos/todoRepo.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { db } from "@/data/db";
import { recordRepo } from "@/data/repos/recordRepo";
import { todoRepo } from "@/data/repos/todoRepo";
import type { Schedule } from "@/data/types";
import { dayKey, timeLabel } from "@/domain/time";

const def = { payloadSchema: z.object({ name: z.string().min(1), dose: z.number().optional() }), defaultPayload: { name: "藥物" } };
const schedule: Schedule = {
  id: "s1", petId: "p1", recordType: "medication", title: "心絲蟲", rule: { kind: "daily", times: ["08:00"] },
  alertMinutesBefore: 0, active: true, startDate: "2026-09-01", createdAt: "", updatedAt: "",
};
const item = { key: "s1:2026-09-23:08:00", dayKey: "2026-09-23", time: "08:00" };

describe("todoRepo", () => {
  beforeEach(async () => {
    await db.records.clear();
  });

  it("complete creates a todo record with the merged payload at the scheduled time", async () => {
    expect(await todoRepo.complete(item, { ...schedule, payloadTemplate: { dose: 1 } }, def)).toBe("created");
    const [r] = await recordRepo.listByOccurrenceKeys([item.key]);
    expect(r.source).toBe("todo");
    expect(r.scheduleId).toBe("s1");
    expect(r.payload).toEqual({ name: "藥物", dose: 1 });
    expect(dayKey(r.occurredAt)).toBe("2026-09-23");
    expect(timeLabel(r.occurredAt)).toBe("08:00");
    expect(r.photoIds).toEqual([]);
  });

  it("complete twice returns exists and keeps one record", async () => {
    await todoRepo.complete(item, schedule, def);
    expect(await todoRepo.complete(item, schedule, def)).toBe("exists");
    expect(await db.records.count()).toBe(1);
  });

  it("complete refuses a template the schema rejects", async () => {
    expect(await todoRepo.complete(item, { ...schedule, payloadTemplate: { name: "" } }, def)).toBe("invalid-template");
    expect(await db.records.count()).toBe(0);
  });

  it("uncomplete soft-deletes the record and tolerates a missing one", async () => {
    await todoRepo.complete(item, schedule, def);
    const [r] = await recordRepo.listByOccurrenceKeys([item.key]);
    await todoRepo.uncomplete({ recordId: r.id });
    expect(await recordRepo.listByOccurrenceKeys([item.key])).toEqual([]);
    await expect(todoRepo.uncomplete({ recordId: "missing" })).resolves.toBeUndefined();
    await expect(todoRepo.uncomplete({})).resolves.toBeUndefined();
    // The key is free again after an uncheck.
    expect(await todoRepo.complete(item, schedule, def)).toBe("created");
  });
});
```

- [ ] **Step 3: 跑測試確認失敗**

Run: `npx vitest run src/data/repos/recordRepo.test.ts src/data/repos/todoRepo.test.ts`
Expected: FAIL。

- [ ] **Step 4: 實作 listByOccurrenceKeys**

`src/data/repos/recordRepo.ts` 的 `recordRepo` 內加:

```ts
  /** Exact lookup for todo done-state; soft-deleted rows have no key, the filter is belt and braces. */
  listByOccurrenceKeys(keys: string[]): Promise<PetRecord[]> {
    if (keys.length === 0) return Promise.resolve([]);
    return db.records.where("occurrenceKey").anyOf(keys).filter(alive).toArray();
  },
```

- [ ] **Step 5: 實作 todoRepo**

`src/data/repos/todoRepo.ts`:

```ts
import { recordRepo } from "@/data/repos/recordRepo";
import type { Schedule } from "@/data/types";
import { occurrenceIso } from "@/domain/schedule/occurrences";
import type { RecordTypeDef } from "@/record-types/types";

export type CompleteResult = "created" | "exists" | "invalid-template";

type TypeBits = Pick<RecordTypeDef, "payloadSchema" | "defaultPayload">;

export const todoRepo = {
  /**
   * Tick: create the record for one schedule occurrence. The unique occurrenceKey index
   * turns a double tap into "exists". A template the type's schema rejects creates nothing.
   */
  async complete(item: { key: string; dayKey: string; time?: string }, schedule: Schedule, def: TypeBits): Promise<CompleteResult> {
    if (!item.time) return "invalid-template";
    const parsed = def.payloadSchema.safeParse({ ...def.defaultPayload, ...schedule.payloadTemplate });
    if (!parsed.success) return "invalid-template";
    try {
      await recordRepo.add({
        petId: schedule.petId,
        type: schedule.recordType,
        occurredAt: occurrenceIso(item.dayKey, item.time),
        photoIds: [],
        payload: parsed.data as Record<string, unknown>,
        source: "todo",
        scheduleId: schedule.id,
        occurrenceKey: item.key,
      });
      return "created";
    } catch (err) {
      if (err instanceof Error && err.name === "ConstraintError") return "exists";
      throw err;
    }
  },
  /** Untick: soft-delete the record, which also frees the occurrenceKey. */
  async uncomplete(item: { recordId?: string }): Promise<void> {
    if (!item.recordId) return;
    if (!(await recordRepo.get(item.recordId))) return;
    await recordRepo.softDelete(item.recordId);
  },
};
```

- [ ] **Step 6: 驗證**

Run: `npx vitest run src/data/repos && npm run typecheck`
Expected: PASS。若 `complete twice` 測試拿到的不是 `"exists"`,印出 `err.name` 確認 Dexie 在 fake-indexeddb 下拋的是 `ConstraintError`(Dexie 也可能包成 `BulkError`;單筆 `add` 應是 `ConstraintError`)。

- [ ] **Step 7: Commit**

```bash
git add src/data/repos/recordRepo.ts src/data/repos/recordRepo.test.ts src/data/repos/todoRepo.ts src/data/repos/todoRepo.test.ts
git commit -m "feat: todoRepo complete/uncomplete and occurrence key lookup"
```

---

### Task 9: buildTodos 純函式

**Files:**
- Create: `src/domain/todo/buildTodos.ts`
- Test: `src/domain/todo/buildTodos.test.ts`

**Interfaces:**
- Consumes: `occurrencesOn`、`occurrenceKey`(Task 7)、`backupStatus`(`src/domain/backupStatus.ts`)、`ageText` 不用,改用 date-fns `differenceInYears`。
- Produces:

```ts
export const TODO_WINDOW_DAYS = 7;
export interface TodoItem {
  key: string; kind: "schedule" | "anniversary" | "backup"; petId: string | null; dayKey: string;
  time?: string; title: string; recordType?: string; scheduleId?: string;
  done: boolean; recordId?: string; overdue: boolean; editable: boolean; tone?: "warn" | "danger";
}
todoWindow(todayKey: string, daysBack = TODO_WINDOW_DAYS): string[]   // [today-7 … today]
expectedKeys(schedules: Schedule[], days: string[]): string[]
buildTodos(input: { schedules: Schedule[]; pets: Pet[]; records: PetRecord[]; days: string[]; today: string; lastBackupAt: string | null }): TodoItem[]
```

- [ ] **Step 1: 寫失敗測試**

`src/domain/todo/buildTodos.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { Pet, PetRecord, Schedule } from "@/data/types";
import { buildTodos, expectedKeys, todoWindow } from "@/domain/todo/buildTodos";

const pet = (id: string, extra: Partial<Pet> = {}): Pet => ({ id, name: id === "p1" ? "小黑" : "咪咪", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: "", updatedAt: "", ...extra });
const sched = (id: string, petId: string, extra: Partial<Schedule> = {}): Schedule => ({
  id, petId, recordType: "medication", title: "藥", rule: { kind: "daily", times: ["08:00", "18:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", createdAt: "", updatedAt: "", ...extra,
});
const rec = (id: string, occurrenceKey: string, type = "medication"): PetRecord => ({ id, petId: "p1", type, occurredAt: "2026-09-22T00:00:00.000Z", photoIds: [], payload: {}, source: "todo", occurrenceKey, createdAt: "", updatedAt: "" });
const base = { pets: [pet("p1")], records: [] as PetRecord[], today: "2026-09-23", lastBackupAt: "2026-09-20T00:00:00.000Z" };

describe("todoWindow / expectedKeys", () => {
  it("window is the 7 days before today plus today", () => {
    expect(todoWindow("2026-10-03")).toEqual(["2026-09-26", "2026-09-27", "2026-09-28", "2026-09-29", "2026-09-30", "2026-10-01", "2026-10-02", "2026-10-03"]);
  });
  it("expectedKeys expands every schedule over every day", () => {
    expect(expectedKeys([sched("s1", "p1")], ["2026-09-22", "2026-09-23"])).toEqual(["s1:2026-09-22:08:00", "s1:2026-09-22:18:00", "s1:2026-09-23:08:00", "s1:2026-09-23:18:00"]);
  });
});

describe("buildTodos", () => {
  it("marks done by key, overdue for past unfinished items, sorted by day then time", () => {
    const items = buildTodos({ ...base, schedules: [sched("s1", "p1")], records: [rec("r1", "s1:2026-09-22:08:00")], days: ["2026-09-22", "2026-09-23"] });
    expect(items.map((i) => [i.dayKey, i.time, i.done, i.overdue, i.editable])).toEqual([
      ["2026-09-22", "08:00", true, false, true],
      ["2026-09-22", "18:00", false, true, true],
      ["2026-09-23", "08:00", false, false, true],
      ["2026-09-23", "18:00", false, false, true],
    ]);
    expect(items[0].recordId).toBe("r1");
    expect(items[0].key).toBe("s1:2026-09-22:08:00");
    expect(items[0].scheduleId).toBe("s1");
    expect(items[0].recordType).toBe("medication");
    expect(items[0].title).toBe("藥");
  });

  it("done state ignores the record type (schedule type changed later)", () => {
    const items = buildTodos({ ...base, schedules: [sched("s1", "p1")], records: [rec("r1", "s1:2026-09-23:08:00", "weight")], days: ["2026-09-23"] });
    expect(items[0].done).toBe(true);
  });

  it("drops schedules whose pet is not in the list (archived) and orders pets by list order", () => {
    const items = buildTodos({ ...base, pets: [pet("p2"), pet("p1")], schedules: [sched("s1", "p1"), sched("s2", "p2"), sched("s3", "gone")], days: ["2026-09-23"] });
    expect(items.map((i) => `${i.petId}:${i.time}`)).toEqual(["p2:08:00", "p1:08:00", "p2:18:00", "p1:18:00"]);
  });

  it("future days are read-only previews", () => {
    const items = buildTodos({ ...base, schedules: [sched("s1", "p1")], days: ["2026-09-24"] });
    expect(items.every((i) => !i.editable && !i.overdue)).toBe(true);
  });

  it("adds anniversary rows on the day only, ahead of schedule rows", () => {
    const p = pet("p1", { birthday: "2024-09-23", homecomingDate: "2025-09-22", anniversaries: [{ id: "a1", name: "結紮日", icon: "Cake", date: "2026-09-23", remind: true }, { id: "a2", name: "靜音", icon: "Cake", date: "2026-09-23", remind: false }] });
    const items = buildTodos({ ...base, pets: [p], schedules: [sched("s1", "p1")], days: ["2026-09-22", "2026-09-23"] });
    const titles = items.filter((i) => i.kind === "anniversary").map((i) => [i.dayKey, i.title]);
    expect(titles).toEqual([
      ["2026-09-22", "小黑 到家 1 週年"],
      ["2026-09-23", "小黑 2 歲生日"],
      ["2026-09-23", "小黑:結紮日"],
    ]);
    const today = items.filter((i) => i.dayKey === "2026-09-23");
    expect(today.map((i) => i.kind)).toEqual(["anniversary", "anniversary", "schedule", "schedule"]);
    expect(today[0].editable).toBe(false);
    expect(today[0].overdue).toBe(false);
  });

  it("adds a backup row when a backup is due, only on today", () => {
    const due = buildTodos({ ...base, schedules: [], lastBackupAt: null, days: ["2026-09-22", "2026-09-23"] });
    expect(due.map((i) => [i.kind, i.dayKey, i.petId, i.tone])).toEqual([["backup", "2026-09-23", null, "warn"]]);
    expect(due[0].title).toContain("還沒有備份過");
    const danger = buildTodos({ ...base, schedules: [], lastBackupAt: "2026-05-01T00:00:00.000Z", days: ["2026-09-23"] });
    expect(danger[0].tone).toBe("danger");
    expect(buildTodos({ ...base, schedules: [], days: ["2026-09-23"] })).toEqual([]);
    expect(buildTodos({ ...base, schedules: [], lastBackupAt: null, days: ["2026-09-22"] })).toEqual([]);
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run src/domain/todo`
Expected: FAIL — 找不到模組。

- [ ] **Step 3: 實作**

`src/domain/todo/buildTodos.ts`:

```ts
import { differenceInYears } from "date-fns";
import type { Pet, PetRecord, Schedule } from "@/data/types";
import { backupStatus } from "@/domain/backupStatus";
import { occurrenceKey, occurrencesOn } from "@/domain/schedule/occurrences";
import { dayKey, fromDayKey } from "@/domain/time";

export const TODO_WINDOW_DAYS = 7;

export interface TodoItem {
  /** schedule: the occurrenceKey; anniversary: `anniv:<petId>:<id>:<day>`; backup: `backup:<day>` */
  key: string;
  kind: "schedule" | "anniversary" | "backup";
  petId: string | null;
  dayKey: string;
  time?: string;
  title: string;
  recordType?: string;
  scheduleId?: string;
  done: boolean;
  recordId?: string;
  /** Past day and not done. */
  overdue: boolean;
  /** Can be ticked: a schedule row on today or a past day. */
  editable: boolean;
  tone?: "warn" | "danger";
}

export interface BuildTodosInput {
  schedules: Schedule[];
  pets: Pet[];
  records: PetRecord[];
  days: string[];
  today: string;
  lastBackupAt: string | null;
}

/** The dayKeys shown on the home page: `daysBack` days before today, then today. */
export function todoWindow(todayKey: string, daysBack = TODO_WINDOW_DAYS): string[] {
  const t = fromDayKey(todayKey);
  return Array.from({ length: daysBack + 1 }, (_, i) => dayKey(new Date(t.getFullYear(), t.getMonth(), t.getDate() - daysBack + i)));
}

/** Every occurrenceKey the UI has to look up for these schedules and days. */
export function expectedKeys(schedules: Schedule[], days: string[]): string[] {
  const keys: string[] = [];
  for (const s of schedules) for (const day of days) for (const time of occurrencesOn(s, day)) keys.push(occurrenceKey(s.id, day, time));
  return keys;
}

/** True when `dateKey`'s month/day falls on `day` (Feb 29 rolls to Mar 1 in common years). */
function anniversaryFallsOn(dateKey: string, day: string): boolean {
  if (dateKey > day) return false;
  const d = fromDayKey(dateKey);
  const year = fromDayKey(day).getFullYear();
  return dayKey(new Date(year, d.getMonth(), d.getDate())) === day;
}

function anniversaryRows(pet: Pet, day: string): TodoItem[] {
  const rows: TodoItem[] = [];
  const row = (id: string, title: string): TodoItem => ({ key: `anniv:${pet.id}:${id}:${day}`, kind: "anniversary", petId: pet.id, dayKey: day, title, done: false, overdue: false, editable: false });
  if (pet.birthday && anniversaryFallsOn(pet.birthday, day)) {
    const years = differenceInYears(fromDayKey(day), fromDayKey(pet.birthday));
    if (years >= 1) rows.push(row("birthday", `${pet.name} ${years} 歲生日`));
  }
  if (pet.homecomingDate && anniversaryFallsOn(pet.homecomingDate, day)) {
    const years = differenceInYears(fromDayKey(day), fromDayKey(pet.homecomingDate));
    if (years >= 1) rows.push(row("homecoming", `${pet.name} 到家 ${years} 週年`));
  }
  for (const a of pet.anniversaries) if (a.remind && anniversaryFallsOn(a.date, day)) rows.push(row(a.id, `${pet.name}:${a.name}`));
  return rows;
}

const KIND_RANK: Record<TodoItem["kind"], number> = { anniversary: 0, backup: 1, schedule: 2 };

export function buildTodos(input: BuildTodosInput): TodoItem[] {
  const { schedules, pets, records, days, today, lastBackupAt } = input;
  const petIndex = new Map(pets.map((p, i) => [p.id, i]));
  const recordByKey = new Map<string, PetRecord>();
  for (const r of records) if (r.occurrenceKey) recordByKey.set(r.occurrenceKey, r);

  const items: TodoItem[] = [];
  for (const day of days) {
    const past = day < today;
    const future = day > today;
    for (const pet of pets) items.push(...anniversaryRows(pet, day));
    if (day === today) {
      const status = backupStatus(lastBackupAt, true, fromDayKey(today));
      if (status.level !== "ok") {
        items.push({ key: `backup:${day}`, kind: "backup", petId: null, dayKey: day, title: status.message, done: false, overdue: false, editable: false, tone: status.level });
      }
    }
    for (const s of schedules) {
      if (!petIndex.has(s.petId)) continue;
      for (const time of occurrencesOn(s, day)) {
        const key = occurrenceKey(s.id, day, time);
        const record = recordByKey.get(key);
        items.push({
          key,
          kind: "schedule",
          petId: s.petId,
          dayKey: day,
          time,
          title: s.title,
          recordType: s.recordType,
          scheduleId: s.id,
          done: record !== undefined,
          recordId: record?.id,
          overdue: past && record === undefined,
          editable: !future,
        });
      }
    }
  }

  // Array.prototype.sort is stable: rows that tie keep insertion order
  // (anniversaries: birthday, homecoming, custom; schedules: repo order).
  return items.sort(
    (a, b) =>
      a.dayKey.localeCompare(b.dayKey) ||
      KIND_RANK[a.kind] - KIND_RANK[b.kind] ||
      (a.time ?? "").localeCompare(b.time ?? "") ||
      (petIndex.get(a.petId ?? "") ?? -1) - (petIndex.get(b.petId ?? "") ?? -1),
  );
}
```

- [ ] **Step 4: 驗證**

Run: `npx vitest run src/domain/todo && npm run typecheck`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/domain/todo
git commit -m "feat: buildTodos expands schedules, anniversaries and the backup reminder"
```

---

### Task 10: 備份格式 v4(schedules)

**Files:**
- Modify: `src/domain/backup/schema.ts`、`src/domain/backup/pack.ts`、`src/domain/backup/unpack.ts`
- Modify: `src/data/repos/backupRepo.ts`
- Modify: `src/pages/more/BackupPage.tsx`(摘要多一項)
- Test: `src/domain/backup/backup.test.ts`、`src/data/repos/backupRepo.test.ts`

**Interfaces:**
- Consumes: `Schedule`(Task 6)。
- Produces: `scheduleRuleSchema`、`scheduleSchema`;`backupDataSchema.schedules`(輸入可省略,輸出必有);`manifestSchema.counts.schedules?`;`backupRepo.exportAll` / `replaceAll` 含 schedules。

- [ ] **Step 1: 寫失敗測試(domain)**

`src/domain/backup/backup.test.ts`:

1. 把 `const data: BackupData = {...}` 補上 `schedules: [],`。
2. 「packs manifest, data and photos」測試裡 manifest 的預期改為 `counts: { pets: 1, records: 2, photos: 1, schedules: 0 }`。
3. 加測試:

```ts
  it("accepts a v3 backup without schedules and round-trips a v4 one", () => {
    const v3 = { pets: data.pets, records: data.records, photos: data.photos, settings: data.settings };
    const zipV3 = zipSync({
      "manifest.json": strToU8(JSON.stringify({ app: "pet-health", schemaVersion: 3, exportedAt: now, counts: { pets: 1, records: 2, photos: 1 } })),
      "data.json": strToU8(JSON.stringify(v3)),
      "photos/ph1.jpg": [new Uint8Array([1, 2, 3]), { level: 0 }],
    });
    const old = unpackBackup(zipV3, schemas, 4);
    expect(old.ok).toBe(true);
    if (old.ok) expect(old.bundle.data.schedules).toEqual([]);

    const schedule = {
      id: "s1", petId: "p1", recordType: "medication", title: "藥", rule: { kind: "weekly" as const, weekdays: [1, 4], time: "20:00" },
      alertMinutesBefore: 10, payloadTemplate: { name: "x" }, active: true, startDate: "2026-09-01", endDate: "2026-12-31", createdAt: now, updatedAt: now,
    };
    const v4: BackupData = { ...data, schedules: [schedule] };
    const result = unpackBackup(packBackup(v4, photos, now, 4), schemas, 4);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bundle.data.schedules).toEqual([schedule]);
      expect(result.bundle.manifest.counts.schedules).toBe(1);
    }
  });

  it("rejects a schedule with a bad rule or an unknown pet", () => {
    const bad: BackupData = {
      ...data,
      schedules: [
        { id: "s1", petId: "nope", recordType: "medication", title: "藥", rule: { kind: "daily", times: ["8:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", createdAt: now, updatedAt: now },
      ],
    };
    const result = unpackBackup(packBackup(bad, photos, now, 4), schemas, 4);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join("\n")).toContain("data.schedules[0].rule");
    }
    const unknownPet: BackupData = { ...bad, schedules: [{ ...bad.schedules[0], rule: { kind: "daily", times: ["08:00"] } }] };
    const r2 = unpackBackup(packBackup(unknownPet, photos, now, 4), schemas, 4);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.errors).toContain("schedules[0] (藥): 找不到寵物 nope");
  });
```

- [ ] **Step 2: 寫失敗測試(repo)**

`src/data/repos/backupRepo.test.ts`:`clearAll` 加 `db.schedules.clear()`;「replaceAll wipes」測試的輸入物件加 `schedules: []`;加測試:

```ts
  it("exports and restores schedules", async () => {
    const pet = await petRepo.create({ name: "A", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const s = await scheduleRepo.add({ petId: pet.id, recordType: "medication", title: "藥", rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01" });
    const { data, photos } = await backupRepo.exportAll();
    expect(data.schedules.map((x) => x.id)).toEqual([s.id]);

    await backupRepo.replaceAll({ ...data, schedules: [{ ...data.schedules[0], title: "改" }] }, photos);
    expect((await scheduleRepo.get(s.id))?.title).toBe("改");
  });
```

並在檔頭加 `import { scheduleRepo } from "@/data/repos/scheduleRepo";`。

- [ ] **Step 3: 跑測試確認失敗**

Run: `npx vitest run src/domain/backup src/data/repos/backupRepo.test.ts`
Expected: FAIL(typecheck 也會抱怨 `schedules` 不在型別上)。

- [ ] **Step 4: schema**

`src/domain/backup/schema.ts`:在 `const day = ...` 之後加

```ts
const time = z.string().regex(/^\d{2}:\d{2}$/);
const weekday = z.int().min(0).max(6);

export const scheduleRuleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("daily"), times: z.array(time).min(1).max(6) }),
  z.object({ kind: z.literal("weekly"), weekdays: z.array(weekday).min(1).max(7), time }),
  z.object({ kind: z.literal("monthly"), dayOfMonth: z.int().min(1).max(31), time }),
  z.object({ kind: z.literal("interval"), everyDays: z.int().min(1).max(365), time }),
  z.object({ kind: z.literal("once"), date: day, time }),
]);

export const scheduleSchema = z.object({
  id: z.string().min(1),
  petId: z.string().min(1),
  recordType: z.string().min(1),
  title: z.string().min(1),
  rule: scheduleRuleSchema,
  alertMinutesBefore: z.int().min(0),
  payloadTemplate: z.record(z.string(), z.unknown()).optional(),
  active: z.boolean(),
  startDate: day,
  endDate: day.optional(),
  createdAt: iso,
  updatedAt: iso,
  deletedAt: iso.optional(),
});
```

`manifestSchema.counts` 改為 `z.object({ pets: z.int().min(0), records: z.int().min(0), photos: z.int().min(0), schedules: z.int().min(0).optional() })`。
`backupDataSchema` 加 `schedules: z.array(scheduleSchema).default([]),`(v3 備份沒有這個 key)。

- [ ] **Step 5: pack / unpack**

`src/domain/backup/pack.ts`:manifest 的 `counts` 改為 `{ pets: data.pets.length, records: data.records.length, photos: photos.size, schedules: data.schedules.length }`。

`src/domain/backup/unpack.ts`:重複 id 檢查的表清單加 `["schedules", data.data.schedules]`;在 records 的 forEach 之後加

```ts
  data.data.schedules.forEach((s, i) => {
    if (!petIds.has(s.petId)) errors.push(`schedules[${i}] (${s.title}): 找不到寵物 ${s.petId}`);
  });
```

- [ ] **Step 6: backupRepo**

`src/data/repos/backupRepo.ts`:

- import 加 `Schedule` 型別。
- `exportAll`:`Promise.all` 多取 `db.schedules.toArray()`,回傳 `schedules: schedules as BackupData["schedules"]`。
- `replaceAll`:transaction 表清單加 `db.schedules`;`clear` 清單加 `db.schedules.clear()`;寫入加 `await db.schedules.bulkAdd(data.schedules as Schedule[]);`。
- 檔頭註解「four tables」改為「five tables」。

- [ ] **Step 7: BackupPage 摘要**

`src/pages/more/BackupPage.tsx` 的摘要行改為:

```tsx
                {bundle.manifest.counts.pets} 隻寵物 · {bundle.manifest.counts.records} 筆紀錄 · {bundle.manifest.counts.photos} 張照片 · {bundle.manifest.counts.schedules ?? 0} 個提醒
```

- [ ] **Step 8: 驗證**

Run: `npm run typecheck && npx vitest run src/domain/backup src/data/repos && npx playwright test tests/e2e/backup.spec.ts`
Expected: 全部 PASS。

- [ ] **Step 9: Commit**

```bash
git add src/domain/backup src/data/repos/backupRepo.ts src/data/repos/backupRepo.test.ts src/pages/more/BackupPage.tsx
git commit -m "feat: include schedules in backups (schema v4)"
```

---

### Task 11: ICS 產生器

**Files:**
- Create: `src/domain/ics/buildIcs.ts`
- Test: `src/domain/ics/buildIcs.test.ts`

**Interfaces:**
- Consumes: `Schedule`、`Pet`;`dayKey`、`fromDayKey`(`src/domain/time.ts`)。
- Produces:

```ts
buildIcs(input: { schedules: Schedule[]; pets: Pet[]; now: Date }): string
icsFileName(now: Date): string          // pet-health-YYYY-MM-DD.ics
escapeText(s: string): string           // exported for tests
foldLine(line: string): string          // exported for tests
```

- [ ] **Step 1: 寫失敗測試**

`src/domain/ics/buildIcs.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { Pet, Schedule } from "@/data/types";
import { buildIcs, escapeText, foldLine, icsFileName } from "@/domain/ics/buildIcs";

const now = new Date("2026-09-23T01:02:03.000Z");
const pet: Pet = { id: "p1", name: "小黑", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: "", updatedAt: "" };
const sched = (extra: Partial<Schedule>): Schedule => ({
  id: "s1", petId: "p1", recordType: "medication", title: "心絲蟲藥", rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", createdAt: "", updatedAt: "", ...extra,
});
const lines = (ics: string) => ics.split("\r\n");
const events = (ics: string) => ics.split("BEGIN:VEVENT").slice(1);

describe("buildIcs", () => {
  it("wraps events in a calendar with CRLF line ends", () => {
    const ics = buildIcs({ schedules: [], pets: [], now });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//pet-health//zh-TW\r\nCALSCALE:GREGORIAN\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(icsFileName(new Date(2026, 8, 23, 9))).toBe("pet-health-2026-09-23.ics");
  });

  it("daily: one VEVENT per time with an alarm", () => {
    const ics = buildIcs({ schedules: [sched({ rule: { kind: "daily", times: ["18:00", "08:00"] }, alertMinutesBefore: 10 })], pets: [pet], now });
    const ev = events(ics);
    expect(ev).toHaveLength(2);
    expect(ev[0]).toContain("UID:s1-0@pet-health\r\n");
    expect(ev[0]).toContain("DTSTAMP:20260923T010203Z\r\n");
    expect(ev[0]).toContain("DTSTART:20260901T080000\r\n");
    expect(ev[0]).toContain("DURATION:PT15M\r\n");
    expect(ev[0]).toContain("SUMMARY:小黑:心絲蟲藥\r\n");
    expect(ev[0]).toContain("DESCRIPTION:打開寵物健康記錄打勾完成\r\n");
    expect(ev[0]).toContain("RRULE:FREQ=DAILY\r\n");
    expect(ev[0]).toContain("BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:小黑:心絲蟲藥\r\nTRIGGER:-PT10M\r\nEND:VALARM\r\n");
    expect(ev[1]).toContain("UID:s1-1@pet-health\r\n");
    expect(ev[1]).toContain("DTSTART:20260901T180000\r\n");
  });

  it("weekly: first matching weekday on or after startDate, BYDAY codes", () => {
    const ics = buildIcs({ schedules: [sched({ rule: { kind: "weekly", weekdays: [4, 1], time: "20:00" }, startDate: "2026-09-23" })], pets: [pet], now });
    expect(ics).toContain("UID:s1@pet-health\r\n");
    expect(ics).toContain("DTSTART:20260924T200000\r\n");
    expect(ics).toContain("RRULE:FREQ=WEEKLY;BYDAY=MO,TH\r\n");
    expect(ics).not.toContain("VALARM");
  });

  it("monthly: plain BYMONTHDAY up to 28, clamp expression above", () => {
    const a = buildIcs({ schedules: [sched({ rule: { kind: "monthly", dayOfMonth: 15, time: "09:00" }, startDate: "2026-09-23" })], pets: [pet], now });
    expect(a).toContain("DTSTART:20261015T090000\r\n");
    expect(a).toContain("RRULE:FREQ=MONTHLY;BYMONTHDAY=15\r\n");
    const b = buildIcs({ schedules: [sched({ rule: { kind: "monthly", dayOfMonth: 31, time: "09:00" }, startDate: "2026-09-23" })], pets: [pet], now });
    expect(b).toContain("DTSTART:20260930T090000\r\n");
    expect(b).toContain("RRULE:FREQ=MONTHLY;BYMONTHDAY=31,-1;BYSETPOS=1\r\n");
  });

  it("interval and once", () => {
    const a = buildIcs({ schedules: [sched({ rule: { kind: "interval", everyDays: 30, time: "09:00" }, startDate: "2026-09-23", endDate: "2026-12-31" })], pets: [pet], now });
    expect(a).toContain("DTSTART:20260923T090000\r\n");
    expect(a).toContain("RRULE:FREQ=DAILY;INTERVAL=30;UNTIL=20261231T235959\r\n");
    const b = buildIcs({ schedules: [sched({ rule: { kind: "once", date: "2026-10-03", time: "10:30" } })], pets: [pet], now });
    expect(b).toContain("DTSTART:20261003T103000\r\n");
    expect(b).not.toContain("RRULE");
    const outside = buildIcs({ schedules: [sched({ rule: { kind: "once", date: "2026-08-01", time: "10:30" } })], pets: [pet], now });
    expect(events(outside)).toHaveLength(0);
  });

  it("skips inactive schedules and schedules of pets not passed in", () => {
    const ics = buildIcs({ schedules: [sched({ active: false }), sched({ id: "s2", petId: "other" })], pets: [pet], now });
    expect(events(ics)).toHaveLength(0);
  });

  it("anniversaries: yearly all-day events with a 09:00 alarm, custom ones only when remind is on", () => {
    const p: Pet = { ...pet, birthday: "2024-02-10", homecomingDate: "2024-04-01", anniversaries: [{ id: "a1", name: "結紮日", icon: "Cake", date: "2025-05-05", remind: true }, { id: "a2", name: "無", icon: "Cake", date: "2025-06-06", remind: false }] };
    const ics = buildIcs({ schedules: [], pets: [p], now });
    const ev = events(ics);
    expect(ev).toHaveLength(3);
    expect(ev[0]).toContain("UID:p1-birthday@pet-health\r\n");
    expect(ev[0]).toContain("DTSTART;VALUE=DATE:20240210\r\n");
    expect(ev[0]).toContain("SUMMARY:小黑:生日\r\n");
    expect(ev[0]).toContain("RRULE:FREQ=YEARLY\r\n");
    expect(ev[0]).toContain("TRIGGER:PT9H\r\n");
    expect(ev[0]).not.toContain("DURATION");
    expect(ev[1]).toContain("UID:p1-homecoming@pet-health\r\n");
    expect(ev[1]).toContain("SUMMARY:小黑:到家紀念日\r\n");
    expect(ev[2]).toContain("UID:p1-anniv-a1@pet-health\r\n");
    expect(ev[2]).toContain("SUMMARY:小黑:結紮日\r\n");
  });

  it("escapes and folds text without splitting a multi-byte character", () => {
    expect(escapeText("a;b,c\\d\ne")).toBe("a\\;b\\,c\\\\d\\ne");
    const long = "心絲蟲藥每月一次不要忘記要在早上餵完飯之後給牠吃並且觀察有沒有嘔吐";
    const ics = buildIcs({ schedules: [sched({ title: `${long};x,y` })], pets: [pet], now });
    const physical = lines(ics);
    for (const l of physical) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain(`SUMMARY:小黑:${long}\\;x\\,y\r\n`);
    const folded = foldLine(`SUMMARY:${long}`);
    expect(folded.split("\r\n ").length).toBeGreaterThan(1);
    expect(folded.replace(/\r\n /g, "")).toBe(`SUMMARY:${long}`);
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run src/domain/ics`
Expected: FAIL — 找不到模組。

- [ ] **Step 3: 實作**

`src/domain/ics/buildIcs.ts`:

```ts
import { getDaysInMonth } from "date-fns";
import type { Pet, Schedule } from "@/data/types";
import { dayKey, fromDayKey } from "@/domain/time";

const CRLF = "\r\n";
const BYDAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const DESCRIPTION = "打開寵物健康記錄打勾完成";
const MAX_OCTETS = 75;

/** RFC 5545 3.3.11 TEXT escaping. */
export function escapeText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** RFC 5545 3.1: fold at 75 octets with CRLF + space, always on a character boundary. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  const parts: string[] = [];
  let current = "";
  let octets = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = parts.length === 0 ? MAX_OCTETS : MAX_OCTETS - 1; // continuation lines start with a space
    if (octets + n > limit) {
      parts.push(current);
      current = ch;
      octets = n;
    } else {
      current += ch;
      octets += n;
    }
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

function compactDay(key: string): string {
  return key.replace(/-/g, "");
}

/** Floating local time: no TZID, the calendar app applies the device zone. */
function localDateTime(key: string, time: string): string {
  return `${compactDay(key)}T${time.replace(":", "")}00`;
}

function utcStamp(now: Date): string {
  return now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

interface IcsEvent {
  uid: string;
  summary: string;
  /** Full DTSTART property, parameters included. */
  dtstart: string;
  rrule?: string;
  alarm?: string;
  timed: boolean;
}

function firstWeekly(startDate: string, weekdays: number[]): string {
  const start = fromDayKey(startDate);
  for (let i = 0; i < 7; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    if (weekdays.includes(d.getDay())) return dayKey(d);
  }
  return startDate;
}

function firstMonthly(startDate: string, dayOfMonth: number): string {
  const start = fromDayKey(startDate);
  for (let m = 0; m < 2; m++) {
    const first = new Date(start.getFullYear(), start.getMonth() + m, 1);
    const d = new Date(first.getFullYear(), first.getMonth(), Math.min(dayOfMonth, getDaysInMonth(first)));
    if (d >= start) return dayKey(d);
  }
  return startDate;
}

function scheduleEvents(s: Schedule, pet: Pet): IcsEvent[] {
  if (!s.active) return [];
  if (s.endDate && s.endDate < s.startDate) return [];
  const until = s.endDate ? `;UNTIL=${compactDay(s.endDate)}T235959` : "";
  const alarm = s.alertMinutesBefore > 0 ? `-PT${s.alertMinutesBefore}M` : undefined;
  const base = { summary: `${pet.name}:${s.title}`, alarm, timed: true };
  const uid = `${s.id}@pet-health`;
  const r = s.rule;
  switch (r.kind) {
    case "daily":
      return [...new Set(r.times)].sort().map((t, i) => ({ ...base, uid: `${s.id}-${i}@pet-health`, dtstart: `DTSTART:${localDateTime(s.startDate, t)}`, rrule: `FREQ=DAILY${until}` }));
    case "weekly": {
      const days = [...new Set(r.weekdays)].sort((a, b) => a - b);
      return [{ ...base, uid, dtstart: `DTSTART:${localDateTime(firstWeekly(s.startDate, days), r.time)}`, rrule: `FREQ=WEEKLY;BYDAY=${days.map((d) => BYDAY[d]).join(",")}${until}` }];
    }
    case "monthly": {
      // Days 29-31 do not exist in every month; "day n or the last day" keeps the app's clamp rule.
      const byDay = r.dayOfMonth <= 28 ? `BYMONTHDAY=${r.dayOfMonth}` : `BYMONTHDAY=${r.dayOfMonth},-1;BYSETPOS=1`;
      return [{ ...base, uid, dtstart: `DTSTART:${localDateTime(firstMonthly(s.startDate, r.dayOfMonth), r.time)}`, rrule: `FREQ=MONTHLY;${byDay}${until}` }];
    }
    case "interval":
      return [{ ...base, uid, dtstart: `DTSTART:${localDateTime(s.startDate, r.time)}`, rrule: `FREQ=DAILY;INTERVAL=${r.everyDays}${until}` }];
    case "once":
      if (r.date < s.startDate || (s.endDate && r.date > s.endDate)) return [];
      return [{ ...base, uid, dtstart: `DTSTART:${localDateTime(r.date, r.time)}` }];
  }
}

function anniversaryEvents(pet: Pet): IcsEvent[] {
  const ev = (id: string, title: string, date: string): IcsEvent => ({
    uid: `${pet.id}-${id}@pet-health`,
    summary: `${pet.name}:${title}`,
    dtstart: `DTSTART;VALUE=DATE:${compactDay(date)}`,
    rrule: "FREQ=YEARLY",
    alarm: "PT9H", // all-day events start at midnight; +9h = 09:00
    timed: false,
  });
  const out: IcsEvent[] = [];
  if (pet.birthday) out.push(ev("birthday", "生日", pet.birthday));
  if (pet.homecomingDate) out.push(ev("homecoming", "到家紀念日", pet.homecomingDate));
  for (const a of pet.anniversaries) if (a.remind) out.push(ev(`anniv-${a.id}`, a.name, a.date));
  return out;
}

function eventLines(e: IcsEvent, stamp: string): string[] {
  const lines = ["BEGIN:VEVENT", `UID:${e.uid}`, `DTSTAMP:${stamp}`, e.dtstart];
  if (e.timed) lines.push("DURATION:PT15M");
  lines.push(`SUMMARY:${escapeText(e.summary)}`, `DESCRIPTION:${escapeText(DESCRIPTION)}`);
  if (e.rrule) lines.push(`RRULE:${e.rrule}`);
  if (e.alarm) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(e.summary)}`, `TRIGGER:${e.alarm}`, "END:VALARM");
  lines.push("END:VEVENT");
  return lines;
}

/** All active schedules of the given pets plus their anniversaries, as one iCalendar file. */
export function buildIcs(input: { schedules: Schedule[]; pets: Pet[]; now: Date }): string {
  const petById = new Map(input.pets.map((p) => [p.id, p]));
  const stamp = utcStamp(input.now);
  const events: IcsEvent[] = [];
  for (const s of input.schedules) {
    const pet = petById.get(s.petId);
    if (pet) events.push(...scheduleEvents(s, pet));
  }
  for (const pet of input.pets) events.push(...anniversaryEvents(pet));
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//pet-health//zh-TW", "CALSCALE:GREGORIAN", ...events.flatMap((e) => eventLines(e, stamp)), "END:VCALENDAR"];
  return lines.map(foldLine).join(CRLF) + CRLF;
}

export function icsFileName(now: Date): string {
  return `pet-health-${dayKey(now)}.ics`;
}
```

- [ ] **Step 4: 驗證**

Run: `npx vitest run src/domain/ics && npm run typecheck`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/domain/ics
git commit -m "feat: iCalendar export for schedules and anniversaries"
```

---

## 第三批:UI

### Task 12: 角標(badge.ts、useTodos、TodoBadge)

**Files:**
- Create: `src/platform/badge.ts`、`src/hooks/useTodos.ts`、`src/components/todo/TodoBadge.tsx`
- Modify: `src/app/AppShell.tsx`
- Test: `src/platform/badge.test.ts`

**Interfaces:**
- Consumes: `scheduleRepo.listActive`(Task 6)、`recordRepo.listByOccurrenceKeys`(Task 8)、`buildTodos` / `expectedKeys` / `todoWindow` / `TodoItem`(Task 9)、`usePets`、`settingsRepo`、`ALL_PETS`。
- Produces:

```ts
setAppBadge(count: number): Promise<void>                 // src/platform/badge.ts;0 = clear;never throws
useTodos(days: string[], selection: string): { items: TodoItem[]; schedules: Schedule[]; pets: Pet[]; loading: boolean }
<TodoBadge />                                              // renders null
```

- [ ] **Step 1: 寫失敗測試**

`src/platform/badge.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { setAppBadge } from "@/platform/badge";

describe("setAppBadge", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sets the badge for a positive count and clears it at zero", async () => {
    const set = vi.fn(async () => undefined);
    const clear = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { setAppBadge: set, clearAppBadge: clear });
    await setAppBadge(3);
    expect(set).toHaveBeenCalledWith(3);
    await setAppBadge(0);
    expect(clear).toHaveBeenCalled();
  });

  it("is a no-op without the API and swallows rejections", async () => {
    vi.stubGlobal("navigator", {});
    await expect(setAppBadge(1)).resolves.toBeUndefined();
    vi.stubGlobal("navigator", {
      setAppBadge: async () => {
        throw new Error("not installed");
      },
    });
    await expect(setAppBadge(1)).resolves.toBeUndefined();
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run src/platform/badge.test.ts`
Expected: FAIL — 找不到模組。

- [ ] **Step 3: badge.ts**

`src/platform/badge.ts`:

```ts
type BadgeNavigator = Navigator & {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

/** Badging API (iOS 16.4+ home-screen web apps). Unsupported or not installed: silently does nothing. */
export async function setAppBadge(count: number): Promise<void> {
  const nav = navigator as BadgeNavigator;
  try {
    if (count > 0) await nav.setAppBadge?.(count);
    else await nav.clearAppBadge?.();
  } catch {
    // Not installed to the home screen, or the platform refused; the in-app list still works.
  }
}
```

- [ ] **Step 4: useTodos**

`src/hooks/useTodos.ts`:

```ts
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { recordRepo } from "@/data/repos/recordRepo";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import type { Pet, Schedule } from "@/data/types";
import { ALL_PETS } from "@/domain/pet";
import { dayKey } from "@/domain/time";
import { type TodoItem, buildTodos, expectedKeys } from "@/domain/todo/buildTodos";
import { usePets } from "@/hooks/usePets";

export interface Todos {
  items: TodoItem[];
  /** Active schedules in scope, for the tick handler. */
  schedules: Schedule[];
  /** Active pets in scope, for names. */
  pets: Pet[];
  loading: boolean;
}

/**
 * Todo rows for the given local days. selection: a pet id, ALL_PETS, or "" (no pets yet).
 * Everything is a live query, so a tick elsewhere updates every list and the badge.
 */
export function useTodos(days: string[], selection: string): Todos {
  const pets = usePets();
  const petQuery = selection === ALL_PETS ? null : selection;
  const schedules = useLiveQuery(() => (selection ? scheduleRepo.listActive(petQuery) : Promise.resolve([] as Schedule[])), [selection]);
  // Arrays are compared by identity; join them so callers can pass a fresh array each render.
  const daysKey = days.join(",");
  const keysKey = useMemo(() => (schedules ? expectedKeys(schedules, daysKey.split(",")).join("|") : ""), [schedules, daysKey]);
  const records = useLiveQuery(() => recordRepo.listByOccurrenceKeys(keysKey ? keysKey.split("|") : []), [keysKey]);
  const lastBackupAt = useLiveQuery(() => settingsRepo.get<string | null>(SETTING_KEYS.lastBackupAt, null), []);
  const today = dayKey(new Date());
  const scopedPets = useMemo(() => (pets ?? []).filter((p) => petQuery === null || p.id === petQuery), [pets, petQuery]);
  const loading = pets === undefined || schedules === undefined || records === undefined || lastBackupAt === undefined;
  const items = useMemo(() => {
    if (!schedules || !records || lastBackupAt === undefined) return [];
    return buildTodos({ schedules, pets: scopedPets, records, days: daysKey.split(","), today, lastBackupAt });
  }, [schedules, scopedPets, records, daysKey, today, lastBackupAt]);
  return { items, schedules: schedules ?? [], pets: scopedPets, loading };
}
```

- [ ] **Step 5: TodoBadge 與 AppShell**

`src/components/todo/TodoBadge.tsx`:

```tsx
import { useEffect, useMemo } from "react";
import { ALL_PETS } from "@/domain/pet";
import { dayKey } from "@/domain/time";
import { todoWindow } from "@/domain/todo/buildTodos";
import { useTodos } from "@/hooks/useTodos";
import { setAppBadge } from "@/platform/badge";

/** Keeps the home-screen icon badge equal to the unticked schedule todos (today + overdue) across all pets. */
export function TodoBadge() {
  const today = dayKey(new Date());
  const days = useMemo(() => todoWindow(today), [today]);
  const { items, loading } = useTodos(days, ALL_PETS);
  const count = items.filter((i) => i.kind === "schedule" && !i.done).length;
  useEffect(() => {
    if (!loading) void setAppBadge(count);
  }, [loading, count]);
  return null;
}
```

`src/app/AppShell.tsx`:import `TodoBadge`(`import { TodoBadge } from "@/components/todo/TodoBadge";`),在 `<InstallHint />` 之前加 `<TodoBadge />`(必須在 `RecordSheetProvider` 內,因為 `useTodos` 不用 sheet,位置只要在 shell 內即可)。

- [ ] **Step 6: 驗證**

Run: `npx vitest run src/platform && npm run typecheck && npm run build`
Expected: PASS;build 無新警告。

- [ ] **Step 7: Commit**

```bash
git add src/platform/badge.ts src/platform/badge.test.ts src/hooks/useTodos.ts src/components/todo/TodoBadge.tsx src/app/AppShell.tsx
git commit -m "feat: app icon badge from unticked todos"
```

---

### Task 13: TodoList 元件與首頁整合

**Files:**
- Create: `src/components/todo/TodoList.tsx`
- Modify: `src/pages/HomePage.tsx`
- Delete: `src/components/BackupStatusCard.tsx`
- Modify: `tests/e2e/home.spec.ts`

**Interfaces:**
- Consumes: `useTodos`(Task 12)、`todoRepo`(Task 8)、`recordRepo.get`、`useRecordSheet().openEdit`、`ConfirmDialog`、`Checkbox`、`CategoryDot`、`getRecordType`、`todoWindow`。
- Produces: `<TodoList days={string[]} selection={string} showOverdueGroup={boolean} />`。
  - 首頁:`days = todoWindow(today)`、`showOverdueGroup` = true → 「逾期」「今天」兩組;全部空時顯示「今天沒有待辦」。
  - 日曆:`days = [selectedDay]`、`showOverdueGroup` = false → 平面清單;空時不渲染。
  - 可存取性:每個排程列的 checkbox `aria-label` = `${title} ${time}`;備份列 `role="status" aria-label="備份提醒"` 含連結「去備份」;群組標題是 `<h2>`。

- [ ] **Step 1: TodoList**

`src/components/todo/TodoList.tsx`:

```tsx
import { Cake, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { CategoryDot } from "@/components/CategoryDot";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useRecordSheet } from "@/components/record/RecordSheetProvider";
import { Checkbox } from "@/components/ui/checkbox";
import { recordRepo } from "@/data/repos/recordRepo";
import { todoRepo } from "@/data/repos/todoRepo";
import { ALL_PETS } from "@/domain/pet";
import { fromDayKey } from "@/domain/time";
import type { TodoItem } from "@/domain/todo/buildTodos";
import { useTodos } from "@/hooks/useTodos";
import { getRecordType } from "@/record-types";

interface TodoListProps {
  days: string[];
  selection: string;
  /** Home: 逾期 / 今天 groups with headings and an empty state. Calendar: flat list, nothing when empty. */
  showOverdueGroup: boolean;
}

type Toggle = (item: TodoItem, checked: boolean) => Promise<void>;
type Open = (item: TodoItem) => Promise<void>;

function shortDate(key: string): string {
  const d = fromDayKey(key);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function TodoList({ days, selection, showOverdueGroup }: TodoListProps) {
  const { items, schedules, pets, loading } = useTodos(days, selection);
  const sheet = useRecordSheet();
  const [confirmItem, setConfirmItem] = useState<TodoItem | null>(null);
  if (loading) return null;

  const toggle: Toggle = async (item, checked) => {
    const schedule = schedules.find((s) => s.id === item.scheduleId);
    if (!schedule) return;
    if (checked) {
      const def = getRecordType(schedule.recordType);
      if (!def) {
        toast.error("這個提醒的紀錄型別不存在");
        return;
      }
      try {
        const result = await todoRepo.complete(item, schedule, def);
        if (result === "invalid-template") toast.error("範本已失效,請編輯排程");
      } catch (err) {
        console.error(err);
        toast.error("無法建立紀錄");
      }
      return;
    }
    if (!item.recordId) return;
    const record = await recordRepo.get(item.recordId);
    if (record && (record.photoIds.length > 0 || record.note)) {
      setConfirmItem(item);
      return;
    }
    await todoRepo.uncomplete(item);
  };

  const open: Open = async (item) => {
    if (!item.recordId) return;
    const record = await recordRepo.get(item.recordId);
    if (record) sheet.openEdit(record);
  };

  const petName = (id: string | null) => pets.find((p) => p.id === id)?.name;
  const groupByPet = selection === ALL_PETS;

  if (items.length === 0) {
    if (!showOverdueGroup) return null;
    return (
      <section aria-label="待辦" className="rounded-card bg-card p-4 shadow-card">
        <p className="text-sm text-muted-foreground">今天沒有待辦。</p>
        {schedules.length === 0 && (
          <Link to="/more/schedules" className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-primary-strong">
            設定提醒
          </Link>
        )}
      </section>
    );
  }

  const overdue = items.filter((i) => i.overdue);
  const current = items.filter((i) => !i.overdue);

  return (
    <section aria-label="待辦" className="space-y-3">
      {showOverdueGroup && overdue.length > 0 && <Group heading="逾期" items={overdue} groupByPet={groupByPet} petName={petName} showDate onToggle={toggle} onOpen={open} />}
      {current.length > 0 && <Group heading={showOverdueGroup ? "今天" : undefined} items={current} groupByPet={groupByPet} petName={petName} showDate={false} onToggle={toggle} onOpen={open} />}
      <ConfirmDialog
        open={confirmItem !== null}
        onOpenChange={(o) => !o && setConfirmItem(null)}
        title="取消打勾?"
        description="這筆紀錄已有照片或備註,取消後會一併刪除。"
        confirmLabel="確定取消"
        destructive
        onConfirm={async () => {
          if (confirmItem) await todoRepo.uncomplete(confirmItem);
        }}
      />
    </section>
  );
}

interface GroupProps {
  heading?: string;
  items: TodoItem[];
  groupByPet: boolean;
  petName: (id: string | null) => string | undefined;
  showDate: boolean;
  onToggle: Toggle;
  onOpen: Open;
}

function Group({ heading, items, groupByPet, petName, showDate, onToggle, onOpen }: GroupProps) {
  // Items arrive sorted; buckets keep first-seen pet order. The backup row (petId null) has no sub-heading.
  const buckets = new Map<string | null, TodoItem[]>();
  for (const item of items) {
    const key = groupByPet ? item.petId : null;
    const list = buckets.get(key);
    if (list) list.push(item);
    else buckets.set(key, [item]);
  }
  return (
    <div className="overflow-hidden rounded-card bg-card shadow-card">
      {heading && <h2 className="px-4 pt-3 font-heading text-base">{heading}</h2>}
      {[...buckets.entries()].map(([petId, list]) => (
        <div key={petId ?? "none"}>
          {groupByPet && petId && <h3 className="px-4 pt-2 text-xs font-semibold text-muted-foreground">{petName(petId)}</h3>}
          <ul>
            {list.map((item) => (
              <Row key={item.key} item={item} showDate={showDate} onToggle={onToggle} onOpen={onOpen} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Row({ item, showDate, onToggle, onOpen }: { item: TodoItem; showDate: boolean; onToggle: Toggle; onOpen: Open }) {
  if (item.kind === "backup") {
    const tone = item.tone === "danger" ? "bg-destructive/10 text-destructive" : "bg-primary-soft text-primary-foreground";
    return (
      <li role="status" aria-label="備份提醒" className={`flex min-h-12 items-center gap-3 px-4 py-2 ${tone}`}>
        <TriangleAlert size={20} aria-hidden="true" className="shrink-0" />
        <span className="flex-1 text-sm">{item.title}</span>
        <Link to="/more/backup" className="h-11 shrink-0 rounded-pill bg-card px-3 text-sm font-semibold leading-11 text-foreground shadow-card">
          去備份
        </Link>
      </li>
    );
  }
  if (item.kind === "anniversary") {
    return (
      <li className="flex min-h-12 items-center gap-3 border-b border-border px-4 last:border-b-0">
        <Cake size={20} aria-hidden="true" className="shrink-0 text-primary" />
        <span className="flex-1 text-sm font-semibold">{item.title}</span>
      </li>
    );
  }
  const def = item.recordType ? getRecordType(item.recordType) : undefined;
  return (
    <li className="flex min-h-12 items-center gap-3 border-b border-border px-4 last:border-b-0">
      <Checkbox
        aria-label={`${item.title} ${item.time}`}
        checked={item.done}
        disabled={!item.editable || !def}
        onCheckedChange={(checked) => void onToggle(item, checked)}
        className="size-5"
      />
      {def ? <CategoryDot category={def.category} /> : <span className="text-xs text-muted-foreground">未知型別</span>}
      {item.done ? (
        <button type="button" onClick={() => void onOpen(item)} className="min-h-11 flex-1 cursor-pointer text-left text-sm text-muted-foreground line-through">
          {item.title}
        </button>
      ) : (
        <span className="flex-1 text-sm">{item.title}</span>
      )}
      {showDate && <span className="text-xs font-semibold text-destructive">{shortDate(item.dayKey)}</span>}
      <span className="text-sm text-muted-foreground">{item.time}</span>
    </li>
  );
}
```

- [ ] **Step 2: 首頁整合、移除 BackupStatusCard**

`src/pages/HomePage.tsx`:
- 刪除 `import { BackupStatusCard } from "@/components/BackupStatusCard";`,加 `import { TodoList } from "@/components/todo/TodoList";` 與 `import { todoWindow } from "@/domain/todo/buildTodos";`。
- 在 `const petQuery = ...` 之後加:

```tsx
  const todayKey = dayKey(today);
  const todoDays = useMemo(() => todoWindow(todayKey), [todayKey]);
```

- 把 `<BackupStatusCard hasData={pets.length > 0} />` 那行刪掉。
- 在寵物摘要 `section`(`{pet ? (<section aria-label="寵物摘要" ...) : (...)}`)之後、`<div className="grid grid-cols-3 gap-2">` 之前插入:

```tsx
        <TodoList days={todoDays} selection={selection} showOverdueGroup />
```

- 刪除檔案 `src/components/BackupStatusCard.tsx`(`git rm src/components/BackupStatusCard.tsx`)。確認沒有其他引用:`grep -rn BackupStatusCard src` 應為空。

- [ ] **Step 3: 更新 home e2e**

`tests/e2e/home.spec.ts` 最後三行改為:

```ts
  const backup = page.getByRole("status", { name: "備份提醒" });
  await expect(backup).toContainText("還沒有備份過");
  await backup.getByRole("link", { name: "去備份" }).click();
  await expect(page).toHaveURL(/\/more\/backup$/);
```

- [ ] **Step 4: 驗證**

Run: `npm run typecheck && npm run test && npx playwright test tests/e2e/home.spec.ts tests/e2e/shell.spec.ts`
Expected: PASS(shell 的「no horizontal overflow」也要過)。

- [ ] **Step 5: Commit**

```bash
git add src/components/todo/TodoList.tsx src/pages/HomePage.tsx tests/e2e/home.spec.ts
git rm -q src/components/BackupStatusCard.tsx
git commit -m "feat: todo list on the home page with overdue group and backup row"
```

---

### Task 14: 日曆頁的當日待辦

**Files:**
- Modify: `src/pages/CalendarPage.tsx`

**Interfaces:**
- Consumes: `<TodoList>`(Task 13)。

- [ ] **Step 1: 接入**

`src/pages/CalendarPage.tsx`:
- import 加 `import { TodoList } from "@/components/todo/TodoList";`。
- 在 `const dayRecords = byDay.get(selectedDay) ?? [];` 之後加 `const todoDays = useMemo(() => [selectedDay], [selectedDay]);`。
- 月曆模式中,在 `<section>` (`<h2 className="mb-2 px-1 font-heading text-base">{dayHeading(selectedDay, today)}</h2>` 所在的那個)之前插入:

```tsx
            <TodoList days={todoDays} selection={selection} showOverdueGroup={false} />
```

未來日期的列由 `buildTodos` 標為不可編輯(checkbox `disabled`),過去日期可補勾;時間軸模式不顯示待辦。

- [ ] **Step 2: 驗證**

Run: `npm run typecheck && npx playwright test tests/e2e/calendar.spec.ts`
Expected: PASS。

- [ ] **Step 3: Commit**

```bash
git add src/pages/CalendarPage.tsx
git commit -m "feat: show the selected day's todos on the calendar"
```

---

## 第四批:提醒設定頁

### Task 15: 表單邏輯 scheduleForm.ts 與 ruleText

**Files:**
- Create: `src/pages/more/scheduleForm.ts`、`src/domain/schedule/ruleText.ts`
- Test: `src/pages/more/scheduleForm.test.ts`、`src/domain/schedule/ruleText.test.ts`

**Interfaces:**
- Consumes: `Schedule`、`NewSchedule`、`ScheduleRule`、`Weekday`(Task 6)。
- Produces:

```ts
// src/domain/schedule/ruleText.ts
export const WEEKDAY_LABEL = ["日", "一", "二", "三", "四", "五", "六"];
ruleText(rule: ScheduleRule): string   // 每天 08:00、18:00 / 每週一、四 20:00 / 每月 15 日 09:00 / 每 30 天 09:00 / 2026-10-03 10:30

// src/pages/more/scheduleForm.ts
RULE_KINDS, RULE_KIND_LABEL, ALERT_OPTIONS, ALERT_LABEL
scheduleFormSchema, type ScheduleFormValues, EMPTY_SCHEDULE_FORM
toFormValues(s: Schedule): ScheduleFormValues
toNewSchedule(v: ScheduleFormValues, template?: Record<string, unknown>): NewSchedule
toSchedulePatch(v: ScheduleFormValues, template?: Record<string, unknown>): Partial<NewSchedule>
```

表單值形狀:`times` 是 `{ value: string }[]`(useFieldArray 不支援原始值陣列);`weekdays` 是 `string[]`(ToggleChips 用字串);`alert` 是 `"0" | "10" | "30" | "60"`。

- [ ] **Step 1: 寫失敗測試(ruleText)**

`src/domain/schedule/ruleText.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { ruleText } from "@/domain/schedule/ruleText";

describe("ruleText", () => {
  it("describes every rule kind in Chinese", () => {
    expect(ruleText({ kind: "daily", times: ["18:00", "08:00"] })).toBe("每天 08:00、18:00");
    expect(ruleText({ kind: "weekly", weekdays: [4, 1], time: "20:00" })).toBe("每週一、四 20:00");
    expect(ruleText({ kind: "monthly", dayOfMonth: 15, time: "09:00" })).toBe("每月 15 日 09:00");
    expect(ruleText({ kind: "interval", everyDays: 30, time: "09:00" })).toBe("每 30 天 09:00");
    expect(ruleText({ kind: "once", date: "2026-10-03", time: "10:30" })).toBe("2026-10-03 10:30");
  });
});
```

- [ ] **Step 2: 寫失敗測試(scheduleForm)**

`src/pages/more/scheduleForm.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { Schedule } from "@/data/types";
import { EMPTY_SCHEDULE_FORM, type ScheduleFormValues, scheduleFormSchema, toFormValues, toNewSchedule, toSchedulePatch } from "./scheduleForm";

const base: ScheduleFormValues = { ...EMPTY_SCHEDULE_FORM, petId: "p1", recordType: "medication", title: " 心絲蟲藥 ", startDate: "2026-09-23" };
const messages = (v: unknown) => {
  const r = scheduleFormSchema.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};

describe("scheduleFormSchema", () => {
  it("accepts the daily default", () => {
    expect(messages(base)).toEqual([]);
  });
  it("weekly needs a weekday, once needs a date", () => {
    expect(messages({ ...base, kind: "weekly", weekdays: [] })).toEqual(["weekdays: 至少選一天"]);
    expect(messages({ ...base, kind: "once", onceDate: "" })).toEqual(["onceDate: 請選日期"]);
  });
  it("endDate must not precede startDate, except for once", () => {
    expect(messages({ ...base, endDate: "2026-09-22" })).toEqual(["endDate: 結束日要晚於起始日"]);
    expect(messages({ ...base, kind: "once", onceDate: "2026-10-01", endDate: "2026-09-22" })).toEqual([]);
  });
  it("bounds numbers and time format", () => {
    expect(messages({ ...base, kind: "monthly", dayOfMonth: 32 })).toEqual(["dayOfMonth: 請填 1 到 31"]);
    expect(messages({ ...base, kind: "interval", everyDays: undefined })).toEqual(["everyDays: 請填 1 到 365"]);
    expect(messages({ ...base, times: [{ value: "8:00" }] })).toEqual(["times.0.value: 請選時間"]);
    expect(messages({ ...base, times: [] })).toEqual(["times: 至少一個時段"]);
  });
});

describe("toNewSchedule / toSchedulePatch", () => {
  it("daily: trims the title, dedupes and sorts times, omits empty optionals", () => {
    const s = toNewSchedule({ ...base, times: [{ value: "18:00" }, { value: "08:00" }, { value: "08:00" }] });
    expect(s).toEqual({ petId: "p1", recordType: "medication", title: "心絲蟲藥", rule: { kind: "daily", times: ["08:00", "18:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-23" });
    expect(s).not.toHaveProperty("endDate");
    expect(s).not.toHaveProperty("payloadTemplate");
  });
  it("weekly: numeric sorted weekdays; alert and endDate and template carried", () => {
    const s = toNewSchedule({ ...base, kind: "weekly", weekdays: ["4", "1"], time: "20:00", endDate: "2026-12-31", alert: "30" }, { name: "x" });
    expect(s.rule).toEqual({ kind: "weekly", weekdays: [1, 4], time: "20:00" });
    expect(s.alertMinutesBefore).toBe(30);
    expect(s.endDate).toBe("2026-12-31");
    expect(s.payloadTemplate).toEqual({ name: "x" });
  });
  it("once: startDate is the date itself, no endDate", () => {
    const s = toNewSchedule({ ...base, kind: "once", onceDate: "2026-10-03", time: "10:30", endDate: "2026-12-31" });
    expect(s.rule).toEqual({ kind: "once", date: "2026-10-03", time: "10:30" });
    expect(s.startDate).toBe("2026-10-03");
    expect(s).not.toHaveProperty("endDate");
  });
  it("patch lists cleared optionals as undefined so Dexie removes them", () => {
    const p = toSchedulePatch(base);
    expect(p).toHaveProperty("endDate", undefined);
    expect(p).toHaveProperty("payloadTemplate", undefined);
  });
});

describe("toFormValues", () => {
  it("round-trips a weekly schedule and falls back for an unknown alert value", () => {
    const s: Schedule = { id: "s", petId: "p1", recordType: "medication", title: "藥", rule: { kind: "weekly", weekdays: [1, 4], time: "20:00" }, alertMinutesBefore: 15, active: false, startDate: "2026-09-01", endDate: "2026-12-31", createdAt: "", updatedAt: "" };
    const v = toFormValues(s);
    expect(v.kind).toBe("weekly");
    expect(v.weekdays).toEqual(["1", "4"]);
    expect(v.time).toBe("20:00");
    expect(v.alert).toBe("0");
    expect(v.active).toBe(false);
    expect(v.endDate).toBe("2026-12-31");
    expect(toNewSchedule({ ...v, alert: "10" }).rule).toEqual(s.rule);
  });
});
```

- [ ] **Step 3: 跑測試確認失敗**

Run: `npx vitest run src/domain/schedule/ruleText.test.ts src/pages/more/scheduleForm.test.ts`
Expected: FAIL — 找不到模組。

- [ ] **Step 4: ruleText**

`src/domain/schedule/ruleText.ts`:

```ts
import type { ScheduleRule } from "@/data/types";

export const WEEKDAY_LABEL = ["日", "一", "二", "三", "四", "五", "六"];

/** One-line Chinese summary of a rule for lists. */
export function ruleText(rule: ScheduleRule): string {
  switch (rule.kind) {
    case "daily":
      return `每天 ${[...rule.times].sort().join("、")}`;
    case "weekly":
      return `每週${[...rule.weekdays].sort((a, b) => a - b).map((d) => WEEKDAY_LABEL[d]).join("、")} ${rule.time}`;
    case "monthly":
      return `每月 ${rule.dayOfMonth} 日 ${rule.time}`;
    case "interval":
      return `每 ${rule.everyDays} 天 ${rule.time}`;
    case "once":
      return `${rule.date} ${rule.time}`;
  }
}
```

- [ ] **Step 5: scheduleForm.ts**

`src/pages/more/scheduleForm.ts`:

```ts
import { z } from "zod";
import type { NewSchedule, Schedule, ScheduleRule, Weekday } from "@/data/types";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const dayOrEmpty = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "日期格式錯誤");
const time = z.string().regex(TIME, "請選時間");

export const RULE_KINDS = ["daily", "weekly", "monthly", "interval", "once"] as const;
export type RuleKind = (typeof RULE_KINDS)[number];
export const RULE_KIND_LABEL: Record<RuleKind, string> = { daily: "每天", weekly: "每週", monthly: "每月", interval: "每 N 天", once: "單次" };

export const ALERT_OPTIONS = ["0", "10", "30", "60"] as const;
export type AlertOption = (typeof ALERT_OPTIONS)[number];
export const ALERT_LABEL: Record<AlertOption, string> = { "0": "不提前", "10": "10 分鐘前", "30": "30 分鐘前", "60": "1 小時前" };

export const scheduleFormSchema = z
  .object({
    petId: z.string().min(1, "請選寵物"),
    recordType: z.string().min(1, "請選型別"),
    title: z.string().trim().min(1, "請填標題").max(40, "最多 40 字"),
    kind: z.enum(RULE_KINDS),
    times: z.array(z.object({ value: time })).min(1, "至少一個時段").max(6, "最多 6 個時段"),
    weekdays: z.array(z.string()),
    time,
    dayOfMonth: z.int({ error: "請填 1 到 31" }).min(1, "請填 1 到 31").max(31, "請填 1 到 31"),
    everyDays: z.int({ error: "請填 1 到 365" }).min(1, "請填 1 到 365").max(365, "請填 1 到 365"),
    onceDate: dayOrEmpty,
    startDate: z.string().regex(DAY, "請選起始日"),
    endDate: dayOrEmpty,
    alert: z.enum(ALERT_OPTIONS),
    active: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "weekly" && v.weekdays.length === 0) ctx.addIssue({ code: "custom", path: ["weekdays"], message: "至少選一天" });
    if (v.kind === "once" && !v.onceDate) ctx.addIssue({ code: "custom", path: ["onceDate"], message: "請選日期" });
    if (v.kind !== "once" && v.endDate && v.endDate < v.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "結束日要晚於起始日" });
  });
export type ScheduleFormValues = z.infer<typeof scheduleFormSchema>;

/** Every kind's fields carry a valid default so switching kinds never leaves stale errors. */
export const EMPTY_SCHEDULE_FORM: ScheduleFormValues = {
  petId: "",
  recordType: "",
  title: "",
  kind: "daily",
  times: [{ value: "08:00" }],
  weekdays: [],
  time: "09:00",
  dayOfMonth: 1,
  everyDays: 30,
  onceDate: "",
  startDate: "",
  endDate: "",
  alert: "0",
  active: true,
};

function ruleFromForm(v: ScheduleFormValues): ScheduleRule {
  switch (v.kind) {
    case "daily":
      return { kind: "daily", times: [...new Set(v.times.map((t) => t.value))].sort() };
    case "weekly":
      return { kind: "weekly", weekdays: [...new Set(v.weekdays.map(Number))].sort((a, b) => a - b) as Weekday[], time: v.time };
    case "monthly":
      return { kind: "monthly", dayOfMonth: v.dayOfMonth, time: v.time };
    case "interval":
      return { kind: "interval", everyDays: v.everyDays, time: v.time };
    case "once":
      return { kind: "once", date: v.onceDate, time: v.time };
  }
}

function alertOption(minutes: number): AlertOption {
  const s = String(minutes);
  return (ALERT_OPTIONS as readonly string[]).includes(s) ? (s as AlertOption) : "0";
}

export function toFormValues(s: Schedule): ScheduleFormValues {
  const r = s.rule;
  return {
    ...EMPTY_SCHEDULE_FORM,
    petId: s.petId,
    recordType: s.recordType,
    title: s.title,
    kind: r.kind,
    times: r.kind === "daily" ? r.times.map((value) => ({ value })) : EMPTY_SCHEDULE_FORM.times,
    weekdays: r.kind === "weekly" ? r.weekdays.map(String) : [],
    time: r.kind === "daily" ? EMPTY_SCHEDULE_FORM.time : r.time,
    dayOfMonth: r.kind === "monthly" ? r.dayOfMonth : EMPTY_SCHEDULE_FORM.dayOfMonth,
    everyDays: r.kind === "interval" ? r.everyDays : EMPTY_SCHEDULE_FORM.everyDays,
    onceDate: r.kind === "once" ? r.date : "",
    startDate: s.startDate,
    endDate: s.endDate ?? "",
    alert: alertOption(s.alertMinutesBefore),
    active: s.active,
  };
}

/** A once schedule runs on its own date only: startDate = that date, no endDate. */
export function toNewSchedule(v: ScheduleFormValues, template?: Record<string, unknown>): NewSchedule {
  const once = v.kind === "once";
  const s: NewSchedule = {
    petId: v.petId,
    recordType: v.recordType,
    title: v.title.trim(),
    rule: ruleFromForm(v),
    alertMinutesBefore: Number(v.alert),
    active: v.active,
    startDate: once ? v.onceDate : v.startDate,
  };
  if (!once && v.endDate) s.endDate = v.endDate;
  if (template) s.payloadTemplate = template;
  return s;
}

/** Edit patch: cleared optionals are present as undefined so Dexie's update removes them. */
export function toSchedulePatch(v: ScheduleFormValues, template?: Record<string, unknown>): Partial<NewSchedule> {
  const s = toNewSchedule(v, template);
  return { ...s, endDate: s.endDate, payloadTemplate: template };
}
```

- [ ] **Step 6: 驗證**

Run: `npx vitest run src/domain/schedule src/pages/more && npm run typecheck`
Expected: PASS。

- [ ] **Step 7: Commit**

```bash
git add src/domain/schedule/ruleText.ts src/domain/schedule/ruleText.test.ts src/pages/more/scheduleForm.ts src/pages/more/scheduleForm.test.ts
git commit -m "feat: schedule form schema, conversions and rule summaries"
```

---

### Task 16: ScheduleFormPage、路由與「更多」入口

**Files:**
- Create: `src/pages/more/ScheduleFormPage.tsx`
- Modify: `src/app/router.tsx`、`src/pages/MorePage.tsx`、`src/record-types/index.ts`(多匯出 `RecordForm` 型別)

**Interfaces:**
- Consumes: Task 15 全部;`scheduleRepo`(Task 6);`buildRecordFormSchema`、`initialFormValues`(`src/components/record/recordForm.ts`);`RecordForm` 型別(`@/record-types/types`);`useCurrentPet`;`ChoiceChips`、`ToggleChips`、`Field`、`Input`、`Button`、`Switch`、`ConfirmDialog`、`toIntOrUndefined`。
- Produces: 路由 `/more/schedules/new`、`/more/schedules/:scheduleId`;儲存後導向 `/more/schedules`(列表頁在 Task 17)。
- 可存取性(e2e 依賴):型別 chips 是 `role="radio"`(名稱 = 型別中文);標題輸入 `<label>標題`;起始日 `<label>起始日`;每週的星期為 `role="group" aria-label="星期"`;錯誤訊息 `role="alert"`。

- [ ] **Step 1: barrel 多匯出 RecordForm 型別**

`src/record-types/index.ts` 的型別匯出行改為:

```ts
export type { Category, RecordForm, RecordFormProps, RecordFormValues, RecordTypeDef } from "./types";
```

(UI 只從 `@/record-types` barrel 匯入,這是 M1 的規定。)

- [ ] **Step 2: ScheduleFormPage**

`src/pages/more/ScheduleFormPage.tsx`:

```tsx
import { zodResolver } from "@hookform/resolvers/zod";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus, Trash2 } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { toIntOrUndefined } from "@/components/form/formUtils";
import { ToggleChips } from "@/components/form/ToggleChips";
import { buildRecordFormSchema, initialFormValues } from "@/components/record/recordForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import type { Species } from "@/data/types";
import { WEEKDAY_LABEL } from "@/domain/schedule/ruleText";
import { dayKey } from "@/domain/time";
import { useCurrentPet } from "@/hooks/usePets";
import { type RecordForm, type RecordFormValues, type RecordTypeDef, getRecordType, listRecordTypes } from "@/record-types";
import {
  ALERT_LABEL,
  ALERT_OPTIONS,
  EMPTY_SCHEDULE_FORM,
  RULE_KINDS,
  RULE_KIND_LABEL,
  type ScheduleFormValues,
  scheduleFormSchema,
  toFormValues,
  toNewSchedule,
  toSchedulePatch,
} from "./scheduleForm";

const input = "h-12 text-base";

interface TemplateSectionProps {
  def: RecordTypeDef;
  species: Species;
  initialPayload: Record<string, unknown> | undefined;
  formRef: RefObject<RecordForm | null>;
  open: boolean;
  onToggle: (open: boolean) => void;
}

/** The type's own payload form, on a separate react-hook-form instance; remounted (keyed) when the type changes. */
function TemplateSection({ def, species, initialPayload, formRef, open, onToggle }: TemplateSectionProps) {
  const form = useForm<RecordFormValues>({
    resolver: zodResolver(buildRecordFormSchema(def)),
    defaultValues: { ...initialFormValues(def), payload: { ...def.defaultPayload, ...def.formDefaults, ...initialPayload } },
  });
  useEffect(() => {
    formRef.current = form;
    return () => {
      formRef.current = null;
    };
  }, [form, formRef]);
  const Form = def.Form;
  if (!Form) return null;
  return (
    <details open={open} onToggle={(e) => onToggle(e.currentTarget.open)} className="rounded-card bg-card p-4 shadow-card">
      <summary className="cursor-pointer list-none font-heading text-base">打勾時的預設內容</summary>
      <p className="mt-1 text-xs text-muted-foreground">不填則用型別預設;打勾後仍可點紀錄修改。</p>
      <div className="mt-4 space-y-4">
        <Form form={form} species={species} />
      </div>
    </details>
  );
}

function ScheduleFormBody({ scheduleId }: { scheduleId: string | undefined }) {
  const navigate = useNavigate();
  const isEdit = Boolean(scheduleId);
  const { pets, pet: currentPet, loading: petsLoading } = useCurrentPet();
  const schedule = useLiveQuery(() => (scheduleId ? scheduleRepo.get(scheduleId) : Promise.resolve(undefined)), [scheduleId]);

  const form = useForm<ScheduleFormValues>({ resolver: zodResolver(scheduleFormSchema), defaultValues: EMPTY_SCHEDULE_FORM });
  const times = useFieldArray({ control: form.control, name: "times" });
  const templateRef = useRef<RecordForm | null>(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [templateError, setTemplateError] = useState<string>();
  const [showAllTypes, setShowAllTypes] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const loadedRef = useRef(false);

  useEffect(() => {
    if (loadedRef.current) return;
    if (isEdit) {
      if (!schedule) return;
      loadedRef.current = true;
      form.reset(toFormValues(schedule));
      setTemplateOpen(schedule.payloadTemplate !== undefined);
      return;
    }
    if (petsLoading) return;
    loadedRef.current = true;
    form.reset({ ...EMPTY_SCHEDULE_FORM, petId: currentPet?.id ?? pets[0]?.id ?? "", startDate: dayKey(new Date()) });
  }, [isEdit, schedule, petsLoading, currentPet, pets, form]);

  const values = form.watch();
  const pet = pets.find((p) => p.id === values.petId);
  const species: Species = pet?.species ?? "dog";
  const def = getRecordType(values.recordType);
  const typeOptions = (showAllTypes ? listRecordTypes() : listRecordTypes(species)).map((d) => ({ value: d.code, label: d.label }));
  if (def && !typeOptions.some((o) => o.value === def.code)) typeOptions.push({ value: def.code, label: def.label });

  function pickType(code: string | undefined) {
    if (!code) return;
    const prev = getRecordType(form.getValues("recordType"));
    const title = form.getValues("title");
    form.setValue("recordType", code, { shouldValidate: true });
    // Keep a title the user typed; replace one that was only the previous type's label.
    if (!title || title === prev?.label) form.setValue("title", getRecordType(code)?.label ?? "");
  }

  async function onSubmit(v: ScheduleFormValues) {
    setTemplateError(undefined);
    let template: Record<string, unknown> | undefined;
    const tf = templateRef.current;
    const hadTemplate = schedule?.recordType === v.recordType && schedule.payloadTemplate !== undefined;
    if (tf && def?.Form && (tf.formState.isDirty || hadTemplate)) {
      if (!(await tf.trigger("payload"))) {
        setTemplateOpen(true);
        setTemplateError("預設內容有錯,請修正");
        return;
      }
      template = tf.getValues().payload;
    }
    if (isEdit && scheduleId) await scheduleRepo.update(scheduleId, toSchedulePatch(v, template));
    else await scheduleRepo.add(toNewSchedule(v, template));
    toast.success(isEdit ? "已更新" : "已新增提醒");
    navigate("/more/schedules");
  }

  async function remove() {
    if (!scheduleId) return;
    await scheduleRepo.softDelete(scheduleId);
    toast.success("已刪除提醒");
    navigate("/more/schedules");
  }

  if (petsLoading || (isEdit && schedule === undefined)) return <TopBar title="提醒" back />;
  if (pets.length === 0) {
    return (
      <>
        <TopBar title="新增提醒" back />
        <main className="px-4">
          <p className="text-sm text-muted-foreground">先新增一隻寵物,才能設定提醒。</p>
        </main>
      </>
    );
  }

  const err = form.formState.errors;
  return (
    <>
      <TopBar title={isEdit ? "編輯提醒" : "新增提醒"} back />
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 px-4 pb-8">
        {pets.length > 1 && (
          <Field label="寵物" error={err.petId?.message}>
            <Controller
              control={form.control}
              name="petId"
              render={({ field }) => (
                <ChoiceChips ariaLabel="寵物" options={pets.map((p) => ({ value: p.id, label: p.name }))} value={field.value} onChange={(v) => v && field.onChange(v)} />
              )}
            />
          </Field>
        )}

        <Field label="紀錄型別" error={err.recordType?.message}>
          <ChoiceChips ariaLabel="紀錄型別" options={typeOptions} value={values.recordType || undefined} onChange={pickType} />
          {!showAllTypes && (
            <button type="button" onClick={() => setShowAllTypes(true)} className="mt-2 min-h-11 cursor-pointer text-sm font-semibold text-primary-strong">
              顯示全部型別
            </button>
          )}
        </Field>

        <Field label="標題" htmlFor="sch-title" error={err.title?.message}>
          <Input id="sch-title" className={input} placeholder="心絲蟲藥、剪指甲…" {...form.register("title")} />
        </Field>

        <Field label="重複" error={err.kind?.message}>
          <Controller
            control={form.control}
            name="kind"
            render={({ field }) => (
              <ChoiceChips ariaLabel="重複" options={RULE_KINDS.map((k) => ({ value: k, label: RULE_KIND_LABEL[k] }))} value={field.value} onChange={(v) => v && field.onChange(v)} />
            )}
          />
        </Field>

        {values.kind === "daily" && (
          <div className="space-y-3">
            {times.fields.map((f, i) => (
              <div key={f.id} className="flex items-end gap-2">
                <div className="flex-1">
                  <Field label={`時段 ${i + 1}`} htmlFor={`sch-time-${i}`} error={err.times?.[i]?.value?.message}>
                    <Input id={`sch-time-${i}`} type="time" className={input} {...form.register(`times.${i}.value`)} />
                  </Field>
                </div>
                {times.fields.length > 1 && (
                  <Button type="button" variant="ghost" className="size-12" aria-label="刪除時段" onClick={() => times.remove(i)}>
                    <Trash2 size={18} />
                  </Button>
                )}
              </div>
            ))}
            {err.times?.message && (
              <p role="alert" className="text-sm text-destructive">
                {err.times.message}
              </p>
            )}
            {times.fields.length < 6 && (
              <Button type="button" variant="outline" className="h-11 rounded-pill" onClick={() => times.append({ value: "18:00" })}>
                <Plus size={16} /> 新增時段
              </Button>
            )}
          </div>
        )}

        {values.kind === "weekly" && (
          <Field label="星期" error={err.weekdays?.message}>
            <Controller
              control={form.control}
              name="weekdays"
              render={({ field }) => (
                <ToggleChips ariaLabel="星期" options={WEEKDAY_LABEL.map((l, i) => ({ value: String(i), label: `週${l}` }))} value={field.value} onChange={field.onChange} />
              )}
            />
          </Field>
        )}

        {values.kind === "monthly" && (
          <Field label="每月幾日" htmlFor="sch-dom" error={err.dayOfMonth?.message} hint="當月沒有這一天時,順延到月底">
            <Input id="sch-dom" type="number" inputMode="numeric" min="1" max="31" className={input} {...form.register("dayOfMonth", { setValueAs: toIntOrUndefined })} />
          </Field>
        )}

        {values.kind === "interval" && (
          <Field label="每幾天" htmlFor="sch-every" error={err.everyDays?.message} hint="從起始日起算">
            <Input id="sch-every" type="number" inputMode="numeric" min="1" max="365" className={input} {...form.register("everyDays", { setValueAs: toIntOrUndefined })} />
          </Field>
        )}

        {values.kind === "once" && (
          <Field label="日期" htmlFor="sch-once" error={err.onceDate?.message}>
            <Input id="sch-once" type="date" className={input} {...form.register("onceDate")} />
          </Field>
        )}

        {values.kind !== "daily" && (
          <Field label="時間" htmlFor="sch-time" error={err.time?.message}>
            <Input id="sch-time" type="time" className={input} {...form.register("time")} />
          </Field>
        )}

        {values.kind !== "once" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="起始日" htmlFor="sch-start" error={err.startDate?.message}>
              <Input id="sch-start" type="date" className={input} {...form.register("startDate")} />
            </Field>
            <Field label="結束日(可空)" htmlFor="sch-end" error={err.endDate?.message}>
              <Input id="sch-end" type="date" className={input} {...form.register("endDate")} />
            </Field>
          </div>
        )}

        <Field label="行事曆提前提醒" error={err.alert?.message}>
          <Controller
            control={form.control}
            name="alert"
            render={({ field }) => (
              <ChoiceChips ariaLabel="行事曆提前提醒" options={ALERT_OPTIONS.map((a) => ({ value: a, label: ALERT_LABEL[a] }))} value={field.value} onChange={(v) => v && field.onChange(v)} />
            )}
          />
        </Field>

        {isEdit && (
          <div className="flex min-h-12 items-center justify-between rounded-card bg-card px-4 shadow-card">
            <span className="font-semibold">啟用</span>
            <Controller control={form.control} name="active" render={({ field }) => <Switch aria-label="啟用" checked={field.value} onCheckedChange={field.onChange} />} />
          </div>
        )}

        {def && (
          <TemplateSection
            key={def.code}
            def={def}
            species={species}
            initialPayload={schedule?.recordType === def.code ? schedule.payloadTemplate : undefined}
            formRef={templateRef}
            open={templateOpen}
            onToggle={setTemplateOpen}
          />
        )}
        {templateError && (
          <p role="alert" className="text-sm text-destructive">
            {templateError}
          </p>
        )}

        <Button type="submit" className="h-12 w-full rounded-pill text-base font-semibold" disabled={form.formState.isSubmitting}>
          儲存
        </Button>
        {isEdit && (
          <Button type="button" variant="ghost" className="h-11 w-full rounded-pill text-destructive" onClick={() => setDeleteOpen(true)}>
            刪除提醒
          </Button>
        )}
      </form>
      <ConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} title="刪除這個提醒?" description="已經打勾產生的紀錄會保留。" confirmLabel="確定刪除" destructive onConfirm={remove} />
    </>
  );
}

export default function ScheduleFormPage() {
  const { scheduleId } = useParams();
  return <ScheduleFormBody key={scheduleId ?? "new"} scheduleId={scheduleId} />;
}
```

- [ ] **Step 3: 路由與「更多」入口**

`src/app/router.tsx`:lazy 區加

```tsx
const ScheduleFormPage = lazy(() => import("@/pages/more/ScheduleFormPage"));
```

`more` 的 children 加(在 `backup` 之前):

```tsx
          { path: "schedules/new", element: <ScheduleFormPage /> },
          { path: "schedules/:scheduleId", element: <ScheduleFormPage /> },
```

`src/pages/MorePage.tsx`:import 加 `BellRing`;`ROWS` 改為

```tsx
const ROWS: Row[] = [
  { to: "/more/pets", label: "寵物", icon: PawPrint, hint: "新增、編輯、封存" },
  { to: "/more/schedules", label: "提醒設定", icon: BellRing, hint: "排程、待辦、匯出行事曆" },
  { to: "/more/quick-record", label: "快速記錄設定", icon: SlidersHorizontal, hint: "快速記錄列顯示哪些型別" },
  { to: "/more/backup", label: "備份與還原", icon: Database, hint: "匯出 zip 到「檔案」,或從備份還原" },
];
```

- [ ] **Step 4: 驗證**

Run: `npm run typecheck && npm run build`
Expected: PASS;`dist/assets` 出現 `ScheduleFormPage-*.js`。

手動抽查(可選):`npm run dev`,開 `/more/schedules/new`,切換五種規則不出現殘留錯誤;選「用藥」展開「打勾時的預設內容」看到藥名欄位。

- [ ] **Step 5: Commit**

```bash
git add src/pages/more/ScheduleFormPage.tsx src/app/router.tsx src/pages/MorePage.tsx src/record-types/index.ts
git commit -m "feat: schedule form page with rule kinds and payload template"
```

---

### Task 17: SchedulesPage(列表與 ICS 匯出)

**Files:**
- Create: `src/pages/more/SchedulesPage.tsx`
- Modify: `src/app/router.tsx`

**Interfaces:**
- Consumes: `scheduleRepo.listAll`(Task 6)、`ruleText`(Task 15)、`buildIcs` / `icsFileName`(Task 11)、`shareOrDownload`、`useCurrentPet`、`CategoryDot`、`EmptyState`、`ChoiceChips`、`Button`。
- Produces: 路由 `/more/schedules`;按鈕「匯出行事曆」(e2e 依賴此名稱)。

- [ ] **Step 1: SchedulesPage**

`src/pages/more/SchedulesPage.tsx`:

```tsx
import { useLiveQuery } from "dexie-react-hooks";
import { BellRing, CalendarPlus, ChevronRight, LoaderCircle, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { CategoryDot } from "@/components/CategoryDot";
import { EmptyState } from "@/components/EmptyState";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Button } from "@/components/ui/button";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import type { Schedule } from "@/data/types";
import { buildIcs, icsFileName } from "@/domain/ics/buildIcs";
import { ruleText } from "@/domain/schedule/ruleText";
import { useCurrentPet } from "@/hooks/usePets";
import { shareOrDownload } from "@/platform/share";
import { getRecordType } from "@/record-types";

type Scope = "current" | "all";

function ScheduleRow({ schedule }: { schedule: Schedule }) {
  const def = getRecordType(schedule.recordType);
  return (
    <li className="border-b border-border last:border-b-0">
      <Link
        to={`/more/schedules/${schedule.id}`}
        className={`flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2 transition-colors active:bg-muted ${schedule.active ? "" : "opacity-60"}`}
      >
        {def ? <CategoryDot category={def.category} size={10} /> : <span className="text-xs text-muted-foreground">?</span>}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">
            {schedule.title}
            {!schedule.active && <span className="ml-2 text-xs font-normal text-muted-foreground">已停用</span>}
          </span>
          <span className="block text-sm text-muted-foreground">
            {def?.label ?? "未知型別"} · {ruleText(schedule.rule)}
          </span>
        </span>
        <ChevronRight size={20} aria-hidden="true" className="text-muted-foreground" />
      </Link>
    </li>
  );
}

export default function SchedulesPage() {
  const { pets, pet, loading } = useCurrentPet();
  const schedules = useLiveQuery(() => scheduleRepo.listAll(null), []);
  const [scope, setScope] = useState<Scope>("current");
  const [exporting, setExporting] = useState(false);

  if (loading || schedules === undefined) return <TopBar title="提醒設定" back />;

  // In all-pets mode there is no "current" pet; the whole household is the only scope.
  const effectiveScope: Scope = pet ? scope : "all";
  const scopePets = effectiveScope === "all" ? pets : pets.filter((p) => p.id === pet?.id);
  const exportable = schedules.filter((s) => s.active && scopePets.some((p) => p.id === s.petId));

  async function exportIcs() {
    setExporting(true);
    try {
      const now = new Date();
      const file = new File([buildIcs({ schedules: exportable, pets: scopePets, now })], icsFileName(now), { type: "text/calendar" });
      const outcome = await shareOrDownload(file);
      if (outcome === "shared") toast.success("已交給分享面板,請選「行事曆」");
      else if (outcome === "downloaded") toast.success("已下載行事曆檔");
    } catch (err) {
      console.error(err);
      toast.error("匯出失敗");
    } finally {
      setExporting(false);
    }
  }

  const addLink = (
    <Link to="/more/schedules/new" aria-label="新增提醒" className="flex size-11 cursor-pointer items-center justify-center rounded-pill text-primary-strong transition-colors active:bg-muted">
      <Plus size={24} />
    </Link>
  );

  return (
    <>
      <TopBar title="提醒設定" back right={addLink} />
      <main className="space-y-5 px-4">
        {pets.length > 0 && (
          <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
            <h2 className="font-heading text-base">匯出行事曆(.ics)</h2>
            {pets.length > 1 && pet && (
              <ChoiceChips
                ariaLabel="匯出範圍"
                options={[
                  { value: "current", label: `目前寵物(${pet.name})` },
                  { value: "all", label: "全部寵物" },
                ]}
                value={effectiveScope}
                onChange={(v) => v && setScope(v)}
              />
            )}
            <p className="text-sm text-muted-foreground">iPhone 上會開啟分享面板,選「行事曆」加入;建議先為寵物建立一個專用行事曆,之後要清掉重匯,刪掉那個行事曆即可。</p>
            <p className="text-sm text-muted-foreground">修改排程後需重新匯出;舊事件請在行事曆中自行刪除。</p>
            <Button className="h-12 w-full rounded-pill text-base font-semibold" disabled={exporting || exportable.length === 0} onClick={exportIcs}>
              {exporting ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <CalendarPlus size={18} aria-hidden="true" />}
              匯出行事曆
            </Button>
          </section>
        )}

        {schedules.length === 0 ? (
          <EmptyState
            icon={BellRing}
            title="還沒有提醒"
            description="設定餵藥、心絲蟲、剪指甲等重複提醒,每天在首頁打勾。"
            action={
              <Link to="/more/schedules/new" className="inline-flex h-11 items-center rounded-pill bg-primary px-6 font-semibold text-primary-foreground">
                新增提醒
              </Link>
            }
          />
        ) : (
          pets.map((p) => {
            const list = schedules.filter((s) => s.petId === p.id);
            if (list.length === 0) return null;
            return (
              <section key={p.id}>
                <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{p.name}</h2>
                <ul className="overflow-hidden rounded-card bg-card shadow-card">
                  {list.map((s) => (
                    <ScheduleRow key={s.id} schedule={s} />
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </main>
    </>
  );
}
```

- [ ] **Step 2: 路由**

`src/app/router.tsx`:lazy 區加 `const SchedulesPage = lazy(() => import("@/pages/more/SchedulesPage"));`;`more` 的 children 在 `schedules/new` 之前加 `{ path: "schedules", element: <SchedulesPage /> },`。

- [ ] **Step 3: 驗證**

Run: `npm run typecheck && npm run build`
Expected: PASS;`dist/assets` 出現 `SchedulesPage-*.js`。

- [ ] **Step 4: Commit**

```bash
git add src/pages/more/SchedulesPage.tsx src/app/router.tsx
git commit -m "feat: schedules list with calendar export"
```

---

## 第五批:端對端與收尾

### Task 18: Playwright 流程測試

**Files:**
- Create: `tests/e2e/schedule.spec.ts`

**Interfaces:**
- Consumes:Task 13 的 checkbox 名稱 `${title} ${time}`、群組標題「逾期」;Task 16 的表單標籤;Task 17 的按鈕「匯出行事曆」。

- [ ] **Step 1: 寫測試**

`tests/e2e/schedule.spec.ts`:

```ts
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

async function createPet(page: Page, name: string, species: "狗" | "貓" = "狗") {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill(name);
  await page.getByRole("radio", { name: species }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);
}

function localDay(offsetDays: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d;
}

function dayInput(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Daily 08:00 medication schedule (the form's defaults) with the given title. */
async function createSchedule(page: Page, title: string, startDate?: Date) {
  await page.goto("/more/schedules/new");
  await page.getByRole("radio", { name: "用藥" }).click();
  await page.getByLabel("標題").fill(title);
  if (startDate) await page.getByLabel("起始日").fill(dayInput(startDate));
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);
}

test("ticking a todo creates a record, unticking removes it", async ({ page }) => {
  await createPet(page, "小黑");
  await createSchedule(page, "心絲蟲藥");
  await expect(page.getByText("用藥 · 每天 08:00")).toBeVisible();

  await page.goto("/");
  const box = page.getByRole("checkbox", { name: "心絲蟲藥 08:00" });
  await expect(box).toBeVisible();
  await expect(page.getByRole("heading", { name: "今天" })).toBeVisible();
  await box.click();
  await expect(box).toBeChecked();

  // Month view lists the whole day, including a scheduled time still in the future.
  await page.goto("/calendar");
  await expect(page.getByRole("button", { name: /用藥.*藥物/ })).toBeVisible();

  await page.goto("/");
  await box.click();
  await expect(box).not.toBeChecked();
  await page.goto("/calendar");
  await expect(page.getByRole("button", { name: /用藥.*藥物/ })).toHaveCount(0);
});

test("missed days show as overdue and can be ticked from the calendar", async ({ page }) => {
  await createPet(page, "小黑");
  await createSchedule(page, "心絲蟲藥", localDay(-3));

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "逾期" })).toBeVisible();
  const boxes = page.getByRole("checkbox", { name: "心絲蟲藥 08:00" });
  await expect(boxes).toHaveCount(4);
  await boxes.first().click();
  await expect(boxes.first()).toBeChecked();

  await page.goto("/calendar");
  const yesterday = localDay(-1);
  await page.getByRole("button", { name: `${yesterday.getMonth() + 1}月${yesterday.getDate()}日`, exact: true }).click();
  const box = page.getByRole("checkbox", { name: "心絲蟲藥 08:00" });
  await box.click();
  await expect(box).toBeChecked();
  await expect(page.getByRole("button", { name: /用藥.*藥物/ })).toBeVisible();
});

test("weekly needs a weekday; the schedule can be edited and deleted", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/more/schedules/new");
  await page.getByRole("radio", { name: "體重" }).click();
  await page.getByRole("radio", { name: "每週" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("alert")).toContainText("至少選一天");
  await page.getByRole("group", { name: "星期" }).getByRole("button", { name: "週一" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);
  await expect(page.getByText("體重 · 每週一 09:00")).toBeVisible();

  await page.getByRole("link", { name: /體重/ }).click();
  await page.getByLabel("標題").fill("量體重");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByText("量體重")).toBeVisible();

  await page.getByRole("link", { name: /量體重/ }).click();
  await page.getByRole("button", { name: "刪除提醒" }).click();
  await page.getByRole("button", { name: "確定刪除" }).click();
  await expect(page.getByText("還沒有提醒")).toBeVisible();
});

test("exports an .ics file with the schedule", async ({ page }) => {
  await createPet(page, "小黑");
  await createSchedule(page, "心絲蟲藥");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "匯出行事曆" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^pet-health-\d{4}-\d{2}-\d{2}\.ics$/);
  const text = readFileSync((await download.path())!, "utf8");
  expect(text).toContain("BEGIN:VCALENDAR");
  expect(text).toContain("RRULE:FREQ=DAILY");
  expect(text).toContain("SUMMARY:小黑:心絲蟲藥");
  expect(text).toContain("@pet-health");
});

test("all-pets mode groups todos by pet", async ({ page }) => {
  await createPet(page, "小黑");
  await createPet(page, "咪咪", "貓");
  await page.goto("/more/schedules/new");
  await page.getByRole("radio", { name: "咪咪" }).click();
  await page.getByRole("radio", { name: "清貓砂" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);

  await page.goto("/");
  await page.getByRole("button", { name: "全部" }).click();
  const todos = page.getByRole("region", { name: "待辦" });
  await expect(todos.getByRole("heading", { level: 3, name: "咪咪" })).toBeVisible();
  await expect(todos.getByRole("checkbox", { name: "清貓砂 08:00" })).toBeVisible();
});
```

- [ ] **Step 2: 跑 e2e**

Run: `npm run test:e2e`
Expected: 全部 PASS(含既有 19 個)。若「exports an .ics file」在桌面 Chromium 走不到 download 分支,先確認 `tests/e2e/backup.spec.ts` 同一機制仍過;若「all-pets」找不到 `role="region"`,確認 `TodoList` 最外層 `<section aria-label="待辦">` 有 aria-label(有 aria-label 的 section 才是 region)。

- [ ] **Step 3: Commit**

```bash
git add tests/e2e/schedule.spec.ts
git commit -m "test: e2e for todos, schedule form and calendar export"
```

---

### Task 19: 文件、整體驗證、部署與 iPhone 實測清單

**Files:**
- Modify: `CLAUDE.md`
- Modify: `docs/superpowers/plans/2026-09-23-m2-schedules-todos.md`(勾選進度)

- [ ] **Step 1: CLAUDE.md 加規則**

`CLAUDE.md` 的「規則」清單末尾加兩條:

```
- 待辦不落地:排程用 `src/domain/schedule/occurrences.ts` 展開,`src/domain/todo/buildTodos.ts` 組成清單;打勾狀態只看 `records.occurrenceKey`,UI 一律經 `src/hooks/useTodos`。
- IndexedDB 不能用 boolean 當索引(`schedules.active` 在 JS 端過濾);ICS 產生器在 `src/domain/ics/`,不加相依。
```

- [ ] **Step 2: 整體驗證**

Run: `npm run typecheck && npm run test && npm run build && npm run test:e2e`
Expected: 四個都 PASS;把單元測試數、e2e 數與主 chunk 大小記進本計畫的「執行紀錄」節(見 Step 4)。

- [ ] **Step 3: 全分支審查**

依 subagent-driven-development 做一次 whole-branch review(範圍 `6fde65e..HEAD`,審查包排除 `package-lock.json` 與 `docs/specs`),修完 Important 以上的發現再進下一步。

- [ ] **Step 4: 執行紀錄與 commit**

在本計畫檔末尾加一節「執行紀錄」,寫入:各 task 的 commit hash、最終驗證輸出摘要(unit N/N、e2e N/N、主 chunk kB)、審查後修正的 commit。

```bash
git add CLAUDE.md docs/superpowers/plans/2026-09-23-m2-schedules-todos.md
git commit -m "docs: M2 rules and execution log"
```

- [ ] **Step 5: 部署(使用者執行)**

`npm run deploy`,記下 Cloudflare 回傳的 version id。

- [ ] **Step 6: iPhone 實測(使用者執行,結果回報後決定是否補文案)**

1. **同 UID 覆蓋實測**:新增一個 daily 排程 → 匯出 `.ics` → 匯入 iOS 行事曆(選一個新建的「寵物」行事曆)→ 改標題 → 再匯出、再匯入 → 看行事曆是一筆(覆蓋)還是兩筆(重複)。若重複,回報後把 `SchedulesPage` 的第二段文案改為「重匯前請先刪掉專用行事曆再匯入」。
2. **月底規則**:新增 monthly 31 日排程,匯入後翻到 2 月看是否落在 28 日;若 iOS 忽略 `BYSETPOS`,回報後改用 spec 4.3 的 RDATE 方案。
3. **S3 驗收**:設定「每日 08:00 與 18:00 餵藥」與「每 30 天心絲蟲」,匯出後分別匯入 iOS 行事曆與 Google 日曆(iPhone 已登入 Google 帳號時在行事曆 App 選該帳號下的行事曆),等到時間看是否跳通知;App 內打勾後時間軸出現紀錄,取消後消失。
4. **角標**:主畫面 icon 是否顯示未完成數;打勾後歸零是否清除。
5. **逾期**:隔天再開 App,前一天沒打勾的項目出現在「逾期」;在日曆點前一天可補勾。

---

## 執行紀錄(2026-09-23 至 2026-09-24,Subagent-Driven Development)

計畫基準 `5cacb6c`,最終 HEAD 為執行紀錄 commit 的前一個 `641900c`。每個 task 一位新的實作 subagent、一位審查 subagent;有發現時修正回合 + 範圍限定複審;最後由 opus 做全分支審查與一次修正波。

| Task | Commits | 結果 |
|---|---|---|
| 1 listRecent 篩選 | a1cff27 | 審查通過 |
| 2 sweepOrphans | 0997c98, 7768635 | 修 1 回:照片引用規則抽成 `src/domain/photoRefs.ts` |
| 3 備份強化 | db8ad42 | 審查通過 |
| 4 lazy 路由 | 11987ed | 審查通過;主 chunk 878 → 450 kB |
| 5 觸控區與安全摘要 | 309288b, 715addc | 順手修 M2 前就會失敗的 quick.spec(導頁前等 toBeChecked) |
| 6 schedules 表 | bb156ef | 審查通過(commit 尾註寫成 Haiku,未改寫) |
| 7 occurrencesOn | 4c7e93a | 審查通過 |
| 8 todoRepo | 4ed6b86 | 審查通過 |
| 9 buildTodos | fef17a5 | 審查通過 |
| 10 備份 v4 | 25a6a5c, 6c1de5c | 順手修 Task 6 排序測試的同毫秒偶發 |
| 11 ICS | 02c88fa | 審查通過 |
| 12 角標與 useTodos | 9f0b94f, 72ab1a0 | 修 1 回:pets 守衛;新增 `useToday` 與 `msUntilNextMidnight` |
| 13 TodoList 與首頁 | fb1dc9c, 7b295df | 修 1 回:日曆模式要渲染全部項目 |
| 14 日曆待辦 | a2ed4a2 | 審查通過 |
| 15 scheduleForm 與 ruleText | 0f399c6 | 審查通過 |
| 16 ScheduleFormPage | 47de454 | 審查通過 |
| 17 SchedulesPage | 8c83c52 | 通過;「封存寵物的排程不顯示」裁定維持 |
| 18 e2e | 2624aa6, e71da06 | 分組改依日期(後於最終審查再修正,見下) |
| 19 文件與驗證 | 2d3db0d | CLAUDE.md 加兩條規則 |
| 最終審查修正波 | 641900c | 逾期群組只留未完成(或本次剛打勾)的列;aria-label 帶日期;取消打勾錯誤處理;useToday 每次重新排程;ICS 首次發生晚於 endDate 不輸出;編輯頁找不到排程的提示;列表空狀態;首頁統計跟著 `useToday`;e2e 跨月與重新載入測試 |

**最終驗證(641900c)**:`npm run typecheck` 乾淨;`npm run test` 43 檔 176/176;`npm run build` 主 chunk 468.67 kB(gzip 151.88 kB),/more 子頁各自成 chunk;`npm run test:e2e` 25/25。

**與 spec 的已裁定差異**:`schedules` 索引為 `"id, petId, updatedAt"`(boolean 不能當 IndexedDB 索引);`BackupStatusCard` 移除,由待辦的備份列取代;`scheduleRepo.listActive` 依 createdAt 升冪;新增 `useToday` hook(spec 未提)。

**接受並記錄的已知限制**:2/29 生日在平年 App 順延到 3/1,但 ICS `FREQ=YEARLY` 只在閏年觸發;打勾後再改排程時間,當天會出現一個新的未勾時段;還原前置檢查不查 records 之間的 `occurrenceKey` 重複(撞到時整批回滾,只是訊息不友善);封存寵物的排程在列表頁不顯示,解除封存即恢復。

**待使用者執行**:Step 5 `npm run deploy`;Step 6 iPhone 實測五項(同 UID 覆蓋、monthly 31 日、S3、角標、逾期)。
