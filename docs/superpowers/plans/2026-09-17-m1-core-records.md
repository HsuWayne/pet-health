# M1 核心記錄 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 M0 骨架上完成「多寵物(貓狗)、11 種紀錄型別、拍照附加、時間軸與月曆、快速記錄、備份匯出與還原」,讓 App 可以每天實際使用,並通過規劃文件的 S2 驗收(連續記錄 7 天、備份在另一個瀏覽器還原一致)。

**Architecture:** 紀錄型別是「註冊表」:每型一個模組,登記 zod schema、標籤、圖示、類別色、適用物種、表單欄位與摘要;時間軸、月曆、快速記錄都只讀註冊表。所有紀錄存同一張 `records` 表(統一信封 + `payload`)。照片獨立 `photos` 表存壓縮後的 Blob。備份是 fflate 打包的 zip(manifest + data.json + photos/),經 Web Share 交給「檔案」App;還原經 `<input type="file">`、zod 逐表驗證、單一交易寫入。

**Tech Stack:** 同 M0,另加 zod 4.6、react-hook-form 7.88 + @hookform/resolvers 5.9、date-fns 4.4、browser-image-compression 2.0、fflate 0.8。

**Spec:** `docs/specs/狗狗健康記錄App-規劃文件-v3.md`(第 5.2 資訊架構、5.4 註冊表、第 6 章資料模型、第 8 章備份、第 9 章 M1 範圍與驗收)。設計規範:`design-system/pet-health/MASTER.md` 與 M0 計畫的「設計方向」節。

## Global Constraints

- 承接 M0 計畫的 Global Constraints 全部條目。
- 紀錄型別代碼(`type`)與皮膚部位代碼(`bodyParts`)是純字串,不用 TypeScript enum;新增型別只加檔案、不改既有程式。
- 每個紀錄型別模組必須匯出 `RecordTypeDef` 並在 `src/record-types/index.ts` 註冊;未註冊的型別 UI 顯示為「未知型別」但不得崩潰。
- 表單一律 react-hook-form + zodResolver;數字欄位用 `inputMode="decimal"` 或 `"numeric"`。
- 照片存進資料庫前必須壓縮:長邊 ≤ 1600px、≤ 0.3 MB、輸出 `image/jpeg`。
- 備份 zip 內的 `data.json` 每張表都要經 zod 驗證;任何一筆不合法,整個匯入回滾並列出前 5 個錯誤。
- 刪除紀錄用軟刪除(`deletedAt`),所有查詢過濾 `deletedAt == null`;UI 的「刪除」需二段確認。
- 醫療免責文字固定為:「本 App 的量表與紀錄僅供飼主觀察與與獸醫溝通,不構成醫療建議。」出現在皮膚量表頁。
- 搔癢 1–10 分的說明先用三段粗分:1–3「偶爾抓,不影響作息」、4–6「每天多次抓或舔,會被打斷」、7–10「持續抓到破皮或無法安靜」,每段標示「非醫療建議」。

---

## 紀錄型別總表(M1 的 11 型)

| code | 中文 | 類別 / 類別色 token | 物種 | payload(zod) | 摘要顯示 |
|---|---|---|---|---|---|
| feeding | 食物 | 餵養 `cat-feeding` | dog, cat | `food: string(1..60)`, `amount?: number>0`, `unit?: 'g'|'ml'|'份'` | `{food} {amount}{unit}` |
| water | 飲水 | 餵養 | dog, cat | `amountMl: int 1..5000` | `{amountMl} ml` |
| weight | 體重 | 健康觀察 `cat-health` | dog, cat | `kg: number 0.1..120(一位小數)` | `{kg} kg` |
| poop | 大便 | 健康觀察 | dog, cat | `consistency: int 1..7`, `color?: string`, `abnormal: boolean` | `硬度 {consistency}/7` + 異常標記 |
| pee | 尿尿 | 健康觀察 | dog, cat | `frequency: 'normal'|'more'|'less'`, `color?: string` | 頻率中文 |
| litter_clean | 清貓砂 | 清潔美容 `cat-grooming` | cat | (無) | 「已清理」 |
| medication | 用藥 | 醫療 `cat-medical` | dog, cat | `name: string(1..60)`, `dose?: number>0`, `unit?: string(..10)`, `route?: '口服'|'外用'|'注射'` | `{name} {dose}{unit}` |
| skin | 皮膚 | 健康觀察 | dog, cat | `itchLevel: int 1..10`, `bodyParts: string[]`, `symptoms: string[]` | `搔癢 {itchLevel}/10 · {部位數} 個部位` |
| outing | 出去玩 | 活動 `cat-activity` | dog(貓預設隱藏,可在快速記錄設定開啟) | `activity: 'walk'|'swim'|'hike'|'restaurant'|'camp'|string(1..20)`, `distanceM?: int>=0` | 活動中文 + 時長(由 endedAt 算) |
| vet_visit | 就醫 | 醫療 | dog, cat | `clinic: string(1..60)`, `reason: string(1..120)`, `diagnosis?: string(..300)`, `cost?: int>=0` | `{clinic}:{reason}` |
| note | 備註 | 活動 | dog, cat | (無;只用信封的 note) | note 前 40 字 |

皮膚部位代碼(清單勾選,分四組顯示):
- 頭頸:`head, muzzle, ear_l, ear_r, neck`
- 軀幹:`chest, back, flank_l, flank_r, belly, groin, tail_base`
- 腋下:`armpit_l, armpit_r`
- 趾縫(四腳 × 內 / 中 / 外):`paw_lf_web_inner, paw_lf_web_mid, paw_lf_web_outer, paw_rf_web_inner, paw_rf_web_mid, paw_rf_web_outer, paw_lh_web_inner, paw_lh_web_mid, paw_lh_web_outer, paw_rh_web_inner, paw_rh_web_mid, paw_rh_web_outer`

皮膚症狀代碼:`redness, hair_loss, scab, dandruff, odor, swelling, wound`(紅腫、掉毛、結痂、皮屑、異味、腫脹、傷口)。

---

## 檔案結構(M1 新增與修改)

```
src/
  data/
    db.ts                       修改:version(2) 加 pets / records / photos 與索引;匯出 SCHEMA_VERSION
    types.ts                    修改:Pet、PetRecord、Photo 完整欄位與 NewPet / NewRecord
    repos/
      petRepo.ts                新增
      recordRepo.ts             新增
      photoRepo.ts              新增
      backupRepo.ts             新增:exportAll / replaceAll(交易)
      settingsRepo.ts           不變(M0 已有 currentPetId、quickRecordTypes、lastBackupAt 三個鍵)
  domain/
    time.ts                     修改:加 toLocalInputValue、fromLocalInputValue、fromDayKey、dayRangeIso、durationText、timeLabel
    pet.ts                      新增:ageText、daysSince、daysUntilAnniversary、resolveSelection、defaultQuickTypes
    quickRecord.ts              新增:resolveQuickTypes
    calendar.ts                 新增:monthGrid、monthRange、groupByDay、categoryDots、dayHeading
    backupStatus.ts             新增:backupStatus(30 / 90 天)
    backup/
      schema.ts                 新增:備份檔各表的 zod schema
      pack.ts                   新增:packBackup → Uint8Array(zip)、backupFileName
      unpack.ts                 新增:unpackBackup(bytes, payloadSchemas) → 驗證後的 bundle 或錯誤清單
  record-types/
    types.ts                    新增:RecordTypeDef、Category、RecordFormValues
    registry.ts                 新增:register / get / list / payloadSchemasByCode
    index.ts                    新增:登記 11 型並匯出查詢函式(UI 一律從這裡 import)
    feeding.tsx, water.tsx, weight.tsx, poop.tsx, pee.tsx, litterClean.tsx,
    medication.tsx, skin.tsx, outing.tsx, vetVisit.tsx, note.tsx   新增(每型一檔)
    skinCodes.ts                新增:部位與症狀代碼、搔癢三段文字、免責文字
  platform/
    camera.ts                   新增:pickImage(source) → File | null
    imageCompress.ts            新增:compressToJpeg(file) → { blob, width, height }
    share.ts                    新增:shareOrDownload(file)、canShareFiles()
  hooks/
    usePhotoUrl.ts              照片 object URL
    usePets.ts                  usePets、useCurrentPet(目前寵物 / 全部)
    useQuickTypes.ts            快速記錄型別設定
  components/
    form/                       Field、ChoiceChips、ToggleChips、ScalePicker、formUtils
    record/                     RecordSheetProvider、RecordSheet、RecordTypePicker、RecordCard、QuickRecordBar、Fab、recordForm.ts
    PetAvatar.tsx               圓形頭像(有照片顯示照片,否則物種圖示)
    PetSwitcher.tsx             首頁頂部橫向頭像列(含「全部」與新增)
    PhotoPicker.tsx / PhotoThumb.tsx / PhotoViewer.tsx
    CategoryDot.tsx             類別色點
    ConfirmDialog.tsx           二段確認
    StatTile.tsx                數字優先統計格
    BackupStatusCard.tsx        備份提醒卡
  pages/
    HomePage.tsx                修改:切換列、摘要卡、統計格、快速記錄、最近 3 筆、備份提示、FAB
    CalendarPage.tsx            修改:月曆 / 時間軸切換
    MorePage.tsx                修改:寵物、快速記錄設定、備份與還原三列
    more/
      PetsPage.tsx              寵物清單(含已封存)
      PetFormPage.tsx           寵物表單(照片、晶片、母親、紀念日、封存)
      petForm.ts                表單 schema 與 Pet 互轉(純函式)
      QuickRecordSettingsPage.tsx
      BackupPage.tsx
  app/
    router.tsx                  修改:加 more/pets、more/pets/new、more/pets/:petId、more/quick-record、more/backup
    AppShell.tsx                修改:包 RecordSheetProvider、掛 Toaster
tests/
  e2e/
    pets.spec.ts                建立、檢視、封存寵物;名字必填
    record.spec.ts              新增 / 編輯 / 刪除、備註必填、附加照片、全部模式選寵物
    quick.spec.ts               快速記錄列與設定頁
    calendar.spec.ts            月曆色點、當日清單、時間軸篩選
    backup.spec.ts              匯出(桌面以 download 替代 share)→ 新 context 還原;壞檔被拒
    home.spec.ts                摘要卡、今日紀錄數、備份提醒
```

---
## 任務總覽

| # | 任務 | 主要產出 |
|---|---|---|
| 1 | 資料庫 v2 與三個 Repository | `pets` / `records` / `photos` 表、索引、`petRepo` / `recordRepo` / `photoRepo` |
| 2 | 紀錄型別註冊表 + 表單共用件 + note、weight | `RecordTypeDef`、registry、`Field`、`formUtils`、前兩個型別 |
| 3 | feeding、water、medication | 三個型別模組 |
| 4 | poop、pee、litter_clean | 三個型別模組 |
| 5 | skin(量表、部位、症狀、免責) | `skinCodes.ts`、skin 模組 |
| 6 | outing、vet_visit + 註冊順序定案 | 最後兩個型別、`index.ts` 完整 11 型 |
| 7 | 照片管線 | `camera.ts`、`imageCompress.ts`、`usePhotoUrl`、`PhotoPicker` / `PhotoThumb` / `PhotoViewer` |
| 8 | 寵物:domain/pet、hooks、寵物頁、切換列 | `/more/pets*` 路由、`PetAvatar`、`PetSwitcher`、`ConfirmDialog`、目前寵物 |
| 9 | 紀錄抽屜、卡片、新增 / 編輯 / 刪除 | `RecordSheet` + Provider、`RecordCard`、`ConfirmDialog`、FAB + 型別選單、`record.spec.ts` |
| 10 | 快速記錄列與設定頁 | `QuickRecordBar`、`/more/quick-record` |
| 11 | 日曆:月曆與時間軸 | `domain/calendar.ts`、`CalendarPage` |
| 12 | 備份與還原 | `domain/backup/*`、`backupRepo`、`share.ts`、`/more/backup`、`backup.spec.ts` |
| 13 | 首頁定稿 | `HomePage`:摘要卡、統計格、最近 3 筆、備份提示;`domain/backupStatus.ts` |
| 14 | 全量驗證、S2 驗收、文件 | README / CLAUDE.md 更新、iPhone 手動驗收清單 |

每個任務結束都要 `npm run typecheck`、`npm run test`、`npm run build` 三者通過再 commit;有 e2e 的任務另跑 `npm run test:e2e`。

M1 額外的全域約定(承接 M0):
- 可選欄位「沒有值」一律**省略該屬性或設為 `undefined`**,不存 `null`(IndexedDB 不索引 `undefined`,`&occurrenceKey` 唯一索引才不會撞在一起)。
- 桌面瀏覽器(開發與 e2e)沒有 `navigator.share` 檔案分享能力時,`platform/share.ts` 才退回 `<a download>`;iPhone 上永遠走 Web Share。這是 M0「不用 `<a download>`」規則唯一的例外。
- 表單值物件固定為 `{ occurredAt, endedAt?, note?, payload }`,`occurredAt` / `endedAt` 在表單內是 `datetime-local` 的字串(`YYYY-MM-DDTHH:mm`,本地時間),存檔時才轉 ISO。

---

### Task 1: 資料庫 v2 與三個 Repository

**Files:**
- Modify: `src/data/types.ts`(M0 只有 `Setting`)
- Modify: `src/data/db.ts`(加 `version(2)`)
- Create: `src/data/repos/petRepo.ts`, `src/data/repos/petRepo.test.ts`
- Create: `src/data/repos/recordRepo.ts`, `src/data/repos/recordRepo.test.ts`
- Create: `src/data/repos/photoRepo.ts`, `src/data/repos/photoRepo.test.ts`
- Modify: `src/domain/time.ts`, `src/domain/time.test.ts`(加四個轉換函式)

**Interfaces:**
- Consumes:`db`、`nowIso()`、`dayKey()`(M0 Task 4、5)。
- Produces(之後所有任務都依賴這些名稱,不可改名):
  - 型別:`Species = "dog" | "cat"`、`Sex`、`Pet`、`NewPet`、`PetRecord`、`NewRecord`、`RecordSource`、`Photo`、`PetChip`、`ChipHistoryEntry`、`MotherInfo`、`Anniversary`
  - `petRepo.listActive(): Promise<Pet[]>`(未封存、未刪除,依 `createdAt` 升冪)
  - `petRepo.listAll(): Promise<Pet[]>`(含封存,未刪除)
  - `petRepo.get(id): Promise<Pet | undefined>`
  - `petRepo.create(input: NewPet): Promise<Pet>`
  - `petRepo.update(id, patch: Partial<NewPet>): Promise<void>`
  - `petRepo.archive(id) / unarchive(id): Promise<void>`
  - `recordRepo.add(input: NewRecord): Promise<PetRecord>`
  - `recordRepo.update(id, patch: Partial<NewRecord>): Promise<void>`
  - `recordRepo.softDelete(id): Promise<void>`
  - `recordRepo.get(id): Promise<PetRecord | undefined>`
  - `recordRepo.listBetween(petId: string | null, fromIso: string, toIso: string): Promise<PetRecord[]>`(`null` = 全部寵物;`occurredAt` 升冪;已濾掉軟刪除)
  - `recordRepo.listRecent(petId: string | null, limit: number): Promise<PetRecord[]>`(`occurredAt` 降冪)
  - `recordRepo.latestOfType(petId: string, type: string): Promise<PetRecord | undefined>`
  - `photoRepo.add(blob: Blob, width: number, height: number): Promise<Photo>`
  - `photoRepo.get(id): Promise<Photo | undefined>`
  - `photoRepo.remove(id): Promise<void>`
  - `photoRepo.listAll(): Promise<Photo[]>`
  - `time.ts` 新增:`toLocalInputValue(iso): string`(→ `YYYY-MM-DDTHH:mm`)、`fromLocalInputValue(v): string`(→ ISO)、`fromDayKey(dayKey): Date`(本地 00:00)、`dayRangeIso(dayKey): { from: string; to: string }`(本地當天 00:00:00.000 與 23:59:59.999 的 ISO)

- [x] **Step 1: 寫失敗測試(time)**

在 `src/domain/time.test.ts` 的 `describe("time")` 內追加:
```ts
  it("converts between ISO and datetime-local input value", () => {
    const local = new Date(2026, 8, 17, 8, 5); // local 2026-09-17 08:05
    expect(toLocalInputValue(local.toISOString())).toBe("2026-09-17T08:05");
    expect(fromLocalInputValue("2026-09-17T08:05")).toBe(local.toISOString());
  });

  it("fromDayKey gives local midnight", () => {
    const d = fromDayKey("2026-09-17");
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 8, 17, 0]);
  });

  it("dayRangeIso covers the whole local day", () => {
    const { from, to } = dayRangeIso("2026-09-17");
    expect(from).toBe(new Date(2026, 8, 17, 0, 0, 0, 0).toISOString());
    expect(to).toBe(new Date(2026, 8, 17, 23, 59, 59, 999).toISOString());
  });
```
並把 import 改成:
```ts
import { dayKey, dayRangeIso, fromDayKey, fromLocalInputValue, isSameLocalDay, nowIso, toLocalInputValue } from "@/domain/time";
```

- [x] **Step 2: 寫失敗測試(三個 repo)**

`src/data/repos/petRepo.test.ts`:
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { petRepo } from "@/data/repos/petRepo";
import type { NewPet } from "@/data/types";

const base: NewPet = {
  name: "小黑",
  species: "dog",
  sex: "male",
  chipHistory: [],
  anniversaries: [],
};

describe("petRepo", () => {
  beforeEach(async () => {
    await db.pets.clear();
  });

  it("creates a pet with id and timestamps", async () => {
    const pet = await petRepo.create(base);
    expect(pet.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(pet.createdAt).toBe(pet.updatedAt);
    expect(await petRepo.get(pet.id)).toEqual(pet);
  });

  it("lists active pets in creation order and hides archived ones", async () => {
    const a = await petRepo.create({ ...base, name: "A" });
    await new Promise((r) => setTimeout(r, 2)); // createdAt must differ for a deterministic order
    const b = await petRepo.create({ ...base, name: "B", species: "cat" });
    await petRepo.archive(a.id);
    expect((await petRepo.listActive()).map((p) => p.name)).toEqual(["B"]);
    expect((await petRepo.listAll()).map((p) => p.name)).toEqual(["A", "B"]);
    await petRepo.unarchive(a.id);
    expect((await petRepo.listActive()).map((p) => p.name)).toEqual(["A", "B"]);
    expect(b.species).toBe("cat");
  });

  it("update patches fields and bumps updatedAt", async () => {
    const pet = await petRepo.create(base);
    await new Promise((r) => setTimeout(r, 2));
    await petRepo.update(pet.id, { breed: "柴犬", neutered: true });
    const after = await petRepo.get(pet.id);
    expect(after?.breed).toBe("柴犬");
    expect(after?.neutered).toBe(true);
    expect(after!.updatedAt > pet.updatedAt).toBe(true);
  });
});
```

`src/data/repos/recordRepo.test.ts`:
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { recordRepo } from "@/data/repos/recordRepo";
import type { NewRecord } from "@/data/types";

function rec(petId: string, occurredAt: string, type = "water", extra: Partial<NewRecord> = {}): NewRecord {
  return { petId, type, occurredAt, photoIds: [], payload: { amountMl: 100 }, source: "manual", ...extra };
}

describe("recordRepo", () => {
  beforeEach(async () => {
    await db.records.clear();
  });

  it("adds a record and reads it back", async () => {
    const r = await recordRepo.add(rec("p1", "2026-09-17T01:00:00.000Z"));
    expect(r.id).toHaveLength(36);
    expect(await recordRepo.get(r.id)).toEqual(r);
  });

  it("listBetween filters by pet and range, ascending, excluding soft-deleted", async () => {
    await recordRepo.add(rec("p1", "2026-09-17T02:00:00.000Z"));
    const early = await recordRepo.add(rec("p1", "2026-09-17T01:00:00.000Z"));
    await recordRepo.add(rec("p2", "2026-09-17T01:30:00.000Z"));
    const gone = await recordRepo.add(rec("p1", "2026-09-17T03:00:00.000Z"));
    await recordRepo.add(rec("p1", "2026-09-18T01:00:00.000Z"));
    await recordRepo.softDelete(gone.id);

    const p1 = await recordRepo.listBetween("p1", "2026-09-17T00:00:00.000Z", "2026-09-17T23:59:59.999Z");
    expect(p1.map((r) => r.occurredAt)).toEqual(["2026-09-17T01:00:00.000Z", "2026-09-17T02:00:00.000Z"]);
    expect(p1[0].id).toBe(early.id);

    const all = await recordRepo.listBetween(null, "2026-09-17T00:00:00.000Z", "2026-09-17T23:59:59.999Z");
    expect(all.map((r) => r.petId)).toEqual(["p1", "p2", "p1"]);
  });

  it("listRecent returns newest first with limit", async () => {
    for (const h of ["01", "03", "02"]) await recordRepo.add(rec("p1", `2026-09-17T${h}:00:00.000Z`));
    await recordRepo.add(rec("p2", "2026-09-17T04:00:00.000Z"));
    expect((await recordRepo.listRecent("p1", 2)).map((r) => r.occurredAt)).toEqual([
      "2026-09-17T03:00:00.000Z",
      "2026-09-17T02:00:00.000Z",
    ]);
    expect((await recordRepo.listRecent(null, 1))[0].petId).toBe("p2");
  });

  it("latestOfType uses the compound type index", async () => {
    await recordRepo.add(rec("p1", "2026-09-10T00:00:00.000Z", "weight", { payload: { kg: 10 } }));
    await recordRepo.add(rec("p1", "2026-09-12T00:00:00.000Z", "weight", { payload: { kg: 10.4 } }));
    await recordRepo.add(rec("p1", "2026-09-13T00:00:00.000Z", "water"));
    expect((await recordRepo.latestOfType("p1", "weight"))?.payload).toEqual({ kg: 10.4 });
    expect(await recordRepo.latestOfType("p1", "poop")).toBeUndefined();
  });

  it("rejects a duplicate occurrenceKey but allows many records without one", async () => {
    await recordRepo.add(rec("p1", "2026-09-17T01:00:00.000Z", "water", { occurrenceKey: "s1:2026-09-17:0" }));
    await expect(
      recordRepo.add(rec("p1", "2026-09-17T02:00:00.000Z", "water", { occurrenceKey: "s1:2026-09-17:0" })),
    ).rejects.toThrow();
    await recordRepo.add(rec("p1", "2026-09-17T03:00:00.000Z"));
    await recordRepo.add(rec("p1", "2026-09-17T04:00:00.000Z"));
    expect(await db.records.count()).toBe(3);
  });

  it("update patches payload and softDelete sets deletedAt", async () => {
    const r = await recordRepo.add(rec("p1", "2026-09-17T01:00:00.000Z"));
    await recordRepo.update(r.id, { payload: { amountMl: 250 }, note: "多喝了" });
    const after = await recordRepo.get(r.id);
    expect(after?.payload).toEqual({ amountMl: 250 });
    expect(after?.note).toBe("多喝了");
    await recordRepo.softDelete(r.id);
    expect((await recordRepo.get(r.id))?.deletedAt).toBeTruthy();
    expect(await recordRepo.listRecent("p1", 10)).toEqual([]);
  });
});
```

`src/data/repos/photoRepo.test.ts`:
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { photoRepo } from "@/data/repos/photoRepo";

describe("photoRepo", () => {
  beforeEach(async () => {
    await db.photos.clear();
  });

  it("stores a blob with its size and dimensions", async () => {
    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/jpeg" });
    const photo = await photoRepo.add(blob, 1600, 1200);
    expect(photo.byteSize).toBe(4);
    const stored = await photoRepo.get(photo.id);
    expect(stored?.width).toBe(1600);
    expect(stored?.height).toBe(1200);
    expect(new Uint8Array(await stored!.blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it("removes a photo and lists all", async () => {
    const a = await photoRepo.add(new Blob([new Uint8Array([1])]), 10, 10);
    await photoRepo.add(new Blob([new Uint8Array([2])]), 10, 10);
    await photoRepo.remove(a.id);
    expect((await photoRepo.listAll()).length).toBe(1);
    expect(await photoRepo.get(a.id)).toBeUndefined();
  });
});
```

- [x] **Step 3: 執行,確認失敗**

```powershell
npm run test
```
Expected: FAIL,找不到 `@/data/repos/petRepo` 等模組;time.test 找不到 `toLocalInputValue`。

- [x] **Step 4: 實作 time.ts 追加**

在 `src/domain/time.ts` 末尾加:
```ts
function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** ISO string -> value for <input type="datetime-local"> in local time (YYYY-MM-DDTHH:mm). */
export function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  return `${dayKey(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** datetime-local value (local time) -> ISO string. */
export function fromLocalInputValue(value: string): string {
  return new Date(value).toISOString();
}

/** YYYY-MM-DD -> local midnight Date (avoids the UTC parsing of new Date("YYYY-MM-DD")). */
export function fromDayKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function dayRangeIso(key: string): { from: string; to: string } {
  const start = fromDayKey(key);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 23, 59, 59, 999);
  return { from: start.toISOString(), to: end.toISOString() };
}
```

- [x] **Step 5: 實作 types.ts(整檔覆蓋)**

`src/data/types.ts`:
```ts
export interface Setting {
  key: string;
  value: unknown;
}

export type Species = "dog" | "cat";
export type Sex = "male" | "female" | "unknown";

export interface PetChip {
  number: string;
  brand?: string;
  registeredAt?: string; // YYYY-MM-DD
  registeredBy?: string;
}

export interface ChipHistoryEntry {
  date: string; // YYYY-MM-DD
  event: string;
  note?: string;
}

export interface MotherInfo {
  chipNumber?: string;
  breed?: string;
  birthYear?: number;
  litterNo?: number;
}

export interface Anniversary {
  id: string;
  name: string;
  icon: string; // lucide icon name, e.g. "Cake"
  date: string; // YYYY-MM-DD
  remind: boolean;
}

export interface Pet {
  id: string;
  name: string;
  species: Species;
  photoId?: string;
  birthday?: string; // YYYY-MM-DD
  homecomingDate?: string; // YYYY-MM-DD
  sex: Sex;
  breed?: string;
  neutered?: boolean;
  chip?: PetChip;
  chipHistory: ChipHistoryEntry[];
  mother?: MotherInfo;
  anniversaries: Anniversary[];
  // bodyViews (per-view photos + hot zones) is M5; add it here with a new Dexie version then.
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export type NewPet = Omit<Pet, "id" | "createdAt" | "updatedAt" | "deletedAt">;

export type RecordSource = "manual" | "todo" | "import";

export interface PetRecord {
  id: string;
  petId: string;
  type: string;
  occurredAt: string;
  endedAt?: string;
  note?: string;
  photoIds: string[];
  payload: Record<string, unknown>;
  source: RecordSource;
  scheduleId?: string;
  occurrenceKey?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export type NewRecord = Omit<PetRecord, "id" | "createdAt" | "updatedAt" | "deletedAt">;

export interface Photo {
  id: string;
  blob: Blob;
  width: number;
  height: number;
  byteSize: number;
  createdAt: string;
}
```

- [x] **Step 6: 實作 db.ts(整檔覆蓋)**

`src/data/db.ts`:
```ts
import { Dexie, type EntityTable } from "dexie";
import type { Pet, PetRecord, Photo, Setting } from "./types";

export class AppDB extends Dexie {
  settings!: EntityTable<Setting, "key">;
  pets!: EntityTable<Pet, "id">;
  records!: EntityTable<PetRecord, "id">;
  photos!: EntityTable<Photo, "id">;

  constructor() {
    super("pet-health");
    this.version(1).stores({
      settings: "key",
    });
    // M1: pets, records, photos. Indexes per spec 6.2; occurrenceKey is unique
    // (rows without the property are simply not indexed).
    this.version(2).stores({
      settings: "key",
      pets: "id, archivedAt, updatedAt",
      records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey",
      photos: "id",
    });
  }
}

export const db = new AppDB();
export const SCHEMA_VERSION = 2;
```

- [x] **Step 7: 實作三個 repo**

`src/data/repos/petRepo.ts`:
```ts
import { db } from "@/data/db";
import type { NewPet, Pet } from "@/data/types";
import { nowIso } from "@/domain/time";

function notDeleted(p: Pet): boolean {
  return !p.deletedAt;
}

export const petRepo = {
  async listActive(): Promise<Pet[]> {
    const pets = await db.pets.filter((p) => notDeleted(p) && !p.archivedAt).toArray();
    return pets.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },
  async listAll(): Promise<Pet[]> {
    const pets = await db.pets.filter(notDeleted).toArray();
    return pets.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },
  get(id: string): Promise<Pet | undefined> {
    return db.pets.get(id);
  },
  async create(input: NewPet): Promise<Pet> {
    const now = nowIso();
    const pet: Pet = { ...input, id: crypto.randomUUID(), createdAt: now, updatedAt: now };
    await db.pets.add(pet);
    return pet;
  },
  async update(id: string, patch: Partial<NewPet>): Promise<void> {
    await db.pets.update(id, { ...patch, updatedAt: nowIso() });
  },
  async archive(id: string): Promise<void> {
    const now = nowIso();
    await db.pets.update(id, { archivedAt: now, updatedAt: now });
  },
  async unarchive(id: string): Promise<void> {
    await db.pets.update(id, { archivedAt: undefined, updatedAt: nowIso() });
  },
};
```

`src/data/repos/recordRepo.ts`:
```ts
import { Dexie } from "dexie";
import { db } from "@/data/db";
import type { NewRecord, PetRecord } from "@/data/types";
import { nowIso } from "@/domain/time";

function alive(r: PetRecord): boolean {
  return !r.deletedAt;
}

export const recordRepo = {
  async add(input: NewRecord): Promise<PetRecord> {
    const now = nowIso();
    const record: PetRecord = { ...input, id: crypto.randomUUID(), createdAt: now, updatedAt: now };
    await db.records.add(record);
    return record;
  },
  async update(id: string, patch: Partial<NewRecord>): Promise<void> {
    await db.records.update(id, { ...patch, updatedAt: nowIso() });
  },
  async softDelete(id: string): Promise<void> {
    const now = nowIso();
    await db.records.update(id, { deletedAt: now, updatedAt: now });
  },
  get(id: string): Promise<PetRecord | undefined> {
    return db.records.get(id);
  },
  listBetween(petId: string | null, fromIso: string, toIso: string): Promise<PetRecord[]> {
    const q =
      petId === null
        ? db.records.where("occurredAt").between(fromIso, toIso, true, true)
        : db.records.where("[petId+occurredAt]").between([petId, fromIso], [petId, toIso], true, true);
    return q.filter(alive).toArray();
  },
  listRecent(petId: string | null, limit: number): Promise<PetRecord[]> {
    const q =
      petId === null
        ? db.records.orderBy("occurredAt")
        : db.records.where("[petId+occurredAt]").between([petId, Dexie.minKey], [petId, Dexie.maxKey]);
    return q.reverse().filter(alive).limit(limit).toArray();
  },
  latestOfType(petId: string, type: string): Promise<PetRecord | undefined> {
    return db.records
      .where("[petId+type+occurredAt]")
      .between([petId, type, Dexie.minKey], [petId, type, Dexie.maxKey])
      .reverse()
      .filter(alive)
      .first();
  },
};
```

`src/data/repos/photoRepo.ts`:
```ts
import { db } from "@/data/db";
import type { Photo } from "@/data/types";
import { nowIso } from "@/domain/time";

export const photoRepo = {
  async add(blob: Blob, width: number, height: number): Promise<Photo> {
    const photo: Photo = { id: crypto.randomUUID(), blob, width, height, byteSize: blob.size, createdAt: nowIso() };
    await db.photos.add(photo);
    return photo;
  },
  get(id: string): Promise<Photo | undefined> {
    return db.photos.get(id);
  },
  async remove(id: string): Promise<void> {
    await db.photos.delete(id);
  },
  listAll(): Promise<Photo[]> {
    return db.photos.toArray();
  },
};
```

- [x] **Step 8: 執行,確認通過**

```powershell
npm run test
npm run typecheck
```
Expected: 全部通過(time 7、petRepo 3、recordRepo 6、photoRepo 2,加 M0 既有)。

若 `photoRepo` 測試出現 `DataCloneError`(fake-indexeddb 無法 structured-clone `Blob`),在 `src/test/setup.ts` 加一行 `import "fake-indexeddb/auto";` 之前先確認 Node 版本 ≥ 20(`node -v`);Node 20 的 `structuredClone` 支援 `Blob`。若仍失敗,把 `photoRepo.add` 改為存 `bytes: ArrayBuffer`(`await blob.arrayBuffer()`)並在 `get` 時包回 `new Blob([bytes], { type: "image/jpeg" })`,`Photo` 介面對外仍回傳 `blob`。這是唯一允許的偏離。

- [x] **Step 9: Commit**

```powershell
git add -A
git commit -m "feat: add pets, records and photos tables with repositories"
```

---

### Task 2: 紀錄型別註冊表、表單共用元件、note 與 weight

**Files:**
- Create: `src/record-types/types.ts`, `src/record-types/registry.ts`, `src/record-types/registry.test.ts`, `src/record-types/index.ts`
- Create: `src/record-types/note.tsx`, `src/record-types/weight.tsx`, `src/record-types/weight.test.ts`
- Create: `src/components/form/Field.tsx`, `src/components/form/ChoiceChips.tsx`, `src/components/form/ScalePicker.tsx`, `src/components/form/formUtils.ts`, `src/components/form/formUtils.test.ts`
- Create: `src/components/CategoryDot.tsx`

**Interfaces:**
- Consumes:`PetRecord`、`Species`(Task 1);shadcn `Input`、`Label`。
- Produces:
  - `type Category = "feeding" | "grooming" | "medical" | "health" | "activity"`
  - `CATEGORY_LABEL: Record<Category, string>`、`CATEGORY_CLASS: Record<Category, { dot: string; text: string; soft: string }>`(Tailwind class 名)
  - `interface RecordFormValues { occurredAt: string; endedAt?: string; note?: string; payload: Record<string, unknown> }`
  - `type RecordForm = UseFormReturn<RecordFormValues>`;`interface RecordFormProps { form: RecordForm; species: Species }`
  - `interface RecordTypeDef<P>`:`code, label, icon, category, species, hasDuration?, noteRequired?, payloadSchema: ZodType<P>, defaultPayload: P, formDefaults?: Record<string, unknown>, Form: ComponentType<RecordFormProps> | null, summary(record): string`
  - `registerRecordType(def)`, `getRecordType(code): RecordTypeDef | undefined`, `listRecordTypes(species?): RecordTypeDef[]`(登記順序), `payloadSchemasByCode(): Record<string, ZodType>`, `_resetRegistry()`(僅測試)
  - `@/record-types`(index)匯出上述四個查詢函式,並在載入時登記所有型別。**UI 一律從 `@/record-types` 匯入,不要直接 import `registry.ts`**,否則型別不會被登記。
  - `<Field label htmlFor? error? hint?>children</Field>`
  - `<ChoiceChips options value onChange ariaLabel allowClear? />`(單選膠囊)
  - `<ScalePicker min max value onChange ariaLabel labels? />`(1..N 數字格)
  - `formUtils`:`toNumberOrUndefined`, `toIntOrUndefined`, `roundTo1`, `emptyToUndefined`, `payloadError(form, key)`
  - `<CategoryDot category size? />`

- [x] **Step 1: 安裝 M1 套件**

```powershell
npm i zod@^4.6.0 react-hook-form@^7.88.0 @hookform/resolvers@^5.9.0 date-fns@^4.4.0 browser-image-compression@^2.0.2 fflate@^0.8.2
```
Expected: 無 ERESOLVE。`@hookform/resolvers` 5.x 支援 zod 4。

- [x] **Step 2: 寫失敗測試**

`src/record-types/registry.test.ts`:
```ts
import { Circle } from "lucide-react";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { _resetRegistry, getRecordType, listRecordTypes, payloadSchemasByCode, registerRecordType } from "@/record-types/registry";
import type { RecordTypeDef } from "@/record-types/types";

function def(code: string, species: RecordTypeDef["species"]): RecordTypeDef<{ n: number }> {
  return {
    code,
    label: code,
    icon: Circle,
    category: "health",
    species,
    payloadSchema: z.object({ n: z.number() }),
    defaultPayload: { n: 1 },
    Form: null,
    summary: () => code,
  };
}

describe("record type registry", () => {
  beforeEach(() => _resetRegistry());

  it("registers and looks up by code", () => {
    registerRecordType(def("a", ["dog", "cat"]));
    expect(getRecordType("a")?.label).toBe("a");
    expect(getRecordType("zzz")).toBeUndefined();
  });

  it("lists in registration order and filters by species", () => {
    registerRecordType(def("dogonly", ["dog"]));
    registerRecordType(def("both", ["dog", "cat"]));
    registerRecordType(def("catonly", ["cat"]));
    expect(listRecordTypes().map((d) => d.code)).toEqual(["dogonly", "both", "catonly"]);
    expect(listRecordTypes("cat").map((d) => d.code)).toEqual(["both", "catonly"]);
  });

  it("throws on duplicate code", () => {
    registerRecordType(def("a", ["dog"]));
    expect(() => registerRecordType(def("a", ["dog"]))).toThrow(/duplicate/i);
  });

  it("exposes payload schemas by code", () => {
    registerRecordType(def("a", ["dog"]));
    const schemas = payloadSchemasByCode();
    expect(schemas.a.safeParse({ n: 2 }).success).toBe(true);
    expect(schemas.a.safeParse({ n: "x" }).success).toBe(false);
  });
});
```

`src/record-types/weight.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { weightType } from "@/record-types/weight";

function rec(payload: Record<string, unknown>): PetRecord {
  return {
    id: "r", petId: "p", type: "weight", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload,
    source: "manual", createdAt: "", updatedAt: "",
  };
}

describe("weight type", () => {
  it("accepts 0.1..120 kg", () => {
    expect(weightType.payloadSchema.safeParse({ kg: 4.3 }).success).toBe(true);
    expect(weightType.payloadSchema.safeParse({ kg: 0 }).success).toBe(false);
    expect(weightType.payloadSchema.safeParse({ kg: 121 }).success).toBe(false);
    expect(weightType.payloadSchema.safeParse({}).success).toBe(false);
  });

  it("summarises as kg", () => {
    expect(weightType.summary(rec({ kg: 4.3 }))).toBe("4.3 kg");
  });
});
```

`src/components/form/formUtils.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { emptyToUndefined, roundTo1, toIntOrUndefined, toNumberOrUndefined } from "@/components/form/formUtils";

describe("formUtils", () => {
  it("converts empty input to undefined and strings to numbers", () => {
    expect(toNumberOrUndefined("")).toBeUndefined();
    expect(toNumberOrUndefined(null)).toBeUndefined();
    expect(toNumberOrUndefined("12.5")).toBe(12.5);
    expect(toIntOrUndefined("12.7")).toBe(12);
    expect(toIntOrUndefined("")).toBeUndefined();
  });

  it("rounds to one decimal", () => {
    expect(roundTo1("4.36")).toBe(4.4);
    expect(roundTo1("")).toBeUndefined();
  });

  it("turns blank strings into undefined but keeps others", () => {
    expect(emptyToUndefined("  ")).toBeUndefined();
    expect(emptyToUndefined("柴犬")).toBe("柴犬");
    expect(emptyToUndefined(3)).toBe(3);
  });
});
```

- [x] **Step 3: 執行,確認失敗**

```powershell
npm run test
```
Expected: FAIL,找不到 `@/record-types/registry`、`@/record-types/weight`、`@/components/form/formUtils`。

- [x] **Step 4: 實作型別與註冊表**

`src/record-types/types.ts`:
```ts
import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import type { UseFormReturn } from "react-hook-form";
import type { ZodType } from "zod";
import type { PetRecord, Species } from "@/data/types";

export type Category = "feeding" | "grooming" | "medical" | "health" | "activity";

export const CATEGORY_LABEL: Record<Category, string> = {
  feeding: "餵養",
  grooming: "清潔美容",
  medical: "醫療",
  health: "健康觀察",
  activity: "活動與其他",
};

/** Tailwind classes bound to the category color tokens in src/styles/tokens.css. */
export const CATEGORY_CLASS: Record<Category, { dot: string; text: string; soft: string }> = {
  feeding: { dot: "bg-cat-feeding", text: "text-cat-feeding", soft: "bg-cat-feeding/15" },
  grooming: { dot: "bg-cat-grooming", text: "text-cat-grooming", soft: "bg-cat-grooming/15" },
  medical: { dot: "bg-cat-medical", text: "text-cat-medical", soft: "bg-cat-medical/15" },
  health: { dot: "bg-cat-health", text: "text-cat-health", soft: "bg-cat-health/15" },
  activity: { dot: "bg-cat-activity", text: "text-cat-activity", soft: "bg-cat-activity/15" },
};

/** Shape of the record form. occurredAt / endedAt are datetime-local strings until submit. */
export interface RecordFormValues {
  occurredAt: string;
  endedAt?: string;
  note?: string;
  payload: Record<string, unknown>;
}

export type RecordForm = UseFormReturn<RecordFormValues>;

export interface RecordFormProps {
  form: RecordForm;
  species: Species;
}

export interface RecordTypeDef<P extends Record<string, unknown> = Record<string, unknown>> {
  code: string;
  label: string;
  icon: LucideIcon;
  category: Category;
  /**
   * Species this type is shown for by default (type picker, quick-record defaults).
   * Never used to reject a save: users may enable any type per species in settings.
   */
  species: Species[];
  /** Show an "ended at" field (outing). */
  hasDuration?: boolean;
  /** The envelope note is the content (note type). */
  noteRequired?: boolean;
  payloadSchema: ZodType<P>;
  /** Form initial values. M2 todos overlay schedule.payloadTemplate on top before validating. */
  defaultPayload: P;
  /** Overrides applied on top of defaultPayload for the form only (e.g. leave a number empty). */
  formDefaults?: Record<string, unknown>;
  /** Payload fields. null when the type has no payload fields. */
  Form: ComponentType<RecordFormProps> | null;
  summary: (record: PetRecord) => string;
}
```

`src/record-types/registry.ts`:
```ts
import type { ZodType } from "zod";
import type { Species } from "@/data/types";
import type { RecordTypeDef } from "./types";

const registry = new Map<string, RecordTypeDef>();

export function registerRecordType<P extends Record<string, unknown>>(def: RecordTypeDef<P>): void {
  if (registry.has(def.code)) throw new Error(`Duplicate record type: ${def.code}`);
  registry.set(def.code, def as unknown as RecordTypeDef);
}

export function getRecordType(code: string): RecordTypeDef | undefined {
  return registry.get(code);
}

export function listRecordTypes(species?: Species): RecordTypeDef[] {
  const all = [...registry.values()];
  return species ? all.filter((d) => d.species.includes(species)) : all;
}

export function payloadSchemasByCode(): Record<string, ZodType> {
  return Object.fromEntries([...registry.values()].map((d) => [d.code, d.payloadSchema]));
}

/** Test only. */
export function _resetRegistry(): void {
  registry.clear();
}
```

- [x] **Step 5: 實作表單共用元件**

`src/components/form/formUtils.ts`:
```ts
import type { RecordForm } from "@/record-types/types";

export function toNumberOrUndefined(v: unknown): number | undefined {
  if (v === "" || v === null || v === undefined) return undefined;
  const n = Number(v);
  return Number.isNaN(n) ? undefined : n;
}

export function toIntOrUndefined(v: unknown): number | undefined {
  const n = toNumberOrUndefined(v);
  return n === undefined ? undefined : Math.trunc(n);
}

export function roundTo1(v: unknown): number | undefined {
  const n = toNumberOrUndefined(v);
  return n === undefined ? undefined : Math.round(n * 10) / 10;
}

export function emptyToUndefined(v: unknown): unknown {
  return typeof v === "string" && v.trim() === "" ? undefined : v;
}

export function payloadError(form: RecordForm, key: string): string | undefined {
  return form.getFieldState(`payload.${key}`, form.formState).error?.message;
}
```

`src/components/form/Field.tsx`:
```tsx
import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";

interface FieldProps {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}

export function Field({ label, htmlFor, error, hint, children }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="text-sm font-semibold text-foreground">
        {label}
      </Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
```

`src/components/form/ChoiceChips.tsx`:
```tsx
interface ChoiceChipsProps<T extends string> {
  options: { value: T; label: string }[];
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  ariaLabel: string;
  /** Tapping the selected chip again clears the value. */
  allowClear?: boolean;
}

export function ChoiceChips<T extends string>({ options, value, onChange, ariaLabel, allowClear = false }: ChoiceChipsProps<T>) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="flex flex-wrap gap-2">
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(selected && allowClear ? undefined : opt.value)}
            className={`min-h-11 cursor-pointer rounded-pill border px-4 text-sm font-semibold transition-colors ${
              selected
                ? "border-primary bg-primary-soft text-primary-foreground"
                : "border-border bg-card text-foreground active:bg-muted"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
```

`src/components/form/ScalePicker.tsx`:
```tsx
interface ScalePickerProps {
  min: number;
  max: number;
  value: number | undefined;
  onChange: (value: number) => void;
  ariaLabel: string;
  /** Optional text under the grid, e.g. the 1–3 / 4–6 / 7–10 itch bands. */
  labels?: { from: number; to: number; text: string }[];
}

export function ScalePicker({ min, max, value, onChange, ariaLabel, labels }: ScalePickerProps) {
  const values = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  const band = value === undefined ? undefined : labels?.find((l) => value >= l.from && value <= l.to);
  return (
    <div>
      <div role="radiogroup" aria-label={ariaLabel} className="grid grid-cols-5 gap-2">
        {values.map((v) => {
          const selected = v === value;
          return (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={String(v)}
              onClick={() => onChange(v)}
              className={`h-11 cursor-pointer rounded-control border font-heading text-base transition-colors ${
                selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card active:bg-muted"
              }`}
            >
              {v}
            </button>
          );
        })}
      </div>
      {band && <p className="mt-2 text-sm text-muted-foreground">{band.text}</p>}
    </div>
  );
}
```

`src/components/CategoryDot.tsx`:
```tsx
import { CATEGORY_CLASS, type Category } from "@/record-types";

export function CategoryDot({ category, size = 8 }: { category: Category; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 rounded-pill ${CATEGORY_CLASS[category].dot}`}
      style={{ width: size, height: size }}
    />
  );
}
```

- [x] **Step 6: 實作 note 與 weight**

`src/record-types/note.tsx`:
```tsx
import { StickyNote } from "lucide-react";
import { z } from "zod";
import type { RecordTypeDef } from "./types";

const schema = z.object({});
type NotePayload = z.infer<typeof schema>;

export const noteType: RecordTypeDef<NotePayload> = {
  code: "note",
  label: "備註",
  icon: StickyNote,
  category: "activity",
  species: ["dog", "cat"],
  noteRequired: true,
  payloadSchema: schema,
  defaultPayload: {},
  Form: null,
  summary: (r) => (r.note ?? "").slice(0, 40),
};
```

`src/record-types/weight.tsx`:
```tsx
import { Scale } from "lucide-react";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { payloadError, roundTo1 } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import type { RecordFormProps, RecordTypeDef } from "./types";

const schema = z.object({
  kg: z.number({ error: "請填體重" }).min(0.1, "最少 0.1 kg").max(120, "最多 120 kg"),
});
export type WeightPayload = z.infer<typeof schema>;

function WeightForm({ form }: RecordFormProps) {
  return (
    <Field label="體重(kg)" htmlFor="weight-kg" error={payloadError(form, "kg")} hint="到小數點後一位">
      <Input
        id="weight-kg"
        type="number"
        inputMode="decimal"
        step="0.1"
        min="0.1"
        max="120"
        className="h-12 text-base"
        {...form.register("payload.kg", { setValueAs: roundTo1 })}
      />
    </Field>
  );
}

export const weightType: RecordTypeDef<WeightPayload> = {
  code: "weight",
  label: "體重",
  icon: Scale,
  category: "health",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { kg: 1 },
  formDefaults: { kg: undefined },
  Form: WeightForm,
  summary: (r) => `${(r.payload as WeightPayload).kg} kg`,
};
```

`src/record-types/index.ts`(本任務版本,之後每加一型就補一行):
```ts
import { registerRecordType } from "./registry";
import type { RecordTypeDef } from "./types";
import { noteType } from "./note";
import { weightType } from "./weight";

export { getRecordType, listRecordTypes, payloadSchemasByCode } from "./registry";
export type { Category, RecordFormProps, RecordFormValues, RecordTypeDef } from "./types";
export { CATEGORY_CLASS, CATEGORY_LABEL } from "./types";

// Registration order == display order in pickers and settings.
([weightType, noteType] as RecordTypeDef[]).forEach(registerRecordType);
```

- [x] **Step 7: 執行,確認通過**

```powershell
npm run test
npm run typecheck
```
Expected: registry 4、weight 2、formUtils 3 全過;typecheck 無錯。若 `form.register("payload.kg")` 型別報錯(`Path<RecordFormValues>` 不接受樣板字串),把 `RecordFormValues.payload` 改為 `Record<string, any>` 並在該行加 `// eslint-disable-next-line @typescript-eslint/no-explicit-any` 註解,其他不變。

- [x] **Step 8: Commit**

```powershell
git add -A
git commit -m "feat: add record type registry, shared form controls, note and weight types"
```

---

### Task 3: feeding、water、medication

**Files:**
- Create: `src/record-types/feeding.tsx`, `src/record-types/feeding.test.ts`
- Create: `src/record-types/water.tsx`, `src/record-types/water.test.ts`
- Create: `src/record-types/medication.tsx`, `src/record-types/medication.test.ts`
- Modify: `src/record-types/index.ts`

**Interfaces:**
- Consumes:`RecordTypeDef`、`RecordFormProps`、`Field`、`ChoiceChips`、`formUtils`(Task 2);shadcn `Input`;react-hook-form `Controller`。
- Produces:`feedingType`、`waterType`、`medicationType`(codes `feeding` / `water` / `medication`),已登記。

- [x] **Step 1: 寫失敗測試**

`src/record-types/feeding.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { feedingType } from "@/record-types/feeding";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "feeding", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "" };
}

describe("feeding type", () => {
  it("requires food, amount optional and positive", () => {
    expect(feedingType.payloadSchema.safeParse({ food: "飼料" }).success).toBe(true);
    expect(feedingType.payloadSchema.safeParse({ food: "飼料", amount: 80, unit: "g" }).success).toBe(true);
    expect(feedingType.payloadSchema.safeParse({ food: "" }).success).toBe(false);
    expect(feedingType.payloadSchema.safeParse({ food: "飼料", amount: 0 }).success).toBe(false);
    expect(feedingType.payloadSchema.safeParse({ food: "飼料", unit: "kg" }).success).toBe(false);
  });

  it("summarises food with optional amount", () => {
    expect(feedingType.summary(rec({ food: "飼料" }))).toBe("飼料");
    expect(feedingType.summary(rec({ food: "飼料", amount: 80, unit: "g" }))).toBe("飼料 80g");
    expect(feedingType.summary(rec({ food: "罐頭", amount: 1, unit: "份" }))).toBe("罐頭 1份");
  });
});
```

`src/record-types/water.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { waterType } from "@/record-types/water";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "water", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "" };
}

describe("water type", () => {
  it("accepts integer ml in 1..5000", () => {
    expect(waterType.payloadSchema.safeParse({ amountMl: 150 }).success).toBe(true);
    expect(waterType.payloadSchema.safeParse({ amountMl: 0 }).success).toBe(false);
    expect(waterType.payloadSchema.safeParse({ amountMl: 12.5 }).success).toBe(false);
    expect(waterType.payloadSchema.safeParse({ amountMl: 5001 }).success).toBe(false);
  });

  it("summarises as ml", () => {
    expect(waterType.summary(rec({ amountMl: 150 }))).toBe("150 ml");
  });
});
```

`src/record-types/medication.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { medicationType } from "@/record-types/medication";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "medication", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "" };
}

describe("medication type", () => {
  it("requires name; dose positive; route limited", () => {
    expect(medicationType.payloadSchema.safeParse({ name: "心絲蟲藥" }).success).toBe(true);
    expect(medicationType.payloadSchema.safeParse({ name: "抗生素", dose: 0.5, unit: "顆", route: "口服" }).success).toBe(true);
    expect(medicationType.payloadSchema.safeParse({ name: "" }).success).toBe(false);
    expect(medicationType.payloadSchema.safeParse({ name: "x", dose: -1 }).success).toBe(false);
    expect(medicationType.payloadSchema.safeParse({ name: "x", route: "吸入" }).success).toBe(false);
  });

  it("summarises name with optional dose", () => {
    expect(medicationType.summary(rec({ name: "心絲蟲藥" }))).toBe("心絲蟲藥");
    expect(medicationType.summary(rec({ name: "抗生素", dose: 0.5, unit: "顆" }))).toBe("抗生素 0.5顆");
  });
});
```

- [x] **Step 2: 執行,確認失敗**

```powershell
npm run test
```
Expected: FAIL,找不到三個模組。

- [x] **Step 3: 實作三個模組**

`src/record-types/feeding.tsx`:
```tsx
import { Utensils } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { payloadError, toNumberOrUndefined } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import type { RecordFormProps, RecordTypeDef } from "./types";

const UNITS = ["g", "ml", "份"] as const;

const schema = z.object({
  food: z.string().trim().min(1, "請填食物").max(60, "最多 60 字"),
  amount: z.number({ error: "請填數字" }).positive("要大於 0").optional(),
  unit: z.enum(UNITS).optional(),
});
export type FeedingPayload = z.infer<typeof schema>;

function FeedingForm({ form }: RecordFormProps) {
  return (
    <>
      <Field label="食物" htmlFor="feeding-food" error={payloadError(form, "food")}>
        <Input id="feeding-food" className="h-12 text-base" placeholder="飼料、罐頭、零食…" {...form.register("payload.food")} />
      </Field>
      <div className="grid grid-cols-[1fr_auto] items-end gap-3">
        <Field label="份量(可留空)" htmlFor="feeding-amount" error={payloadError(form, "amount")}>
          <Input
            id="feeding-amount"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            className="h-12 text-base"
            {...form.register("payload.amount", { setValueAs: toNumberOrUndefined })}
          />
        </Field>
        <Controller
          control={form.control}
          name="payload.unit"
          render={({ field }) => (
            <ChoiceChips
              ariaLabel="單位"
              options={UNITS.map((u) => ({ value: u, label: u }))}
              value={field.value as (typeof UNITS)[number] | undefined}
              onChange={field.onChange}
            />
          )}
        />
      </div>
    </>
  );
}

export const feedingType: RecordTypeDef<FeedingPayload> = {
  code: "feeding",
  label: "食物",
  icon: Utensils,
  category: "feeding",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { food: "飼料", unit: "g" },
  Form: FeedingForm,
  summary: (r) => {
    const p = r.payload as FeedingPayload;
    return p.amount ? `${p.food} ${p.amount}${p.unit ?? ""}` : p.food;
  },
};
```

`src/record-types/water.tsx`:
```tsx
import { GlassWater } from "lucide-react";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { payloadError, toIntOrUndefined } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import type { RecordFormProps, RecordTypeDef } from "./types";

const PRESETS = [50, 100, 200, 300];

const schema = z.object({
  amountMl: z.int({ error: "請填整數毫升" }).min(1, "最少 1 ml").max(5000, "最多 5000 ml"),
});
export type WaterPayload = z.infer<typeof schema>;

function WaterForm({ form }: RecordFormProps) {
  return (
    <Field label="飲水量(ml)" htmlFor="water-ml" error={payloadError(form, "amountMl")}>
      <Input
        id="water-ml"
        type="number"
        inputMode="numeric"
        min="1"
        max="5000"
        step="1"
        className="h-12 text-base"
        {...form.register("payload.amountMl", { setValueAs: toIntOrUndefined })}
      />
      <div className="mt-2 flex gap-2">
        {PRESETS.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => form.setValue("payload.amountMl", v, { shouldValidate: true, shouldDirty: true })}
            className="min-h-11 flex-1 cursor-pointer rounded-pill border border-border bg-card text-sm font-semibold transition-colors active:bg-muted"
          >
            {v}
          </button>
        ))}
      </div>
    </Field>
  );
}

export const waterType: RecordTypeDef<WaterPayload> = {
  code: "water",
  label: "飲水",
  icon: GlassWater,
  category: "feeding",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { amountMl: 100 },
  Form: WaterForm,
  summary: (r) => `${(r.payload as WaterPayload).amountMl} ml`,
};
```

`src/record-types/medication.tsx`:
```tsx
import { Pill } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { emptyToUndefined, payloadError, toNumberOrUndefined } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import type { RecordFormProps, RecordTypeDef } from "./types";

const ROUTES = ["口服", "外用", "注射"] as const;

const schema = z.object({
  name: z.string().trim().min(1, "請填藥名").max(60, "最多 60 字"),
  dose: z.number({ error: "請填數字" }).positive("要大於 0").optional(),
  unit: z.string().trim().max(10, "最多 10 字").optional(),
  route: z.enum(ROUTES).optional(),
});
export type MedicationPayload = z.infer<typeof schema>;

function MedicationForm({ form }: RecordFormProps) {
  return (
    <>
      <Field label="藥名" htmlFor="med-name" error={payloadError(form, "name")}>
        <Input id="med-name" className="h-12 text-base" {...form.register("payload.name")} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="劑量(可留空)" htmlFor="med-dose" error={payloadError(form, "dose")}>
          <Input
            id="med-dose"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            className="h-12 text-base"
            {...form.register("payload.dose", { setValueAs: toNumberOrUndefined })}
          />
        </Field>
        <Field label="單位" htmlFor="med-unit" error={payloadError(form, "unit")}>
          <Input id="med-unit" className="h-12 text-base" placeholder="顆、ml、滴" {...form.register("payload.unit", { setValueAs: emptyToUndefined })} />
        </Field>
      </div>
      <Field label="途徑">
        <Controller
          control={form.control}
          name="payload.route"
          render={({ field }) => (
            <ChoiceChips
              ariaLabel="途徑"
              allowClear
              options={ROUTES.map((r) => ({ value: r, label: r }))}
              value={field.value as (typeof ROUTES)[number] | undefined}
              onChange={field.onChange}
            />
          )}
        />
      </Field>
    </>
  );
}

export const medicationType: RecordTypeDef<MedicationPayload> = {
  code: "medication",
  label: "用藥",
  icon: Pill,
  category: "medical",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { name: "藥物" },
  formDefaults: { name: "" },
  Form: MedicationForm,
  summary: (r) => {
    const p = r.payload as MedicationPayload;
    return p.dose ? `${p.name} ${p.dose}${p.unit ?? ""}` : p.name;
  },
};
```

- [x] **Step 4: 登記**

`src/record-types/index.ts` 改為:
```ts
import { registerRecordType } from "./registry";
import type { RecordTypeDef } from "./types";
import { feedingType } from "./feeding";
import { waterType } from "./water";
import { weightType } from "./weight";
import { medicationType } from "./medication";
import { noteType } from "./note";

export { getRecordType, listRecordTypes, payloadSchemasByCode } from "./registry";
export type { Category, RecordFormProps, RecordFormValues, RecordTypeDef } from "./types";
export { CATEGORY_CLASS, CATEGORY_LABEL } from "./types";

// Registration order == display order in pickers and settings.
([feedingType, waterType, weightType, medicationType, noteType] as RecordTypeDef[]).forEach(registerRecordType);
```

- [x] **Step 5: 執行,確認通過**

```powershell
npm run test
npm run typecheck
```
Expected: feeding 2、water 2、medication 2 通過;typecheck 無錯。

- [x] **Step 6: Commit**

```powershell
git add -A
git commit -m "feat: add feeding, water and medication record types"
```

---

### Task 4: poop、pee、litter_clean

**Files:**
- Create: `src/record-types/poop.tsx`, `src/record-types/poop.test.ts`
- Create: `src/record-types/pee.tsx`, `src/record-types/pee.test.ts`
- Create: `src/record-types/litterClean.tsx`, `src/record-types/litterClean.test.ts`
- Modify: `src/record-types/index.ts`

**Interfaces:**
- Consumes:`RecordTypeDef`、`Field`、`ChoiceChips`、`ScalePicker`、`formUtils`(Task 2);shadcn `Input`、`Switch`;`Controller`。
- Produces:`poopType`、`peeType`、`litterCleanType`(codes `poop` / `pee` / `litter_clean`);`PEE_FREQUENCY_LABEL: Record<"normal"|"more"|"less", string>`。

- [x] **Step 1: 寫失敗測試**

`src/record-types/poop.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { poopType } from "@/record-types/poop";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "poop", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "" };
}

describe("poop type", () => {
  it("validates consistency 1..7 and abnormal flag", () => {
    expect(poopType.payloadSchema.safeParse({ consistency: 4, abnormal: false }).success).toBe(true);
    expect(poopType.payloadSchema.safeParse({ consistency: 7, abnormal: true, color: "黑" }).success).toBe(true);
    expect(poopType.payloadSchema.safeParse({ consistency: 0, abnormal: false }).success).toBe(false);
    expect(poopType.payloadSchema.safeParse({ consistency: 8, abnormal: false }).success).toBe(false);
    expect(poopType.payloadSchema.safeParse({ consistency: 4 }).success).toBe(false);
  });

  it("summarises consistency and abnormal marker", () => {
    expect(poopType.summary(rec({ consistency: 4, abnormal: false }))).toBe("硬度 4/7");
    expect(poopType.summary(rec({ consistency: 6, abnormal: true }))).toBe("硬度 6/7 · 異常");
  });
});
```

`src/record-types/pee.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { peeType } from "@/record-types/pee";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "pee", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "" };
}

describe("pee type", () => {
  it("validates frequency enum", () => {
    expect(peeType.payloadSchema.safeParse({ frequency: "normal" }).success).toBe(true);
    expect(peeType.payloadSchema.safeParse({ frequency: "more", color: "深黃" }).success).toBe(true);
    expect(peeType.payloadSchema.safeParse({ frequency: "lots" }).success).toBe(false);
  });

  it("summarises in Chinese", () => {
    expect(peeType.summary(rec({ frequency: "normal" }))).toBe("頻率正常");
    expect(peeType.summary(rec({ frequency: "less", color: "深黃" }))).toBe("頻率偏少 · 深黃");
  });
});
```

`src/record-types/litterClean.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { litterCleanType } from "@/record-types/litterClean";

describe("litter_clean type", () => {
  it("is cat only with an empty payload", () => {
    expect(litterCleanType.species).toEqual(["cat"]);
    expect(litterCleanType.payloadSchema.safeParse({}).success).toBe(true);
    expect(litterCleanType.Form).toBeNull();
  });

  it("summarises as done", () => {
    const r: PetRecord = { id: "r", petId: "p", type: "litter_clean", occurredAt: "", photoIds: [], payload: {}, source: "manual", createdAt: "", updatedAt: "" };
    expect(litterCleanType.summary(r)).toBe("已清理");
  });
});
```

- [x] **Step 2: 執行,確認失敗**

```powershell
npm run test
```
Expected: FAIL,找不到三個模組。

- [x] **Step 3: 實作**

`src/record-types/poop.tsx`:
```tsx
import { Toilet } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { ScalePicker } from "@/components/form/ScalePicker";
import { emptyToUndefined, payloadError } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { RecordFormProps, RecordTypeDef } from "./types";

const schema = z.object({
  consistency: z.int({ error: "請選硬度" }).min(1).max(7),
  color: z.string().trim().max(20, "最多 20 字").optional(),
  abnormal: z.boolean(),
});
export type PoopPayload = z.infer<typeof schema>;

const CONSISTENCY_BANDS = [
  { from: 1, to: 2, text: "1–2:偏硬、顆粒狀" },
  { from: 3, to: 4, text: "3–4:成形、正常" },
  { from: 5, to: 7, text: "5–7:偏軟到水狀" },
];

function PoopForm({ form }: RecordFormProps) {
  return (
    <>
      <Field label="硬度(1 硬 – 7 水)" error={payloadError(form, "consistency")}>
        <Controller
          control={form.control}
          name="payload.consistency"
          render={({ field }) => (
            <ScalePicker min={1} max={7} ariaLabel="硬度" labels={CONSISTENCY_BANDS} value={field.value as number | undefined} onChange={field.onChange} />
          )}
        />
      </Field>
      <Field label="顏色(可留空)" htmlFor="poop-color" error={payloadError(form, "color")}>
        <Input id="poop-color" className="h-12 text-base" placeholder="褐、黑、帶血…" {...form.register("payload.color", { setValueAs: emptyToUndefined })} />
      </Field>
      <Controller
        control={form.control}
        name="payload.abnormal"
        render={({ field }) => (
          <label className="flex min-h-11 cursor-pointer items-center justify-between rounded-control bg-muted px-4">
            <span className="text-sm font-semibold">有異常(帶血、黏液、寄生蟲…)</span>
            <Switch checked={Boolean(field.value)} onCheckedChange={field.onChange} aria-label="有異常" />
          </label>
        )}
      />
    </>
  );
}

export const poopType: RecordTypeDef<PoopPayload> = {
  code: "poop",
  label: "大便",
  icon: Toilet,
  category: "health",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { consistency: 4, abnormal: false },
  Form: PoopForm,
  summary: (r) => {
    const p = r.payload as PoopPayload;
    return `硬度 ${p.consistency}/7${p.abnormal ? " · 異常" : ""}`;
  },
};
```

`src/record-types/pee.tsx`:
```tsx
import { Droplet } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { emptyToUndefined, payloadError } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import type { RecordFormProps, RecordTypeDef } from "./types";

const FREQ = ["normal", "more", "less"] as const;
export const PEE_FREQUENCY_LABEL: Record<(typeof FREQ)[number], string> = { normal: "正常", more: "偏多", less: "偏少" };

const schema = z.object({
  frequency: z.enum(FREQ, { error: "請選頻率" }),
  color: z.string().trim().max(20, "最多 20 字").optional(),
});
export type PeePayload = z.infer<typeof schema>;

function PeeForm({ form }: RecordFormProps) {
  return (
    <>
      <Field label="頻率" error={payloadError(form, "frequency")}>
        <Controller
          control={form.control}
          name="payload.frequency"
          render={({ field }) => (
            <ChoiceChips
              ariaLabel="頻率"
              options={FREQ.map((f) => ({ value: f, label: PEE_FREQUENCY_LABEL[f] }))}
              value={field.value as (typeof FREQ)[number] | undefined}
              onChange={field.onChange}
            />
          )}
        />
      </Field>
      <Field label="顏色(可留空)" htmlFor="pee-color" error={payloadError(form, "color")}>
        <Input id="pee-color" className="h-12 text-base" placeholder="淡黃、深黃、帶血…" {...form.register("payload.color", { setValueAs: emptyToUndefined })} />
      </Field>
    </>
  );
}

export const peeType: RecordTypeDef<PeePayload> = {
  code: "pee",
  label: "尿尿",
  icon: Droplet,
  category: "health",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { frequency: "normal" },
  Form: PeeForm,
  summary: (r) => {
    const p = r.payload as PeePayload;
    return `頻率${PEE_FREQUENCY_LABEL[p.frequency]}${p.color ? ` · ${p.color}` : ""}`;
  },
};
```

`src/record-types/litterClean.tsx`:
```tsx
import { Shovel } from "lucide-react";
import { z } from "zod";
import type { RecordTypeDef } from "./types";

const schema = z.object({});
type LitterCleanPayload = z.infer<typeof schema>;

export const litterCleanType: RecordTypeDef<LitterCleanPayload> = {
  code: "litter_clean",
  label: "清貓砂",
  icon: Shovel,
  category: "grooming",
  species: ["cat"],
  payloadSchema: schema,
  defaultPayload: {},
  Form: null,
  summary: () => "已清理",
};
```

- [x] **Step 4: 登記**

`src/record-types/index.ts` 改為:
```ts
import { registerRecordType } from "./registry";
import type { RecordTypeDef } from "./types";
import { feedingType } from "./feeding";
import { waterType } from "./water";
import { weightType } from "./weight";
import { poopType } from "./poop";
import { peeType } from "./pee";
import { litterCleanType } from "./litterClean";
import { medicationType } from "./medication";
import { noteType } from "./note";

export { getRecordType, listRecordTypes, payloadSchemasByCode } from "./registry";
export type { Category, RecordFormProps, RecordFormValues, RecordTypeDef } from "./types";
export { CATEGORY_CLASS, CATEGORY_LABEL } from "./types";

// Registration order == display order in pickers and settings.
([feedingType, waterType, weightType, poopType, peeType, litterCleanType, medicationType, noteType] as RecordTypeDef[]).forEach(registerRecordType);
```

- [x] **Step 5: 執行,確認通過**

```powershell
npm run test
npm run typecheck
```
Expected: poop 2、pee 2、litter_clean 2 通過;typecheck 無錯。

- [x] **Step 6: Commit**

```powershell
git add -A
git commit -m "feat: add poop, pee and litter_clean record types"
```

---

### Task 5: skin(搔癢量表、部位清單、症狀、免責文字)

**Files:**
- Create: `src/record-types/skinCodes.ts`, `src/record-types/skinCodes.test.ts`
- Create: `src/record-types/skin.tsx`, `src/record-types/skin.test.ts`
- Create: `src/components/form/ToggleChips.tsx`(多選膠囊)
- Modify: `src/record-types/index.ts`

**Interfaces:**
- Consumes:`RecordTypeDef`、`Field`、`ScalePicker`、`payloadError`(Task 2)。
- Produces:
  - `BODY_PART_GROUPS: { label: string; parts: { code: string; label: string }[] }[]`(四組,共 26 個代碼)
  - `ALL_BODY_PART_CODES: string[]`、`bodyPartLabel(code): string`(未知代碼回傳原代碼)
  - `SKIN_SYMPTOMS: { code: string; label: string }[]`(7 個)、`symptomLabel(code)`
  - `ITCH_BANDS: { from: number; to: number; text: string }[]`
  - `MEDICAL_DISCLAIMER: string`(全 App 共用的免責文字)
  - `<ToggleChips options value onChange ariaLabel />`(`value: string[]`)
  - `skinType`(code `skin`)

- [x] **Step 1: 寫失敗測試**

`src/record-types/skinCodes.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { ALL_BODY_PART_CODES, BODY_PART_GROUPS, ITCH_BANDS, MEDICAL_DISCLAIMER, SKIN_SYMPTOMS, bodyPartLabel, symptomLabel } from "@/record-types/skinCodes";

describe("skin codes", () => {
  it("has 26 unique body part codes in four groups", () => {
    expect(BODY_PART_GROUPS).toHaveLength(4);
    expect(ALL_BODY_PART_CODES).toHaveLength(26);
    expect(new Set(ALL_BODY_PART_CODES).size).toBe(26);
    expect(ALL_BODY_PART_CODES.filter((c) => c.startsWith("paw_"))).toHaveLength(12);
    expect(ALL_BODY_PART_CODES).toContain("paw_rh_web_outer");
  });

  it("labels known codes and falls back to the code", () => {
    expect(bodyPartLabel("ear_l")).toBe("左耳");
    expect(bodyPartLabel("paw_lf_web_inner")).toBe("左前腳趾縫(內)");
    expect(bodyPartLabel("tail")).toBe("tail");
    expect(symptomLabel("hair_loss")).toBe("掉毛");
    expect(SKIN_SYMPTOMS).toHaveLength(7);
  });

  it("itch bands cover 1..10 and are marked as non-medical", () => {
    for (let v = 1; v <= 10; v++) expect(ITCH_BANDS.some((b) => v >= b.from && v <= b.to)).toBe(true);
    for (const b of ITCH_BANDS) expect(b.text).toContain("非醫療建議");
    expect(MEDICAL_DISCLAIMER).toBe("本 App 的量表與紀錄僅供飼主觀察與與獸醫溝通,不構成醫療建議。");
  });
});
```

`src/record-types/skin.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { skinType } from "@/record-types/skin";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "skin", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "" };
}

describe("skin type", () => {
  it("validates itch 1..10 and string arrays", () => {
    expect(skinType.payloadSchema.safeParse({ itchLevel: 5, bodyParts: ["ear_l"], symptoms: [] }).success).toBe(true);
    expect(skinType.payloadSchema.safeParse({ itchLevel: 0, bodyParts: [], symptoms: [] }).success).toBe(false);
    expect(skinType.payloadSchema.safeParse({ itchLevel: 11, bodyParts: [], symptoms: [] }).success).toBe(false);
    expect(skinType.payloadSchema.safeParse({ itchLevel: 5, bodyParts: "ear_l", symptoms: [] }).success).toBe(false);
  });

  it("summarises itch and part count", () => {
    expect(skinType.summary(rec({ itchLevel: 3, bodyParts: [], symptoms: [] }))).toBe("搔癢 3/10");
    expect(skinType.summary(rec({ itchLevel: 7, bodyParts: ["ear_l", "belly"], symptoms: ["redness"] }))).toBe("搔癢 7/10 · 2 個部位");
  });
});
```

- [x] **Step 2: 執行,確認失敗**

```powershell
npm run test
```
Expected: FAIL,找不到 `@/record-types/skinCodes`、`@/record-types/skin`。

- [x] **Step 3: 實作代碼表**

`src/record-types/skinCodes.ts`:
```ts
export const MEDICAL_DISCLAIMER = "本 App 的量表與紀錄僅供飼主觀察與與獸醫溝通,不構成醫療建議。";

export const ITCH_BANDS = [
  { from: 1, to: 3, text: "1–3:偶爾抓,不影響作息(非醫療建議)" },
  { from: 4, to: 6, text: "4–6:每天多次抓或舔,會被打斷(非醫療建議)" },
  { from: 7, to: 10, text: "7–10:持續抓到破皮或無法安靜(非醫療建議)" },
];

interface Part {
  code: string;
  label: string;
}

const PAWS = [
  { code: "lf", label: "左前腳" },
  { code: "rf", label: "右前腳" },
  { code: "lh", label: "左後腳" },
  { code: "rh", label: "右後腳" },
];
const WEBS = [
  { code: "inner", label: "內" },
  { code: "mid", label: "中" },
  { code: "outer", label: "外" },
];

export const BODY_PART_GROUPS: { label: string; parts: Part[] }[] = [
  {
    label: "頭頸",
    parts: [
      { code: "head", label: "頭" },
      { code: "muzzle", label: "口鼻" },
      { code: "ear_l", label: "左耳" },
      { code: "ear_r", label: "右耳" },
      { code: "neck", label: "頸" },
    ],
  },
  {
    label: "軀幹",
    parts: [
      { code: "chest", label: "胸" },
      { code: "back", label: "背" },
      { code: "flank_l", label: "左側腹" },
      { code: "flank_r", label: "右側腹" },
      { code: "belly", label: "肚子" },
      { code: "groin", label: "鼠蹊" },
      { code: "tail_base", label: "尾根" },
    ],
  },
  {
    label: "腋下",
    parts: [
      { code: "armpit_l", label: "左腋下" },
      { code: "armpit_r", label: "右腋下" },
    ],
  },
  {
    label: "趾縫",
    parts: PAWS.flatMap((paw) => WEBS.map((web) => ({ code: `paw_${paw.code}_web_${web.code}`, label: `${paw.label}趾縫(${web.label})` }))),
  },
];

export const ALL_BODY_PART_CODES: string[] = BODY_PART_GROUPS.flatMap((g) => g.parts.map((p) => p.code));

const partLabelByCode = new Map(BODY_PART_GROUPS.flatMap((g) => g.parts.map((p) => [p.code, p.label] as const)));

export function bodyPartLabel(code: string): string {
  return partLabelByCode.get(code) ?? code;
}

export const SKIN_SYMPTOMS: Part[] = [
  { code: "redness", label: "紅腫" },
  { code: "hair_loss", label: "掉毛" },
  { code: "scab", label: "結痂" },
  { code: "dandruff", label: "皮屑" },
  { code: "odor", label: "異味" },
  { code: "swelling", label: "腫脹" },
  { code: "wound", label: "傷口" },
];

const symptomLabelByCode = new Map(SKIN_SYMPTOMS.map((s) => [s.code, s.label] as const));

export function symptomLabel(code: string): string {
  return symptomLabelByCode.get(code) ?? code;
}
```

- [x] **Step 4: 實作 ToggleChips 與 skin 模組**

`src/components/form/ToggleChips.tsx`:
```tsx
interface ToggleChipsProps {
  options: { value: string; label: string }[];
  value: string[];
  onChange: (value: string[]) => void;
  ariaLabel: string;
}

export function ToggleChips({ options, value, onChange, ariaLabel }: ToggleChipsProps) {
  function toggle(v: string) {
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  }
  return (
    <div role="group" aria-label={ariaLabel} className="flex flex-wrap gap-2">
      {options.map((opt) => {
        const on = value.includes(opt.value);
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(opt.value)}
            className={`min-h-11 cursor-pointer rounded-pill border px-4 text-sm font-semibold transition-colors ${
              on ? "border-primary bg-primary-soft text-primary-foreground" : "border-border bg-card text-foreground active:bg-muted"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
```

`src/record-types/skin.tsx`:
```tsx
import { Hand, TriangleAlert } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { ScalePicker } from "@/components/form/ScalePicker";
import { ToggleChips } from "@/components/form/ToggleChips";
import { payloadError } from "@/components/form/formUtils";
import { BODY_PART_GROUPS, ITCH_BANDS, MEDICAL_DISCLAIMER, SKIN_SYMPTOMS } from "./skinCodes";
import type { RecordFormProps, RecordTypeDef } from "./types";

const schema = z.object({
  itchLevel: z.int({ error: "請選搔癢程度" }).min(1).max(10),
  bodyParts: z.array(z.string()),
  symptoms: z.array(z.string()),
});
export type SkinPayload = z.infer<typeof schema>;

export function Disclaimer() {
  return (
    <p role="note" className="flex items-start gap-2 rounded-control bg-muted px-3 py-2 text-xs text-muted-foreground">
      <TriangleAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
      {MEDICAL_DISCLAIMER}
    </p>
  );
}

function SkinForm({ form }: RecordFormProps) {
  return (
    <>
      <Disclaimer />
      <Field label="搔癢程度(1 輕 – 10 重)" error={payloadError(form, "itchLevel")}>
        <Controller
          control={form.control}
          name="payload.itchLevel"
          render={({ field }) => (
            <ScalePicker min={1} max={10} ariaLabel="搔癢程度" labels={ITCH_BANDS} value={field.value as number | undefined} onChange={field.onChange} />
          )}
        />
      </Field>
      <Controller
        control={form.control}
        name="payload.bodyParts"
        render={({ field }) => (
          <div className="space-y-3">
            {BODY_PART_GROUPS.map((group) => (
              <Field key={group.label} label={`部位 · ${group.label}`}>
                <ToggleChips
                  ariaLabel={`部位 ${group.label}`}
                  options={group.parts.map((p) => ({ value: p.code, label: p.label }))}
                  value={(field.value as string[] | undefined) ?? []}
                  onChange={field.onChange}
                />
              </Field>
            ))}
          </div>
        )}
      />
      <Field label="症狀">
        <Controller
          control={form.control}
          name="payload.symptoms"
          render={({ field }) => (
            <ToggleChips
              ariaLabel="症狀"
              options={SKIN_SYMPTOMS.map((s) => ({ value: s.code, label: s.label }))}
              value={(field.value as string[] | undefined) ?? []}
              onChange={field.onChange}
            />
          )}
        />
      </Field>
    </>
  );
}

export const skinType: RecordTypeDef<SkinPayload> = {
  code: "skin",
  label: "皮膚",
  icon: Hand,
  category: "health",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { itchLevel: 1, bodyParts: [], symptoms: [] },
  formDefaults: { itchLevel: undefined },
  Form: SkinForm,
  summary: (r) => {
    const p = r.payload as SkinPayload;
    const parts = p.bodyParts.length ? ` · ${p.bodyParts.length} 個部位` : "";
    return `搔癢 ${p.itchLevel}/10${parts}`;
  },
};
```

- [x] **Step 5: 登記**

`src/record-types/index.ts` 改為:
```ts
import { registerRecordType } from "./registry";
import type { RecordTypeDef } from "./types";
import { feedingType } from "./feeding";
import { waterType } from "./water";
import { weightType } from "./weight";
import { poopType } from "./poop";
import { peeType } from "./pee";
import { litterCleanType } from "./litterClean";
import { medicationType } from "./medication";
import { skinType } from "./skin";
import { noteType } from "./note";

export { getRecordType, listRecordTypes, payloadSchemasByCode } from "./registry";
export type { Category, RecordFormProps, RecordFormValues, RecordTypeDef } from "./types";
export { CATEGORY_CLASS, CATEGORY_LABEL } from "./types";

// Registration order == display order in pickers and settings.
([feedingType, waterType, weightType, poopType, peeType, litterCleanType, medicationType, skinType, noteType] as RecordTypeDef[]).forEach(registerRecordType);
```

- [x] **Step 6: 執行,確認通過**

```powershell
npm run test
npm run typecheck
```
Expected: skinCodes 3、skin 2 通過;typecheck 無錯。

- [x] **Step 7: Commit**

```powershell
git add -A
git commit -m "feat: add skin record type with itch scale, body parts and disclaimer"
```

---

### Task 6: outing、vet_visit,註冊表定案(11 型)

**Files:**
- Create: `src/record-types/outing.tsx`, `src/record-types/outing.test.ts`
- Create: `src/record-types/vetVisit.tsx`, `src/record-types/vetVisit.test.ts`
- Create: `src/record-types/index.test.ts`
- Modify: `src/record-types/index.ts`(最終版)
- Modify: `src/domain/time.ts`, `src/domain/time.test.ts`(加 `durationText`)

**Interfaces:**
- Consumes:`RecordTypeDef`、`Field`、`ChoiceChips`、`formUtils`;shadcn `Input`、`Textarea`。
- Produces:
  - `durationText(startIso: string, endIso: string): string`(`"45 分鐘"`、`"1 小時 20 分"`、`"1 小時"`;負值或 0 回 `""`)
  - `ACTIVITY_PRESETS: { value: string; label: string }[]`、`activityLabel(code): string`
  - `outingType`(code `outing`,`hasDuration: true`,`species: ["dog"]`)、`vetVisitType`(code `vet_visit`)
  - `@/record-types` 登記順序(= 選單順序):`feeding, water, weight, poop, pee, litter_clean, medication, skin, outing, vet_visit, note`

- [x] **Step 1: 寫失敗測試**

`src/domain/time.test.ts` 的 `describe("time")` 內追加(import 加上 `durationText`):
```ts
  it("durationText formats minutes and hours", () => {
    expect(durationText("2026-09-17T01:00:00.000Z", "2026-09-17T01:45:00.000Z")).toBe("45 分鐘");
    expect(durationText("2026-09-17T01:00:00.000Z", "2026-09-17T02:20:00.000Z")).toBe("1 小時 20 分");
    expect(durationText("2026-09-17T01:00:00.000Z", "2026-09-17T02:00:00.000Z")).toBe("1 小時");
    expect(durationText("2026-09-17T01:00:00.000Z", "2026-09-17T00:59:00.000Z")).toBe("");
  });
```

`src/record-types/outing.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { activityLabel, outingType } from "@/record-types/outing";

function rec(payload: Record<string, unknown>, endedAt?: string): PetRecord {
  return { id: "r", petId: "p", type: "outing", occurredAt: "2026-09-17T01:00:00.000Z", endedAt, photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "" };
}

describe("outing type", () => {
  it("accepts presets and custom activity, optional non-negative distance", () => {
    expect(outingType.payloadSchema.safeParse({ activity: "walk" }).success).toBe(true);
    expect(outingType.payloadSchema.safeParse({ activity: "看海", distanceM: 1200 }).success).toBe(true);
    expect(outingType.payloadSchema.safeParse({ activity: "" }).success).toBe(false);
    expect(outingType.payloadSchema.safeParse({ activity: "walk", distanceM: -1 }).success).toBe(false);
  });

  it("is dog by default and has duration", () => {
    expect(outingType.species).toEqual(["dog"]);
    expect(outingType.hasDuration).toBe(true);
  });

  it("summarises label, duration and distance", () => {
    expect(activityLabel("walk")).toBe("散步");
    expect(activityLabel("看海")).toBe("看海");
    expect(outingType.summary(rec({ activity: "walk" }))).toBe("散步");
    expect(outingType.summary(rec({ activity: "walk" }, "2026-09-17T01:45:00.000Z"))).toBe("散步 · 45 分鐘");
    expect(outingType.summary(rec({ activity: "hike", distanceM: 3500 }, "2026-09-17T03:00:00.000Z"))).toBe("爬山 · 2 小時 · 3.5 km");
  });
});
```

`src/record-types/vetVisit.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { vetVisitType } from "@/record-types/vetVisit";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "vet_visit", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "" };
}

describe("vet_visit type", () => {
  it("requires clinic and reason; cost is a non-negative integer", () => {
    expect(vetVisitType.payloadSchema.safeParse({ clinic: "康寧", reason: "皮膚紅腫" }).success).toBe(true);
    expect(vetVisitType.payloadSchema.safeParse({ clinic: "康寧", reason: "回診", diagnosis: "過敏", cost: 1200 }).success).toBe(true);
    expect(vetVisitType.payloadSchema.safeParse({ clinic: "", reason: "回診" }).success).toBe(false);
    expect(vetVisitType.payloadSchema.safeParse({ clinic: "康寧", reason: "回診", cost: 12.5 }).success).toBe(false);
  });

  it("summarises clinic and reason", () => {
    expect(vetVisitType.summary(rec({ clinic: "康寧", reason: "皮膚紅腫" }))).toBe("康寧:皮膚紅腫");
  });
});
```

`src/record-types/index.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { getRecordType, listRecordTypes } from "@/record-types";

describe("record type index", () => {
  it("registers the 11 M1 types in display order", () => {
    expect(listRecordTypes().map((d) => d.code)).toEqual([
      "feeding", "water", "weight", "poop", "pee", "litter_clean", "medication", "skin", "outing", "vet_visit", "note",
    ]);
  });

  it("filters by species", () => {
    const cat = listRecordTypes("cat").map((d) => d.code);
    const dog = listRecordTypes("dog").map((d) => d.code);
    expect(cat).toContain("litter_clean");
    expect(cat).not.toContain("outing");
    expect(dog).toContain("outing");
    expect(dog).not.toContain("litter_clean");
  });

  it("every type has a valid defaultPayload (after formDefaults are ignored)", () => {
    for (const d of listRecordTypes()) {
      expect(d.payloadSchema.safeParse(d.defaultPayload).success, d.code).toBe(true);
    }
    expect(getRecordType("note")?.noteRequired).toBe(true);
  });
});
```

- [x] **Step 2: 執行,確認失敗**

```powershell
npm run test
```
Expected: FAIL,找不到 `durationText`、`@/record-types/outing`、`@/record-types/vetVisit`;index.test 的順序斷言失敗。

- [x] **Step 3: 實作 durationText**

在 `src/domain/time.ts` 末尾加:
```ts
/** "45 分鐘" / "1 小時 20 分" / "1 小時"; empty string when end is not after start. */
export function durationText(startIso: string, endIso: string): string {
  const minutes = Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60_000);
  if (minutes <= 0) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} 分鐘`;
  return m === 0 ? `${h} 小時` : `${h} 小時 ${m} 分`;
}
```

- [x] **Step 4: 實作兩個模組**

`src/record-types/outing.tsx`:
```tsx
import { Footprints } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { payloadError, toIntOrUndefined } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import { durationText } from "@/domain/time";
import type { RecordFormProps, RecordTypeDef } from "./types";

export const ACTIVITY_PRESETS = [
  { value: "walk", label: "散步" },
  { value: "swim", label: "游泳" },
  { value: "hike", label: "爬山" },
  { value: "restaurant", label: "餐廳" },
  { value: "camp", label: "露營" },
];

export function activityLabel(code: string): string {
  return ACTIVITY_PRESETS.find((p) => p.value === code)?.label ?? code;
}

const schema = z.object({
  activity: z.string().trim().min(1, "請選或填活動").max(20, "最多 20 字"),
  distanceM: z.int({ error: "請填整數公尺" }).min(0, "不可為負").optional(),
});
export type OutingPayload = z.infer<typeof schema>;

function OutingForm({ form }: RecordFormProps) {
  const activity = form.watch("payload.activity") as string | undefined;
  const isPreset = ACTIVITY_PRESETS.some((p) => p.value === activity);
  return (
    <>
      <Field label="活動" error={payloadError(form, "activity")}>
        <Controller
          control={form.control}
          name="payload.activity"
          render={({ field }) => (
            <ChoiceChips
              ariaLabel="活動"
              options={ACTIVITY_PRESETS}
              value={isPreset ? (field.value as string) : undefined}
              onChange={(v) => field.onChange(v ?? "")}
            />
          )}
        />
        <Input
          aria-label="自訂活動"
          placeholder="或自己填,例如:看海"
          className="mt-2 h-12 text-base"
          value={isPreset ? "" : (activity ?? "")}
          onChange={(e) => form.setValue("payload.activity", e.target.value, { shouldDirty: true, shouldValidate: true })}
        />
      </Field>
      <Field label="距離(公尺,可留空)" htmlFor="outing-distance" error={payloadError(form, "distanceM")}>
        <Input
          id="outing-distance"
          type="number"
          inputMode="numeric"
          min="0"
          step="1"
          className="h-12 text-base"
          {...form.register("payload.distanceM", { setValueAs: toIntOrUndefined })}
        />
      </Field>
    </>
  );
}

export const outingType: RecordTypeDef<OutingPayload> = {
  code: "outing",
  label: "出去玩",
  icon: Footprints,
  category: "activity",
  species: ["dog"],
  hasDuration: true,
  payloadSchema: schema,
  defaultPayload: { activity: "walk" },
  Form: OutingForm,
  summary: (r) => {
    const p = r.payload as OutingPayload;
    const parts = [activityLabel(p.activity)];
    if (r.endedAt) {
      const d = durationText(r.occurredAt, r.endedAt);
      if (d) parts.push(d);
    }
    if (p.distanceM !== undefined && p.distanceM > 0) parts.push(`${(p.distanceM / 1000).toFixed(1)} km`);
    return parts.join(" · ");
  },
};
```

`src/record-types/vetVisit.tsx`:
```tsx
import { Stethoscope } from "lucide-react";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { emptyToUndefined, payloadError, toIntOrUndefined } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { RecordFormProps, RecordTypeDef } from "./types";

const schema = z.object({
  clinic: z.string().trim().min(1, "請填醫院").max(60, "最多 60 字"),
  reason: z.string().trim().min(1, "請填原因").max(120, "最多 120 字"),
  diagnosis: z.string().trim().max(300, "最多 300 字").optional(),
  // M4 will derive an expense from cost; M1 only stores it.
  cost: z.int({ error: "請填整數金額" }).min(0, "不可為負").optional(),
});
export type VetVisitPayload = z.infer<typeof schema>;

function VetVisitForm({ form }: RecordFormProps) {
  return (
    <>
      <Field label="醫院" htmlFor="vet-clinic" error={payloadError(form, "clinic")}>
        <Input id="vet-clinic" className="h-12 text-base" {...form.register("payload.clinic")} />
      </Field>
      <Field label="原因" htmlFor="vet-reason" error={payloadError(form, "reason")}>
        <Input id="vet-reason" className="h-12 text-base" placeholder="回診、皮膚紅腫、年度健檢…" {...form.register("payload.reason")} />
      </Field>
      <Field label="診斷 / 醫囑(可留空)" htmlFor="vet-diagnosis" error={payloadError(form, "diagnosis")}>
        <Textarea id="vet-diagnosis" rows={3} className="text-base" {...form.register("payload.diagnosis", { setValueAs: emptyToUndefined })} />
      </Field>
      <Field label="費用(元,可留空)" htmlFor="vet-cost" error={payloadError(form, "cost")}>
        <Input
          id="vet-cost"
          type="number"
          inputMode="numeric"
          min="0"
          step="1"
          className="h-12 text-base"
          {...form.register("payload.cost", { setValueAs: toIntOrUndefined })}
        />
      </Field>
    </>
  );
}

export const vetVisitType: RecordTypeDef<VetVisitPayload> = {
  code: "vet_visit",
  label: "就醫",
  icon: Stethoscope,
  category: "medical",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { clinic: "動物醫院", reason: "就診" },
  formDefaults: { clinic: "", reason: "" },
  Form: VetVisitForm,
  summary: (r) => {
    const p = r.payload as VetVisitPayload;
    return `${p.clinic}:${p.reason}`;
  },
};
```

- [x] **Step 5: index.ts 最終版**

`src/record-types/index.ts`:
```ts
import { registerRecordType } from "./registry";
import type { RecordTypeDef } from "./types";
import { feedingType } from "./feeding";
import { waterType } from "./water";
import { weightType } from "./weight";
import { poopType } from "./poop";
import { peeType } from "./pee";
import { litterCleanType } from "./litterClean";
import { medicationType } from "./medication";
import { skinType } from "./skin";
import { outingType } from "./outing";
import { vetVisitType } from "./vetVisit";
import { noteType } from "./note";

export { getRecordType, listRecordTypes, payloadSchemasByCode } from "./registry";
export type { Category, RecordFormProps, RecordFormValues, RecordTypeDef } from "./types";
export { CATEGORY_CLASS, CATEGORY_LABEL } from "./types";

// Registration order == display order in pickers and settings.
([
  feedingType,
  waterType,
  weightType,
  poopType,
  peeType,
  litterCleanType,
  medicationType,
  skinType,
  outingType,
  vetVisitType,
  noteType,
] as RecordTypeDef[]).forEach(registerRecordType);
```

- [x] **Step 6: 執行,確認通過**

```powershell
npm run test
npm run typecheck
```
Expected: time 8、outing 3、vetVisit 2、index 3 通過;typecheck 無錯。

- [x] **Step 7: Commit**

```powershell
git add -A
git commit -m "feat: add outing and vet_visit types and finalize the 11-type registry"
```

---

### Task 7: 照片管線(拍照 / 選圖、壓縮、縮圖、檢視)

**Files:**
- Create: `src/platform/camera.ts`
- Create: `src/platform/imageCompress.ts`, `src/platform/imageCompress.test.ts`
- Create: `src/hooks/usePhotoUrl.ts`, `src/hooks/usePhotoCapture.ts`
- Create: `src/components/PhotoThumb.tsx`, `src/components/PhotoViewer.tsx`, `src/components/PhotoPicker.tsx`

**Interfaces:**
- Consumes:`photoRepo`(Task 1);shadcn `Dialog`、`Button`;`sonner` 的 `toast`。
- Produces:
  - `pickImage(source: "camera" | "library"): Promise<File | null>`(取消回 `null`)
  - `PHOTO_LIMITS = { maxSizeMB: 0.3, maxWidthOrHeight: 1600, fileType: "image/jpeg" }`
  - `compressToJpeg(file: File, deps?): Promise<{ blob: Blob; width: number; height: number }>`
  - `readImageSize(blob): Promise<{ width; height }>`
  - `usePhotoUrl(photoId?: string): string | undefined`(object URL,自動 revoke)
  - `usePhotoCapture(): { busy: boolean; capture(source: "camera" | "library"): Promise<string | null> }` — 選圖 → 壓縮 → 寫入 `photos` 表,回新照片 id;取消或失敗回 `null`(失敗時已 `toast.error`)。PhotoPicker 與 PetFormPage 都用它,不各自複製流程。
  - `<PhotoThumb photoId size? alt? onClick? />`
  - `<PhotoViewer photoId onClose />`(`photoId` 為 `undefined` 時不顯示)
  - `<PhotoPicker value: string[] onChange(ids) max? />` — **只呼叫 `onChange`,不刪資料庫裡的照片**;新增的照片已寫入 `photos` 表,由使用它的畫面在「取消 / 儲存」時決定要刪哪些(見 Task 8、9)。

- [x] **Step 1: 寫失敗測試**

`src/platform/imageCompress.test.ts`:
```ts
import { describe, expect, it, vi } from "vitest";
import { PHOTO_LIMITS, compressToJpeg } from "@/platform/imageCompress";

describe("compressToJpeg", () => {
  it("passes the size limits to the compressor and returns dimensions", async () => {
    const input = new File([new Uint8Array(10)], "a.heic", { type: "image/heic" });
    const out = new Blob([new Uint8Array(4)], { type: "image/jpeg" });
    const compress = vi.fn(async () => out);
    const measure = vi.fn(async () => ({ width: 1600, height: 1200 }));

    const result = await compressToJpeg(input, { compress, measure });

    expect(compress).toHaveBeenCalledWith(input, { maxSizeMB: 0.3, maxWidthOrHeight: 1600, fileType: "image/jpeg", useWebWorker: true });
    expect(measure).toHaveBeenCalledWith(out);
    expect(result).toEqual({ blob: out, width: 1600, height: 1200 });
    expect(PHOTO_LIMITS.maxSizeMB).toBe(0.3);
  });

  it("rejects when the compressor fails", async () => {
    const input = new File([new Uint8Array(10)], "a.jpg", { type: "image/jpeg" });
    await expect(compressToJpeg(input, { compress: async () => { throw new Error("boom"); }, measure: async () => ({ width: 1, height: 1 }) })).rejects.toThrow("boom");
  });
});
```

- [x] **Step 2: 執行,確認失敗**

```powershell
npm run test
```
Expected: FAIL,找不到 `@/platform/imageCompress`。

- [x] **Step 3: 實作 platform**

`src/platform/imageCompress.ts`:
```ts
import imageCompression from "browser-image-compression";

export const PHOTO_LIMITS = { maxSizeMB: 0.3, maxWidthOrHeight: 1600, fileType: "image/jpeg" } as const;

export interface CompressedImage {
  blob: Blob;
  width: number;
  height: number;
}

type CompressOptions = { maxSizeMB: number; maxWidthOrHeight: number; fileType: string; useWebWorker: boolean };
type Compressor = (file: File, options: CompressOptions) => Promise<Blob>;
type Measurer = (blob: Blob) => Promise<{ width: number; height: number }>;

export async function readImageSize(blob: Blob): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(blob);
  try {
    return { width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}

const defaultCompressor: Compressor = (file, options) => imageCompression(file, options);

/** Compress any picked image to JPEG, long edge <= 1600px, <= 0.3 MB. deps are for tests. */
export async function compressToJpeg(file: File, deps: { compress?: Compressor; measure?: Measurer } = {}): Promise<CompressedImage> {
  const compress = deps.compress ?? defaultCompressor;
  const measure = deps.measure ?? readImageSize;
  const blob = await compress(file, { ...PHOTO_LIMITS, useWebWorker: true });
  const { width, height } = await measure(blob);
  return { blob, width, height };
}
```

`src/platform/camera.ts`:
```ts
/**
 * Open the iOS photo picker (library) or camera via a hidden <input type="file">.
 * Must be called inside a user gesture handler. Resolves null when the user cancels.
 */
export function pickImage(source: "camera" | "library"): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    if (source === "camera") input.capture = "environment";
    input.style.display = "none";
    let settled = false;
    const finish = (file: File | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(file);
    };
    input.addEventListener("change", () => finish(input.files?.[0] ?? null));
    input.addEventListener("cancel", () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}
```

- [x] **Step 4: 實作 hook 與元件**

`src/hooks/usePhotoUrl.ts`:
```ts
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { photoRepo } from "@/data/repos/photoRepo";

/** Object URL for a stored photo; revoked automatically when the id changes or the component unmounts. */
export function usePhotoUrl(photoId: string | undefined): string | undefined {
  const photo = useLiveQuery(() => (photoId ? photoRepo.get(photoId) : Promise.resolve(undefined)), [photoId]);
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    if (!photo) {
      setUrl(undefined);
      return;
    }
    const objectUrl = URL.createObjectURL(photo.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [photo]);

  return url;
}
```

`src/components/PhotoThumb.tsx`:
```tsx
import { Image } from "lucide-react";
import { usePhotoUrl } from "@/hooks/usePhotoUrl";

interface PhotoThumbProps {
  photoId: string;
  size?: number;
  alt?: string;
  onClick?: () => void;
}

export function PhotoThumb({ photoId, size = 64, alt = "照片", onClick }: PhotoThumbProps) {
  const url = usePhotoUrl(photoId);
  const content = url ? (
    <img src={url} alt={alt} width={size} height={size} className="size-full object-cover" />
  ) : (
    <Image size={20} aria-hidden="true" className="text-muted-foreground" />
  );
  const cls = "flex shrink-0 items-center justify-center overflow-hidden rounded-control bg-muted";
  if (!onClick) {
    return (
      <div className={cls} style={{ width: size, height: size }}>
        {content}
      </div>
    );
  }
  return (
    <button type="button" aria-label="查看照片" onClick={onClick} className={`${cls} cursor-pointer`} style={{ width: size, height: size }}>
      {content}
    </button>
  );
}
```

`src/components/PhotoViewer.tsx`:
```tsx
import { X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { usePhotoUrl } from "@/hooks/usePhotoUrl";

interface PhotoViewerProps {
  photoId: string | undefined;
  onClose: () => void;
}

export function PhotoViewer({ photoId, onClose }: PhotoViewerProps) {
  const url = usePhotoUrl(photoId);
  return (
    <Dialog open={Boolean(photoId)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false} className="max-w-none border-0 bg-black/95 p-0 sm:max-w-none">
        <DialogTitle className="sr-only">照片</DialogTitle>
        {url && <img src={url} alt="照片" className="max-h-[90dvh] w-full object-contain" />}
        <button
          type="button"
          aria-label="關閉"
          onClick={onClose}
          className="absolute right-3 top-[calc(env(safe-area-inset-top)+12px)] flex size-11 cursor-pointer items-center justify-center rounded-pill bg-black/50 text-white"
        >
          <X size={22} />
        </button>
      </DialogContent>
    </Dialog>
  );
}
```
若 shadcn 產生的 `DialogContent` 沒有 `showCloseButton` prop(舊版樣板),移除該屬性並保留自訂關閉鈕即可(會多一個內建 × 也不影響功能)。

`src/hooks/usePhotoCapture.ts`:
```ts
import { useState } from "react";
import { toast } from "sonner";
import { photoRepo } from "@/data/repos/photoRepo";
import { pickImage } from "@/platform/camera";
import { compressToJpeg } from "@/platform/imageCompress";

/** Pick -> compress -> store. Resolves to the new photo id, or null when cancelled or failed. */
export function usePhotoCapture() {
  const [busy, setBusy] = useState(false);

  async function capture(source: "camera" | "library"): Promise<string | null> {
    const file = await pickImage(source);
    if (!file) return null;
    setBusy(true);
    try {
      const { blob, width, height } = await compressToJpeg(file);
      const photo = await photoRepo.add(blob, width, height);
      return photo.id;
    } catch (err) {
      console.error(err);
      toast.error("照片處理失敗,請再試一次");
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { busy, capture };
}
```

`src/components/PhotoPicker.tsx`:
```tsx
import { Camera, Images, LoaderCircle, X } from "lucide-react";
import { useState } from "react";
import { PhotoThumb } from "@/components/PhotoThumb";
import { PhotoViewer } from "@/components/PhotoViewer";
import { usePhotoCapture } from "@/hooks/usePhotoCapture";

interface PhotoPickerProps {
  value: string[];
  onChange: (ids: string[]) => void;
  max?: number;
}

export function PhotoPicker({ value, onChange, max = 4 }: PhotoPickerProps) {
  const { busy, capture } = usePhotoCapture();
  const [viewing, setViewing] = useState<string>();
  const full = value.length >= max;

  async function add(source: "camera" | "library") {
    const id = await capture(source);
    if (id) onChange([...value, id]);
  }

  const btn = "flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-control border border-border bg-card text-sm font-semibold transition-colors active:bg-muted disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <button type="button" className={btn} disabled={busy || full} onClick={() => add("camera")}>
          {busy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <Camera size={18} aria-hidden="true" />}
          拍照
        </button>
        <button type="button" className={btn} disabled={busy || full} onClick={() => add("library")}>
          <Images size={18} aria-hidden="true" />
          相簿
        </button>
      </div>
      {value.length > 0 && (
        <ul className="flex gap-2 overflow-x-auto py-1">
          {value.map((id) => (
            <li key={id} className="relative shrink-0">
              <PhotoThumb photoId={id} size={72} onClick={() => setViewing(id)} />
              <button
                type="button"
                aria-label="移除照片"
                onClick={() => onChange(value.filter((x) => x !== id))}
                className="absolute -right-3 -top-3 flex size-11 cursor-pointer items-center justify-center"
              >
                <span className="flex size-6 items-center justify-center rounded-pill bg-foreground text-background shadow-card">
                  <X size={14} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">最多 {max} 張,存前會壓縮到長邊 1600px。</p>
      <PhotoViewer photoId={viewing} onClose={() => setViewing(undefined)} />
    </div>
  );
}
```

- [x] **Step 5: 執行,確認通過**

```powershell
npm run test
npm run typecheck
npm run build
```
Expected: imageCompress 2 通過;typecheck、build 無錯(`browser-image-compression` 的 worker 由 Vite 內嵌,build 不需額外設定)。

- [x] **Step 6: Commit**

```powershell
git add -A
git commit -m "feat: add photo pipeline with camera picker, jpeg compression and thumbnails"
```

---

### Task 8: 寵物(domain/pet、hooks、寵物清單與表單、切換列、目前寵物)

**Files:**
- Create: `src/domain/pet.ts`, `src/domain/pet.test.ts`
- Create: `src/hooks/usePets.ts`
- Create: `src/components/PetAvatar.tsx`, `src/components/PetSwitcher.tsx`, `src/components/ConfirmDialog.tsx`
- Create: `src/pages/more/petForm.ts`, `src/pages/more/petForm.test.ts`
- Create: `src/pages/more/PetsPage.tsx`, `src/pages/more/PetFormPage.tsx`
- Modify: `src/pages/MorePage.tsx`, `src/app/router.tsx`, `src/app/AppShell.tsx`(Step 10 加 `Toaster`)
- Create: `tests/e2e/pets.spec.ts`

**Interfaces:**
- Consumes:`petRepo`、`photoRepo`、`settingsRepo` + `SETTING_KEYS.currentPetId`(Task 1 / M0)、`fromDayKey`(Task 1)、`pickImage`、`compressToJpeg`、`usePhotoUrl`(Task 7)、`ChoiceChips`、`Field`、`formUtils`(Task 2)。
- Produces:
  - `ALL_PETS = "all"`、`SPECIES_LABEL`、`SEX_LABEL`
  - `ageText(birthday: string | undefined, today: Date): string | null`
  - `daysSince(dateKey: string, today: Date): number`
  - `daysUntilAnniversary(dateKey: string, today: Date): number`(0 = 今天)
  - `resolveSelection(pets: Pet[], stored: string | null): string`(回 pet id、`ALL_PETS` 或 `""`)
  - `defaultQuickTypes(species: Species): string[]`
  - `usePets(): Pet[] | undefined`
  - `useCurrentPet(): { pets: Pet[]; selection: string; pet: Pet | null; loading: boolean; select(id: string): Promise<void> }`
  - `<PetAvatar pet size? />`、`<PetSwitcher pets selection onSelect />`
  - `<ConfirmDialog open onOpenChange title description? confirmLabel? destructive? onConfirm />`
  - `petFormSchema`、`PetFormValues`、`EMPTY_PET_FORM`、`toFormValues(pet)`、`toPetInput(values, photoId)`
  - 路由:`/more/pets`、`/more/pets/new`、`/more/pets/:petId`

- [x] **Step 1: 寫失敗測試(domain)**

`src/domain/pet.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { Pet } from "@/data/types";
import { ALL_PETS, ageText, daysSince, daysUntilAnniversary, defaultQuickTypes, resolveSelection } from "@/domain/pet";

const today = new Date(2026, 8, 17); // 2026-09-17 local

function pet(id: string): Pet {
  return { id, name: id, species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: "", updatedAt: "" };
}

describe("pet domain", () => {
  it("ageText in days, months, years", () => {
    expect(ageText(undefined, today)).toBeNull();
    expect(ageText("2026-09-05", today)).toBe("12 天");
    expect(ageText("2026-04-01", today)).toBe("5 個月");
    expect(ageText("2024-09-17", today)).toBe("2 歲");
    expect(ageText("2024-06-01", today)).toBe("2 歲 3 個月");
    expect(ageText("2027-01-01", today)).toBeNull();
  });

  it("daysSince counts calendar days", () => {
    expect(daysSince("2026-09-17", today)).toBe(0);
    expect(daysSince("2026-09-10", today)).toBe(7);
  });

  it("daysUntilAnniversary rolls to next year", () => {
    expect(daysUntilAnniversary("2020-09-17", today)).toBe(0);
    expect(daysUntilAnniversary("2020-09-20", today)).toBe(3);
    expect(daysUntilAnniversary("2020-09-16", today)).toBe(364);
  });

  it("resolveSelection falls back sensibly", () => {
    const pets = [pet("a"), pet("b")];
    expect(resolveSelection(pets, "b")).toBe("b");
    expect(resolveSelection(pets, ALL_PETS)).toBe(ALL_PETS);
    expect(resolveSelection([pet("a")], ALL_PETS)).toBe("a");
    expect(resolveSelection(pets, "gone")).toBe("a");
    expect(resolveSelection(pets, null)).toBe("a");
    expect(resolveSelection([], null)).toBe("");
  });

  it("defaultQuickTypes differ by species", () => {
    expect(defaultQuickTypes("dog")).toEqual(["feeding", "water", "poop", "pee", "outing"]);
    expect(defaultQuickTypes("cat")).toEqual(["feeding", "water", "litter_clean", "poop", "pee"]);
  });
});
```

`src/pages/more/petForm.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { Pet } from "@/data/types";
import { EMPTY_PET_FORM, petFormSchema, toFormValues, toPetInput } from "@/pages/more/petForm";

describe("pet form mapping", () => {
  it("maps a minimal form to a NewPet without empty strings", () => {
    const input = toPetInput({ ...EMPTY_PET_FORM, name: "小黑", species: "dog", sex: "male" }, undefined);
    expect(input).toEqual({ name: "小黑", species: "dog", sex: "male", neutered: false, chipHistory: [], anniversaries: [] });
  });

  it("maps chip, mother, anniversaries and photo", () => {
    const input = toPetInput(
      {
        ...EMPTY_PET_FORM,
        name: "咪咪",
        species: "cat",
        birthday: "2024-05-01",
        chipNumber: "900123",
        chipBrand: "AVID",
        motherBreed: "米克斯",
        motherBirthYear: 2020,
        anniversaries: [{ id: "a1", name: "結紮日", date: "2025-03-03", remind: true }],
        chipHistory: [{ date: "2024-06-01", event: "植入", note: "" }],
      },
      "photo-1",
    );
    expect(input.photoId).toBe("photo-1");
    expect(input.chip).toEqual({ number: "900123", brand: "AVID" });
    expect(input.mother).toEqual({ breed: "米克斯", birthYear: 2020 });
    expect(input.anniversaries).toEqual([{ id: "a1", name: "結紮日", icon: "Cake", date: "2025-03-03", remind: true }]);
    expect(input.chipHistory).toEqual([{ date: "2024-06-01", event: "植入" }]);
  });

  it("round-trips a pet through the form", () => {
    const pet: Pet = {
      id: "p", name: "小黑", species: "dog", sex: "female", breed: "柴犬", birthday: "2020-01-02", homecomingDate: "2020-03-04", neutered: true,
      chip: { number: "1", registeredAt: "2020-04-05" }, mother: { litterNo: 3 },
      anniversaries: [{ id: "a", name: "x", icon: "Cake", date: "2021-01-01", remind: false }], chipHistory: [],
      createdAt: "", updatedAt: "",
    };
    const values = toFormValues(pet);
    expect(petFormSchema.safeParse(values).success).toBe(true);
    expect(toPetInput(values, pet.photoId)).toEqual({
      name: "小黑", species: "dog", sex: "female", breed: "柴犬", birthday: "2020-01-02", homecomingDate: "2020-03-04", neutered: true,
      chip: { number: "1", registeredAt: "2020-04-05" }, mother: { litterNo: 3 },
      anniversaries: pet.anniversaries, chipHistory: [],
    });
  });

  it("schema rejects an empty name and a bad date", () => {
    expect(petFormSchema.safeParse({ ...EMPTY_PET_FORM, name: "" }).success).toBe(false);
    expect(petFormSchema.safeParse({ ...EMPTY_PET_FORM, name: "a", birthday: "2020/01/01" }).success).toBe(false);
  });
});
```

- [x] **Step 2: 寫失敗的 e2e**

`tests/e2e/pets.spec.ts`:
```ts
import { expect, test } from "@playwright/test";

test("create, view and archive a pet", async ({ page }) => {
  await page.goto("/more");
  await page.getByRole("link", { name: "寵物" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "寵物" })).toBeVisible();

  await page.getByRole("link", { name: "新增寵物" }).first().click();
  await page.getByLabel("名字").fill("咪咪");
  await page.getByRole("radio", { name: "貓" }).click();
  await page.getByLabel("生日").fill("2024-05-01");
  await page.getByRole("button", { name: "儲存" }).click();

  await expect(page).toHaveURL(/\/more\/pets$/);
  const row = page.getByRole("link", { name: /咪咪/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText("貓");

  await row.click();
  await expect(page.getByRole("heading", { level: 1, name: "咪咪" })).toBeVisible();
  await page.getByRole("button", { name: "封存這隻寵物" }).click();
  await page.getByRole("button", { name: "確定封存" }).click();

  await expect(page).toHaveURL(/\/more\/pets$/);
  await expect(page.getByRole("heading", { name: "已封存" })).toBeVisible();
  await expect(page.getByText("咪咪")).toBeVisible();
});

test("validation blocks an empty name", async ({ page }) => {
  await page.goto("/more/pets/new");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("alert")).toContainText("請填名字");
  await expect(page).toHaveURL(/\/more\/pets\/new$/);
});
```

- [x] **Step 3: 執行,確認失敗**

```powershell
npm run test
npm run test:e2e
```
Expected: 單元測試找不到 `@/domain/pet`、`@/pages/more/petForm`;e2e 找不到連結「寵物」。

- [x] **Step 4: 實作 domain/pet.ts**

`src/domain/pet.ts`:
```ts
import { differenceInCalendarDays, differenceInMonths, differenceInYears } from "date-fns";
import type { Pet, Sex, Species } from "@/data/types";
import { fromDayKey } from "./time";

export const ALL_PETS = "all";

export const SPECIES_LABEL: Record<Species, string> = { dog: "狗", cat: "貓" };
export const SEX_LABEL: Record<Sex, string> = { male: "公", female: "母", unknown: "未知" };

/** "12 天" / "5 個月" / "2 歲" / "2 歲 3 個月"; null when unknown or in the future. */
export function ageText(birthday: string | undefined, today: Date): string | null {
  if (!birthday) return null;
  const born = fromDayKey(birthday);
  if (born > today) return null;
  const years = differenceInYears(today, born);
  const months = differenceInMonths(today, born) - years * 12;
  if (years === 0 && months === 0) return `${differenceInCalendarDays(today, born)} 天`;
  if (years === 0) return `${months} 個月`;
  return months === 0 ? `${years} 歲` : `${years} 歲 ${months} 個月`;
}

export function daysSince(dateKey: string, today: Date): number {
  return differenceInCalendarDays(today, fromDayKey(dateKey));
}

/** Days until the next month/day occurrence of dateKey. Feb 29 counts as Mar 1 in non-leap years. */
export function daysUntilAnniversary(dateKey: string, today: Date): number {
  const d = fromDayKey(dateKey);
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let next = new Date(today.getFullYear(), d.getMonth(), d.getDate());
  if (next < todayStart) next = new Date(today.getFullYear() + 1, d.getMonth(), d.getDate());
  return differenceInCalendarDays(next, todayStart);
}

/** Which pet the UI should show: the stored choice if still valid, else the first active pet. */
export function resolveSelection(pets: Pet[], stored: string | null): string {
  if (stored === ALL_PETS && pets.length > 1) return ALL_PETS;
  if (stored && pets.some((p) => p.id === stored)) return stored;
  return pets[0]?.id ?? "";
}

export function defaultQuickTypes(species: Species): string[] {
  return species === "cat" ? ["feeding", "water", "litter_clean", "poop", "pee"] : ["feeding", "water", "poop", "pee", "outing"];
}
```

- [x] **Step 5: 實作 petForm.ts**

`src/pages/more/petForm.ts`:
```ts
import { z } from "zod";
import type { NewPet, Pet } from "@/data/types";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayOrEmpty = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "日期格式錯誤");
const optText = (max: number) => z.string().trim().max(max, `最多 ${max} 字`);

export const petFormSchema = z.object({
  name: z.string().trim().min(1, "請填名字").max(30, "最多 30 字"),
  species: z.enum(["dog", "cat"]),
  sex: z.enum(["male", "female", "unknown"]),
  breed: optText(40),
  birthday: dayOrEmpty,
  homecomingDate: dayOrEmpty,
  neutered: z.boolean(),
  chipNumber: optText(30),
  chipBrand: optText(30),
  chipRegisteredAt: dayOrEmpty,
  chipRegisteredBy: optText(40),
  motherChipNumber: optText(30),
  motherBreed: optText(40),
  motherBirthYear: z.int().min(1990).max(2100).optional(),
  motherLitterNo: z.int().min(1).max(30).optional(),
  anniversaries: z.array(
    z.object({
      id: z.string(),
      name: z.string().trim().min(1, "請填名稱").max(20, "最多 20 字"),
      date: z.string().regex(DAY, "請選日期"),
      remind: z.boolean(),
    }),
  ),
  chipHistory: z.array(
    z.object({
      date: z.string().regex(DAY, "請選日期"),
      event: z.string().trim().min(1, "請填事件").max(40, "最多 40 字"),
      note: optText(80),
    }),
  ),
});
export type PetFormValues = z.infer<typeof petFormSchema>;

export const EMPTY_PET_FORM: PetFormValues = {
  name: "",
  species: "dog",
  sex: "unknown",
  breed: "",
  birthday: "",
  homecomingDate: "",
  neutered: false,
  chipNumber: "",
  chipBrand: "",
  chipRegisteredAt: "",
  chipRegisteredBy: "",
  motherChipNumber: "",
  motherBreed: "",
  motherBirthYear: undefined,
  motherLitterNo: undefined,
  anniversaries: [],
  chipHistory: [],
};

const blank = (s: string | undefined): string | undefined => (s ? s : undefined);

/** Drop keys whose value is undefined so nothing but real data is stored. */
function compact<T extends object>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

export function toFormValues(pet: Pet): PetFormValues {
  return {
    name: pet.name,
    species: pet.species,
    sex: pet.sex,
    breed: pet.breed ?? "",
    birthday: pet.birthday ?? "",
    homecomingDate: pet.homecomingDate ?? "",
    neutered: pet.neutered ?? false,
    chipNumber: pet.chip?.number ?? "",
    chipBrand: pet.chip?.brand ?? "",
    chipRegisteredAt: pet.chip?.registeredAt ?? "",
    chipRegisteredBy: pet.chip?.registeredBy ?? "",
    motherChipNumber: pet.mother?.chipNumber ?? "",
    motherBreed: pet.mother?.breed ?? "",
    motherBirthYear: pet.mother?.birthYear,
    motherLitterNo: pet.mother?.litterNo,
    anniversaries: pet.anniversaries.map((a) => ({ id: a.id, name: a.name, date: a.date, remind: a.remind })),
    chipHistory: pet.chipHistory.map((h) => ({ date: h.date, event: h.event, note: h.note ?? "" })),
  };
}

export function toPetInput(v: PetFormValues, photoId: string | undefined): NewPet {
  const chip = v.chipNumber
    ? compact({ number: v.chipNumber, brand: blank(v.chipBrand), registeredAt: blank(v.chipRegisteredAt), registeredBy: blank(v.chipRegisteredBy) })
    : undefined;
  const motherFields = compact({ chipNumber: blank(v.motherChipNumber), breed: blank(v.motherBreed), birthYear: v.motherBirthYear, litterNo: v.motherLitterNo });
  const mother = Object.keys(motherFields).length > 0 ? motherFields : undefined;
  return compact({
    name: v.name,
    species: v.species,
    sex: v.sex,
    breed: blank(v.breed),
    birthday: blank(v.birthday),
    homecomingDate: blank(v.homecomingDate),
    neutered: v.neutered,
    photoId,
    chip,
    mother,
    // M1 has no icon picker; every custom anniversary uses the cake icon.
    anniversaries: v.anniversaries.map((a) => ({ id: a.id, name: a.name, icon: "Cake", date: a.date, remind: a.remind })),
    chipHistory: v.chipHistory.map((h) => compact({ date: h.date, event: h.event, note: blank(h.note) })),
  });
}
```

- [x] **Step 6: 執行單元測試,確認通過**

```powershell
npm run test
```
Expected: pet 5、petForm 4 通過。

- [x] **Step 7: hooks 與共用元件**

`src/hooks/usePets.ts`:
```ts
import { useLiveQuery } from "dexie-react-hooks";
import { petRepo } from "@/data/repos/petRepo";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import type { Pet } from "@/data/types";
import { ALL_PETS, resolveSelection } from "@/domain/pet";

export function usePets(): Pet[] | undefined {
  return useLiveQuery(() => petRepo.listActive(), []);
}

export interface CurrentPet {
  pets: Pet[];
  /** A pet id, ALL_PETS, or "" when there are no pets. */
  selection: string;
  /** null in "all" mode or when there are no pets. */
  pet: Pet | null;
  loading: boolean;
  select: (id: string) => Promise<void>;
}

export function useCurrentPet(): CurrentPet {
  const pets = usePets();
  const stored = useLiveQuery(() => settingsRepo.get<string | null>(SETTING_KEYS.currentPetId, null), []);
  const loading = pets === undefined || stored === undefined;
  const selection = loading ? "" : resolveSelection(pets, stored);
  const pet = !loading && selection && selection !== ALL_PETS ? (pets.find((p) => p.id === selection) ?? null) : null;
  return {
    pets: pets ?? [],
    selection,
    pet,
    loading,
    select: (id) => settingsRepo.set(SETTING_KEYS.currentPetId, id),
  };
}
```

`src/components/PetAvatar.tsx`:
```tsx
import { Cat, Dog } from "lucide-react";
import type { Pet } from "@/data/types";
import { usePhotoUrl } from "@/hooks/usePhotoUrl";

interface PetAvatarProps {
  pet: Pick<Pet, "name" | "species" | "photoId">;
  size?: number;
}

export function PetAvatar({ pet, size = 40 }: PetAvatarProps) {
  const url = usePhotoUrl(pet.photoId);
  const Icon = pet.species === "cat" ? Cat : Dog;
  return (
    <span
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-pill bg-primary-soft text-primary"
      style={{ width: size, height: size }}
    >
      {url ? <img src={url} alt={pet.name} width={size} height={size} className="size-full object-cover" /> : <Icon size={Math.round(size * 0.55)} aria-hidden="true" />}
    </span>
  );
}
```

`src/components/PetSwitcher.tsx`:
```tsx
import { Plus } from "lucide-react";
import { Link } from "react-router";
import { PetAvatar } from "@/components/PetAvatar";
import type { Pet } from "@/data/types";
import { ALL_PETS } from "@/domain/pet";

interface PetSwitcherProps {
  pets: Pet[];
  selection: string;
  onSelect: (id: string) => void;
}

export function PetSwitcher({ pets, selection, onSelect }: PetSwitcherProps) {
  const item = "flex min-w-11 cursor-pointer flex-col items-center gap-1 rounded-card px-1 py-1 transition-colors";
  return (
    <div className="-mx-4 flex gap-3 overflow-x-auto px-4 py-2" role="group" aria-label="切換寵物">
      {pets.length > 1 && (
        <button type="button" aria-pressed={selection === ALL_PETS} onClick={() => onSelect(ALL_PETS)} className={item}>
          <span
            className={`flex size-14 items-center justify-center rounded-pill border-2 font-heading text-sm ${
              selection === ALL_PETS ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground"
            }`}
          >
            全部
          </span>
          <span className="text-xs font-semibold">全部</span>
        </button>
      )}
      {pets.map((pet) => {
        const active = pet.id === selection;
        return (
          <button key={pet.id} type="button" aria-pressed={active} onClick={() => onSelect(pet.id)} className={item}>
            <span className={`rounded-pill border-2 p-0.5 ${active ? "border-primary" : "border-transparent"}`}>
              <PetAvatar pet={pet} size={52} />
            </span>
            <span className={`max-w-16 truncate text-xs font-semibold ${active ? "text-primary-strong" : "text-muted-foreground"}`}>{pet.name}</span>
          </button>
        );
      })}
      <Link to="/more/pets/new" aria-label="新增寵物" className={`${item} text-muted-foreground`}>
        <span className="flex size-14 items-center justify-center rounded-pill border-2 border-dashed border-border">
          <Plus size={22} aria-hidden="true" />
        </span>
        <span className="text-xs font-semibold">新增</span>
      </Link>
    </div>
  );
}
```

`src/components/ConfirmDialog.tsx`:
```tsx
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
}

export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel = "確定", destructive = false, onConfirm }: ConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-card">
        <DialogHeader>
          <DialogTitle className="font-heading">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <DialogFooter className="flex-row justify-end gap-2">
          <Button variant="ghost" className="h-11 rounded-pill px-5" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            variant={destructive ? "destructive" : "default"}
            className="h-11 rounded-pill px-5 font-semibold"
            onClick={async () => {
              await onConfirm();
              onOpenChange(false);
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

- [x] **Step 8: 寵物清單頁**

`src/pages/more/PetsPage.tsx`:
```tsx
import { ChevronRight, PawPrint, Plus } from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import { Link } from "react-router";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";
import { PetAvatar } from "@/components/PetAvatar";
import { petRepo } from "@/data/repos/petRepo";
import type { Pet } from "@/data/types";
import { SPECIES_LABEL, ageText } from "@/domain/pet";

function PetRow({ pet }: { pet: Pet }) {
  const age = ageText(pet.birthday, new Date());
  return (
    <li>
      <Link
        to={`/more/pets/${pet.id}`}
        className="flex min-h-16 cursor-pointer items-center gap-3 rounded-card bg-card px-4 py-3 shadow-card transition-colors active:bg-muted"
      >
        <PetAvatar pet={pet} size={44} />
        <span className="flex-1">
          <span className="block font-heading text-base">{pet.name}</span>
          <span className="block text-sm text-muted-foreground">
            {SPECIES_LABEL[pet.species]}
            {age ? ` · ${age}` : ""}
            {pet.archivedAt ? " · 已封存" : ""}
          </span>
        </span>
        <ChevronRight size={20} aria-hidden="true" className="text-muted-foreground" />
      </Link>
    </li>
  );
}

export default function PetsPage() {
  const pets = useLiveQuery(() => petRepo.listAll(), []);
  const active = pets?.filter((p) => !p.archivedAt) ?? [];
  const archived = pets?.filter((p) => p.archivedAt) ?? [];
  const addLink = (
    <Link to="/more/pets/new" aria-label="新增寵物" className="flex size-11 cursor-pointer items-center justify-center rounded-pill text-primary-strong transition-colors active:bg-muted">
      <Plus size={24} />
    </Link>
  );

  return (
    <>
      <TopBar title="寵物" back right={addLink} />
      <main className="space-y-6 px-4">
        {pets && pets.length === 0 && (
          <EmptyState
            icon={PawPrint}
            title="還沒有寵物"
            description="先新增一隻,之後的紀錄都會掛在牠名下。"
            action={
              <Link to="/more/pets/new" className="inline-flex h-11 items-center rounded-pill bg-primary px-6 font-semibold text-primary-foreground">
                新增寵物
              </Link>
            }
          />
        )}
        {active.length > 0 && (
          <ul className="space-y-3">
            {active.map((p) => (
              <PetRow key={p.id} pet={p} />
            ))}
          </ul>
        )}
        {archived.length > 0 && (
          <section>
            <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">已封存</h2>
            <ul className="space-y-3 opacity-70">
              {archived.map((p) => (
                <PetRow key={p.id} pet={p} />
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  );
}
```

- [x] **Step 9: 寵物表單頁**

`src/pages/more/PetFormPage.tsx`:
```tsx
import { zodResolver } from "@hookform/resolvers/zod";
import { useLiveQuery } from "dexie-react-hooks";
import { Camera, Images, Plus, Trash2, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { PetAvatar } from "@/components/PetAvatar";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { toIntOrUndefined } from "@/components/form/formUtils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { petRepo } from "@/data/repos/petRepo";
import { photoRepo } from "@/data/repos/photoRepo";
import { usePhotoCapture } from "@/hooks/usePhotoCapture";
import { SEX_LABEL, SPECIES_LABEL, ageText, daysSince, daysUntilAnniversary } from "@/domain/pet";
import { EMPTY_PET_FORM, type PetFormValues, petFormSchema, toFormValues, toPetInput } from "./petForm";

const input = "h-12 text-base";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="rounded-card bg-card p-4 shadow-card">
      <summary className="cursor-pointer list-none font-heading text-base">{title}</summary>
      <div className="mt-4 space-y-4">{children}</div>
    </details>
  );
}

function PetFormBody({ petId }: { petId: string | undefined }) {
  const navigate = useNavigate();
  const isEdit = Boolean(petId);
  const pet = useLiveQuery(() => (petId ? petRepo.get(petId) : Promise.resolve(undefined)), [petId]);

  const form = useForm<PetFormValues>({ resolver: zodResolver(petFormSchema), defaultValues: EMPTY_PET_FORM });
  const anniversaries = useFieldArray({ control: form.control, name: "anniversaries" });
  const chipHistory = useFieldArray({ control: form.control, name: "chipHistory" });

  const [photoId, setPhotoId] = useState<string>();
  const { busy: photoBusy, capture } = usePhotoCapture();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const addedPhotoIds = useRef<string[]>([]);
  const savedRef = useRef(false);
  const loadedRef = useRef(false);

  useEffect(() => {
    if (pet && !loadedRef.current) {
      loadedRef.current = true;
      form.reset(toFormValues(pet));
      setPhotoId(pet.photoId);
    }
  }, [pet, form]);

  // Photos added but not saved are deleted when leaving the page.
  useEffect(
    () => () => {
      if (!savedRef.current) addedPhotoIds.current.forEach((id) => void photoRepo.remove(id));
    },
    [],
  );

  async function changePhoto(source: "camera" | "library") {
    const id = await capture(source);
    if (!id) return;
    addedPhotoIds.current.push(id);
    setPhotoId(id);
  }

  async function onSubmit(values: PetFormValues) {
    const data = toPetInput(values, photoId);
    if (isEdit && petId) {
      await petRepo.update(petId, { ...data, photoId });
      if (pet?.photoId && pet.photoId !== photoId) await photoRepo.remove(pet.photoId);
    } else {
      await petRepo.create(data);
    }
    // Delete photos picked during this visit that are not the final one.
    for (const id of addedPhotoIds.current) if (id !== photoId) await photoRepo.remove(id);
    savedRef.current = true;
    toast.success(isEdit ? "已更新" : "已新增寵物");
    navigate("/more/pets");
  }

  async function toggleArchive() {
    if (!petId || !pet) return;
    if (pet.archivedAt) await petRepo.unarchive(petId);
    else await petRepo.archive(petId);
    navigate("/more/pets");
  }

  const today = new Date();
  const values = form.watch();
  const nextAnniversary = values.anniversaries
    .filter((a) => /^\d{4}-\d{2}-\d{2}$/.test(a.date))
    .map((a) => ({ name: a.name, days: daysUntilAnniversary(a.date, today) }))
    .sort((a, b) => a.days - b.days)[0];

  if (isEdit && pet === undefined) return <TopBar title="寵物" back />;

  return (
    <>
      <TopBar title={isEdit ? (pet?.name ?? "寵物") : "新增寵物"} back />
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 px-4 pb-8">
        <div className="flex flex-col items-center gap-3 py-2">
          <PetAvatar pet={{ name: values.name, species: values.species, photoId }} size={96} />
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-11 rounded-pill" disabled={photoBusy} onClick={() => changePhoto("camera")}>
              <Camera size={18} aria-hidden="true" /> 拍照
            </Button>
            <Button type="button" variant="outline" className="h-11 rounded-pill" disabled={photoBusy} onClick={() => changePhoto("library")}>
              <Images size={18} aria-hidden="true" /> 相簿
            </Button>
            {photoId && (
              <Button type="button" variant="ghost" className="h-11 rounded-pill" aria-label="移除照片" onClick={() => setPhotoId(undefined)}>
                <X size={18} />
              </Button>
            )}
          </div>
        </div>

        {isEdit && pet && (
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-card bg-card p-3 text-center shadow-card">
              <p className="font-heading text-lg">{ageText(pet.birthday, today) ?? "—"}</p>
              <p className="text-xs text-muted-foreground">年齡</p>
            </div>
            <div className="rounded-card bg-card p-3 text-center shadow-card">
              <p className="font-heading text-lg">{pet.homecomingDate ? `${daysSince(pet.homecomingDate, today)} 天` : "—"}</p>
              <p className="text-xs text-muted-foreground">到家</p>
            </div>
            <div className="rounded-card bg-card p-3 text-center shadow-card">
              <p className="font-heading text-lg">{nextAnniversary ? `${nextAnniversary.days} 天` : "—"}</p>
              <p className="truncate text-xs text-muted-foreground">{nextAnniversary ? nextAnniversary.name : "紀念日"}</p>
            </div>
          </div>
        )}

        <div className="space-y-4 rounded-card bg-card p-4 shadow-card">
          <Field label="名字" htmlFor="pet-name" error={form.formState.errors.name?.message}>
            <Input id="pet-name" className={input} {...form.register("name")} />
          </Field>
          <Field label="物種">
            <Controller
              control={form.control}
              name="species"
              render={({ field }) => (
                <ChoiceChips ariaLabel="物種" options={(["dog", "cat"] as const).map((s) => ({ value: s, label: SPECIES_LABEL[s] }))} value={field.value} onChange={(v) => v && field.onChange(v)} />
              )}
            />
          </Field>
          <Field label="性別">
            <Controller
              control={form.control}
              name="sex"
              render={({ field }) => (
                <ChoiceChips ariaLabel="性別" options={(["male", "female", "unknown"] as const).map((s) => ({ value: s, label: SEX_LABEL[s] }))} value={field.value} onChange={(v) => v && field.onChange(v)} />
              )}
            />
          </Field>
          <Field label="品種" htmlFor="pet-breed" error={form.formState.errors.breed?.message}>
            <Input id="pet-breed" className={input} {...form.register("breed")} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="生日" htmlFor="pet-birthday" error={form.formState.errors.birthday?.message}>
              <Input id="pet-birthday" type="date" className={input} {...form.register("birthday")} />
            </Field>
            <Field label="到家日" htmlFor="pet-homecoming" error={form.formState.errors.homecomingDate?.message}>
              <Input id="pet-homecoming" type="date" className={input} {...form.register("homecomingDate")} />
            </Field>
          </div>
          <Controller
            control={form.control}
            name="neutered"
            render={({ field }) => (
              <label className="flex min-h-11 cursor-pointer items-center justify-between rounded-control bg-muted px-4">
                <span className="text-sm font-semibold">已結紮</span>
                <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="已結紮" />
              </label>
            )}
          />
        </div>

        <Section title="晶片與登記">
          <Field label="晶片號碼" htmlFor="chip-number" error={form.formState.errors.chipNumber?.message}>
            <Input id="chip-number" inputMode="numeric" className={input} {...form.register("chipNumber")} />
          </Field>
          <Field label="廠牌" htmlFor="chip-brand">
            <Input id="chip-brand" className={input} {...form.register("chipBrand")} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="登記日" htmlFor="chip-date" error={form.formState.errors.chipRegisteredAt?.message}>
              <Input id="chip-date" type="date" className={input} {...form.register("chipRegisteredAt")} />
            </Field>
            <Field label="登記單位" htmlFor="chip-by">
              <Input id="chip-by" className={input} {...form.register("chipRegisteredBy")} />
            </Field>
          </div>
          <div className="space-y-3">
            <p className="text-sm font-semibold">晶片歷程</p>
            {chipHistory.fields.map((f, i) => (
              <div key={f.id} className="grid grid-cols-[7.5rem_1fr_auto] items-end gap-2">
                <Field label="日期" error={form.formState.errors.chipHistory?.[i]?.date?.message}>
                  <Input type="date" className={input} {...form.register(`chipHistory.${i}.date`)} />
                </Field>
                <Field label="事件" error={form.formState.errors.chipHistory?.[i]?.event?.message}>
                  <Input className={input} placeholder="植入、轉讓…" {...form.register(`chipHistory.${i}.event`)} />
                </Field>
                <Button type="button" variant="ghost" className="size-11" aria-label="刪除歷程" onClick={() => chipHistory.remove(i)}>
                  <Trash2 size={18} />
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" className="h-11 rounded-pill" onClick={() => chipHistory.append({ date: "", event: "", note: "" })}>
              <Plus size={18} aria-hidden="true" /> 加一筆歷程
            </Button>
          </div>
        </Section>

        <Section title="母親資訊">
          <Field label="母親晶片號碼" htmlFor="mother-chip">
            <Input id="mother-chip" inputMode="numeric" className={input} {...form.register("motherChipNumber")} />
          </Field>
          <Field label="母親品種" htmlFor="mother-breed">
            <Input id="mother-breed" className={input} {...form.register("motherBreed")} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="母親出生年" htmlFor="mother-year" error={form.formState.errors.motherBirthYear?.message}>
              <Input id="mother-year" type="number" inputMode="numeric" className={input} {...form.register("motherBirthYear", { setValueAs: toIntOrUndefined })} />
            </Field>
            <Field label="第幾胎" htmlFor="mother-litter" error={form.formState.errors.motherLitterNo?.message}>
              <Input id="mother-litter" type="number" inputMode="numeric" className={input} {...form.register("motherLitterNo", { setValueAs: toIntOrUndefined })} />
            </Field>
          </div>
        </Section>

        <Section title="紀念日">
          {anniversaries.fields.map((f, i) => (
            <div key={f.id} className="space-y-2 rounded-control bg-muted p-3">
              <div className="grid grid-cols-[1fr_7.5rem] gap-2">
                <Field label="名稱" error={form.formState.errors.anniversaries?.[i]?.name?.message}>
                  <Input className={input} placeholder="結紮日、領養日…" {...form.register(`anniversaries.${i}.name`)} />
                </Field>
                <Field label="日期" error={form.formState.errors.anniversaries?.[i]?.date?.message}>
                  <Input type="date" className={input} {...form.register(`anniversaries.${i}.date`)} />
                </Field>
              </div>
              <div className="flex items-center justify-between">
                <Controller
                  control={form.control}
                  name={`anniversaries.${i}.remind`}
                  render={({ field }) => (
                    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                      <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="提醒" /> 提醒(M2 起生效)
                    </label>
                  )}
                />
                <Button type="button" variant="ghost" className="size-11" aria-label="刪除紀念日" onClick={() => anniversaries.remove(i)}>
                  <Trash2 size={18} />
                </Button>
              </div>
            </div>
          ))}
          <Button type="button" variant="outline" className="h-11 rounded-pill" onClick={() => anniversaries.append({ id: crypto.randomUUID(), name: "", date: "", remind: true })}>
            <Plus size={18} aria-hidden="true" /> 加一個紀念日
          </Button>
        </Section>

        <Button type="submit" className="h-12 w-full rounded-pill text-base font-semibold" disabled={form.formState.isSubmitting}>
          儲存
        </Button>

        {isEdit && pet && (
          <Button type="button" variant="ghost" className="h-11 w-full rounded-pill text-destructive" onClick={() => (pet.archivedAt ? toggleArchive() : setArchiveOpen(true))}>
            {pet.archivedAt ? "取消封存" : "封存這隻寵物"}
          </Button>
        )}
      </form>
      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title="封存這隻寵物?"
        description="封存後不會出現在切換列,紀錄會保留,之後可取消封存。"
        confirmLabel="確定封存"
        destructive
        onConfirm={toggleArchive}
      />
    </>
  );
}

// Keyed on the route param so a direct A -> B edit navigation remounts the form
// (fresh refs, fresh form state, and the unsaved-photo cleanup runs for A).
export default function PetFormPage() {
  const { petId } = useParams();
  return <PetFormBody key={petId ?? "new"} petId={petId} />;
}
```

- [x] **Step 10: 更多頁與路由**

`src/pages/MorePage.tsx` 改為:
```tsx
import { ChevronRight, PawPrint, type LucideIcon } from "lucide-react";
import { Link } from "react-router";
import { TopBar } from "@/app/TopBar";

interface Row {
  to: string;
  label: string;
  icon: LucideIcon;
  hint: string;
}

const ROWS: Row[] = [{ to: "/more/pets", label: "寵物", icon: PawPrint, hint: "新增、編輯、封存" }];

export default function MorePage() {
  return (
    <>
      <TopBar title="更多" />
      <main className="px-4">
        <ul className="overflow-hidden rounded-card bg-card shadow-card">
          {ROWS.map(({ to, label, icon: Icon, hint }) => (
            <li key={to} className="border-b border-border last:border-b-0">
              <Link to={to} className="flex min-h-14 cursor-pointer items-center gap-3 px-4 transition-colors active:bg-muted">
                <Icon size={22} aria-hidden="true" className="text-primary" />
                <span className="flex-1">
                  <span className="block font-semibold">{label}</span>
                  <span className="block text-xs text-muted-foreground">{hint}</span>
                </span>
                <ChevronRight size={20} aria-hidden="true" className="text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
```

`src/app/router.tsx` 的 `more` 路由改為:
```tsx
      {
        path: "more",
        children: [
          { index: true, element: <MorePage /> },
          { path: "pets", element: <PetsPage /> },
          { path: "pets/new", element: <PetFormPage /> },
          { path: "pets/:petId", element: <PetFormPage /> },
        ],
      },
```
並在檔頭加:
```tsx
import PetsPage from "@/pages/more/PetsPage";
import PetFormPage from "@/pages/more/PetFormPage";
```

`src/app/AppShell.tsx` 加入 sonner 的 `Toaster`(之後所有 toast 都靠它):
```tsx
import { Outlet } from "react-router";
import { Toaster } from "@/components/ui/sonner";
import { BottomNav } from "./BottomNav";
import { InstallHint } from "./InstallHint";
import { UpdatePrompt } from "./UpdatePrompt";

export function AppShell() {
  return (
    <div className="min-h-dvh pb-[calc(56px+env(safe-area-inset-bottom)+16px)]">
      <InstallHint />
      <Outlet />
      <BottomNav />
      <UpdatePrompt />
      <Toaster position="top-center" />
    </div>
  );
}
```

- [x] **Step 11: 執行**

```powershell
npm run typecheck
npm run test
npm run test:e2e
```
Expected: typecheck 無錯;單元測試全過;e2e 含 `pets.spec` 2 個通過(加 M0 的 shell / pwa)。若 `getByRole("link", { name: "寵物" })` 因為 BottomNav 沒有同名連結而只匹配一個,直接通過;若 `useFieldArray` 對 `chipHistory.note` 報型別錯,把 `append({ date: "", event: "", note: "" })` 保持三個欄位齊全即可。

- [x] **Step 12: Commit**

```powershell
git add -A
git commit -m "feat: add pets list and form, pet switcher and current pet selection"
```

---

### Task 9: 紀錄抽屜、紀錄卡、FAB 與型別選單(新增 / 編輯 / 刪除)

**Files:**
- Modify: `src/domain/time.ts`, `src/domain/time.test.ts`(加 `timeLabel`)
- Create: `src/components/record/RecordSheetProvider.tsx`, `src/components/record/RecordSheet.tsx`, `src/components/record/RecordTypePicker.tsx`, `src/components/record/RecordCard.tsx`, `src/components/record/Fab.tsx`
- Create: `src/components/record/recordForm.ts`, `src/components/record/recordForm.test.ts`
- Modify: `src/app/AppShell.tsx`(包 Provider)
- Modify: `src/pages/HomePage.tsx`(第一版:切換列 + 最近紀錄 + FAB;Task 12 補齊)
- Create: `tests/e2e/record.spec.ts`

**Interfaces:**
- Consumes:`recordRepo`、`photoRepo`(Task 1);`getRecordType`、`listRecordTypes`、`CATEGORY_CLASS`、`RecordFormValues`(Task 2–6);`PhotoPicker`、`PhotoThumb`(Task 7);`usePets`、`useCurrentPet`、`PetSwitcher`、`ConfirmDialog`、`ChoiceChips`(Task 8);shadcn `Drawer*`、`Button`、`Input`、`Textarea`。
- Produces:
  - `timeLabel(iso): string`(`"08:05"`)
  - `buildRecordFormSchema(def: RecordTypeDef): ZodType<RecordFormValues, RecordFormValues>`(Input 與 Output 同型,`zodResolver` 才能和 `useForm<RecordFormValues>` 對上)、`initialFormValues(def, record?): RecordFormValues`、`toNewRecord(values, def, petId, photoIds): NewRecord`(純函式,有測試)
  - `useRecordSheet(): { openCreate(typeCode: string, petId: string): void; openEdit(record: PetRecord): void; openTypePicker(petId: string | null): void }`
  - `<RecordSheetProvider>`(掛在 `AppShell`)
  - `<RecordCard record petName? onClick />`(整張卡是 button;未知型別顯示「未知型別」不崩潰)
  - `<Fab onClick label? />`(`aria-label` 預設「新增紀錄」)

- [x] **Step 1: 寫失敗測試**

`src/domain/time.test.ts` 追加(import 加 `timeLabel`):
```ts
  it("timeLabel gives local HH:mm", () => {
    expect(timeLabel(new Date(2026, 8, 17, 8, 5).toISOString())).toBe("08:05");
  });
```

`src/components/record/recordForm.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { getRecordType } from "@/record-types";
import { buildRecordFormSchema, initialFormValues, toNewRecord } from "@/components/record/recordForm";

const water = getRecordType("water")!;
const note = getRecordType("note")!;
const outing = getRecordType("outing")!;

describe("record form helpers", () => {
  it("initial values use defaultPayload overlaid with formDefaults", () => {
    const weight = getRecordType("weight")!;
    const v = initialFormValues(weight);
    expect(v.payload).toEqual({ kg: undefined });
    expect(v.occurredAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(v.note).toBe("");
  });

  it("initial values from an existing record", () => {
    const record: PetRecord = {
      id: "r", petId: "p", type: "water", occurredAt: new Date(2026, 8, 17, 8, 5).toISOString(), note: "hi",
      photoIds: [], payload: { amountMl: 150 }, source: "manual", createdAt: "", updatedAt: "",
    };
    const v = initialFormValues(water, record);
    expect(v).toEqual({ occurredAt: "2026-09-17T08:05", endedAt: "", note: "hi", payload: { amountMl: 150 } });
  });

  it("schema requires note text only for note-type", () => {
    const base = { occurredAt: "2026-09-17T08:05", endedAt: "", note: "", payload: {} };
    expect(buildRecordFormSchema(note).safeParse(base).success).toBe(false);
    expect(buildRecordFormSchema(note).safeParse({ ...base, note: "今天很乖" }).success).toBe(true);
    expect(buildRecordFormSchema(water).safeParse({ ...base, payload: { amountMl: 100 } }).success).toBe(true);
  });

  it("schema rejects endedAt before occurredAt for duration types", () => {
    const v = { occurredAt: "2026-09-17T08:05", endedAt: "2026-09-17T08:00", note: "", payload: { activity: "walk" } };
    const r = buildRecordFormSchema(outing).safeParse(v);
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].path).toEqual(["endedAt"]);
    expect(buildRecordFormSchema(outing).safeParse({ ...v, endedAt: "2026-09-17T09:00" }).success).toBe(true);
    expect(buildRecordFormSchema(outing).safeParse({ ...v, endedAt: "" }).success).toBe(true);
  });

  it("toNewRecord converts local times to ISO and drops empty optionals", () => {
    const r = toNewRecord({ occurredAt: "2026-09-17T08:05", endedAt: "", note: "  ", payload: { amountMl: 100 } }, water, "pet-1", ["ph1"]);
    expect(r).toEqual({
      petId: "pet-1", type: "water", occurredAt: new Date(2026, 8, 17, 8, 5).toISOString(), photoIds: ["ph1"], payload: { amountMl: 100 }, source: "manual",
    });
    const o = toNewRecord({ occurredAt: "2026-09-17T08:05", endedAt: "2026-09-17T09:00", note: "海邊", payload: { activity: "walk" } }, outing, "pet-1", []);
    expect(o.endedAt).toBe(new Date(2026, 8, 17, 9, 0).toISOString());
    expect(o.note).toBe("海邊");
  });
});
```

`tests/e2e/record.spec.ts`:
```ts
import { expect, test, type Page } from "@playwright/test";

const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

async function createPet(page: Page, name: string, species: "狗" | "貓" = "狗") {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill(name);
  await page.getByRole("radio", { name: species }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);
}

test("add, edit and delete a water record from the home FAB", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "飲水" }).click();

  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("飲水");
  await sheet.getByLabel("飲水量(ml)").fill("150");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /飲水.*150 ml/ })).toBeVisible();

  await page.getByRole("button", { name: /飲水.*150 ml/ }).click();
  await sheet.getByLabel("飲水量(ml)").fill("250");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /飲水.*250 ml/ })).toBeVisible();
  await expect(page.getByText("150 ml")).toHaveCount(0);

  await page.getByRole("button", { name: /飲水.*250 ml/ }).click();
  await sheet.getByRole("button", { name: "刪除這筆紀錄" }).click();
  await page.getByRole("button", { name: "確定刪除" }).click();
  await expect(page.getByText("250 ml")).toHaveCount(0);
});

test("note type requires text and shows the validation message", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "備註" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(sheet.getByRole("alert")).toContainText("請填內容");
  await sheet.getByRole("textbox", { name: "備註" }).fill("今天很乖");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /備註.*今天很乖/ })).toBeVisible();
});

test("a photo can be attached to a record", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "體重" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("體重(kg)").fill("4.3");

  const chooser = page.waitForEvent("filechooser");
  await sheet.getByRole("button", { name: "相簿" }).click();
  await (await chooser).setFiles({ name: "a.png", mimeType: "image/png", buffer: PNG_1X1 });
  await expect(sheet.getByRole("button", { name: "查看照片" })).toBeVisible();

  await sheet.getByRole("button", { name: "儲存" }).click();
  const card = page.getByRole("button", { name: /體重.*4\.3 kg/ });
  await expect(card).toBeVisible();
  await expect(card.locator("img")).toHaveCount(1);
});

test("the sheet shows a pet selector in all-pets mode", async ({ page }) => {
  await createPet(page, "小黑");
  await createPet(page, "咪咪", "貓");
  await page.goto("/");
  await page.getByRole("button", { name: "全部" }).click();
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "清貓砂" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radio", { name: "咪咪" }).click();
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /清貓砂.*已清理/ })).toContainText("咪咪");
});
```

- [x] **Step 2: 執行,確認失敗**

```powershell
npm run test
```
Expected: FAIL,找不到 `timeLabel` 與 `@/components/record/recordForm`。(e2e 稍後一起跑。)

- [x] **Step 3: 實作 timeLabel 與 recordForm.ts**

`src/domain/time.ts` 末尾加:
```ts
/** Local wall-clock time "HH:mm". */
export function timeLabel(iso: string): string {
  const d = new Date(iso);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
```

`src/components/record/recordForm.ts`:
```ts
import { z, type ZodType } from "zod";
import type { NewRecord, PetRecord } from "@/data/types";
import { fromLocalInputValue, nowIso, toLocalInputValue } from "@/domain/time";
import type { RecordFormValues, RecordTypeDef } from "@/record-types";

export function buildRecordFormSchema(def: RecordTypeDef): ZodType<RecordFormValues, RecordFormValues> {
  const note = def.noteRequired ? z.string().trim().min(1, "請填內容").max(500, "最多 500 字") : z.string().trim().max(500, "最多 500 字").optional();
  return z
    .object({
      occurredAt: z.string().min(1, "請選時間"),
      endedAt: z.string().optional(),
      note,
      payload: def.payloadSchema,
    })
    .refine((v) => !def.hasDuration || !v.endedAt || v.endedAt >= v.occurredAt, { path: ["endedAt"], message: "結束時間要晚於開始時間" }) as unknown as ZodType<RecordFormValues, RecordFormValues>;
}

export function initialFormValues(def: RecordTypeDef, record?: PetRecord): RecordFormValues {
  if (record) {
    return {
      occurredAt: toLocalInputValue(record.occurredAt),
      endedAt: record.endedAt ? toLocalInputValue(record.endedAt) : "",
      note: record.note ?? "",
      payload: { ...record.payload },
    };
  }
  return {
    occurredAt: toLocalInputValue(nowIso()),
    endedAt: "",
    note: "",
    payload: { ...def.defaultPayload, ...def.formDefaults },
  };
}

export function toNewRecord(values: RecordFormValues, def: RecordTypeDef, petId: string, photoIds: string[]): NewRecord {
  const note = values.note?.trim();
  const endedAt = def.hasDuration && values.endedAt ? fromLocalInputValue(values.endedAt) : undefined;
  const record: NewRecord = {
    petId,
    type: def.code,
    occurredAt: fromLocalInputValue(values.occurredAt),
    photoIds,
    payload: values.payload,
    source: "manual",
  };
  if (endedAt) record.endedAt = endedAt;
  if (note) record.note = note;
  return record;
}
```

- [x] **Step 4: 執行單元測試**

```powershell
npm run test
```
Expected: time 9、recordForm 5 通過。

- [x] **Step 5: Provider、型別選單、FAB**

`src/components/record/Fab.tsx`:
```tsx
import { Plus } from "lucide-react";

export function Fab({ onClick, label = "新增紀錄" }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="fixed right-4 bottom-[calc(56px+env(safe-area-inset-bottom)+16px)] z-20 flex size-14 cursor-pointer items-center justify-center rounded-pill bg-primary text-primary-foreground shadow-card transition-transform active:scale-95"
    >
      <Plus size={28} aria-hidden="true" />
    </button>
  );
}
```

`src/components/record/RecordTypePicker.tsx`:
```tsx
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import type { Species } from "@/data/types";
import { CATEGORY_CLASS, listRecordTypes } from "@/record-types";

interface RecordTypePickerProps {
  open: boolean;
  species: Species | undefined; // undefined = all pets -> show every type
  onPick: (typeCode: string) => void;
  onClose: () => void;
}

export function RecordTypePicker({ open, species, onPick, onClose }: RecordTypePickerProps) {
  const types = listRecordTypes(species);
  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <DrawerContent className="pb-[env(safe-area-inset-bottom)]">
        <DrawerHeader>
          <DrawerTitle className="font-heading">要記錄什麼?</DrawerTitle>
        </DrawerHeader>
        <ul className="grid grid-cols-3 gap-3 px-4 pb-6">
          {types.map((def) => {
            const Icon = def.icon;
            const cls = CATEGORY_CLASS[def.category];
            return (
              <li key={def.code}>
                <button
                  type="button"
                  onClick={() => onPick(def.code)}
                  className="flex w-full cursor-pointer flex-col items-center gap-2 rounded-card bg-card py-3 shadow-card transition-colors active:bg-muted"
                >
                  <span className={`flex size-11 items-center justify-center rounded-pill ${cls.soft} ${cls.text}`}>
                    <Icon size={22} aria-hidden="true" />
                  </span>
                  <span className="text-sm font-semibold">{def.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </DrawerContent>
    </Drawer>
  );
}
```

`src/components/record/RecordSheetProvider.tsx`:
```tsx
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import type { PetRecord } from "@/data/types";
import { ALL_PETS } from "@/domain/pet";
import { usePets } from "@/hooks/usePets";
import { RecordSheet, type SheetState } from "./RecordSheet";
import { RecordTypePicker } from "./RecordTypePicker";

interface RecordSheetApi {
  openCreate: (typeCode: string, petId: string) => void;
  openEdit: (record: PetRecord) => void;
  /** petId null or ALL_PETS = let the user pick the pet inside the sheet. */
  openTypePicker: (petId: string | null) => void;
}

const Ctx = createContext<RecordSheetApi | null>(null);

export function useRecordSheet(): RecordSheetApi {
  const api = useContext(Ctx);
  if (!api) throw new Error("useRecordSheet must be used inside RecordSheetProvider");
  return api;
}

export function RecordSheetProvider({ children }: { children: ReactNode }) {
  const pets = usePets() ?? [];
  const [sheet, setSheet] = useState<SheetState>(null);
  const [picker, setPicker] = useState<{ petId: string | null } | null>(null);

  const openCreate = useCallback((typeCode: string, petId: string) => setSheet({ kind: "create", typeCode, petId }), []);
  const openEdit = useCallback((record: PetRecord) => setSheet({ kind: "edit", record }), []);
  const openTypePicker = useCallback((petId: string | null) => setPicker({ petId: petId === ALL_PETS ? null : petId }), []);
  const api = useMemo(() => ({ openCreate, openEdit, openTypePicker }), [openCreate, openEdit, openTypePicker]);

  const pickerPet = picker?.petId ? pets.find((p) => p.id === picker.petId) : undefined;

  return (
    <Ctx.Provider value={api}>
      {children}
      <RecordTypePicker
        open={picker !== null}
        species={pickerPet?.species}
        onClose={() => setPicker(null)}
        onPick={(code) => {
          const petId = picker?.petId ?? pets[0]?.id;
          setPicker(null);
          if (petId) openCreate(code, petId);
        }}
      />
      <RecordSheet state={sheet} pets={pets} onClose={() => setSheet(null)} />
    </Ctx.Provider>
  );
}
```

- [x] **Step 6: RecordSheet**

`src/components/record/RecordSheet.tsx`:
```tsx
import { zodResolver } from "@hookform/resolvers/zod";
import { Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { PhotoPicker } from "@/components/PhotoPicker";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { photoRepo } from "@/data/repos/photoRepo";
import { recordRepo } from "@/data/repos/recordRepo";
import type { Pet, PetRecord } from "@/data/types";
import { nowIso, toLocalInputValue } from "@/domain/time";
import { CATEGORY_CLASS, type RecordFormValues, type RecordTypeDef, getRecordType } from "@/record-types";
import { buildRecordFormSchema, initialFormValues, toNewRecord } from "./recordForm";

export type SheetState = { kind: "create"; typeCode: string; petId: string } | { kind: "edit"; record: PetRecord } | null;

interface RecordSheetProps {
  state: SheetState;
  pets: Pet[];
  onClose: () => void;
}

export function RecordSheet({ state, pets, onClose }: RecordSheetProps) {
  const key = state ? (state.kind === "edit" ? `edit:${state.record.id}` : `create:${state.typeCode}:${state.petId}`) : "closed";
  return (
    <Drawer open={state !== null} onOpenChange={(open) => !open && onClose()}>
      <DrawerContent className="max-h-[92dvh]">{state && <SheetBody key={key} state={state} pets={pets} onClose={onClose} />}</DrawerContent>
    </Drawer>
  );
}

function SheetBody({ state, pets, onClose }: { state: NonNullable<SheetState>; pets: Pet[]; onClose: () => void }) {
  const record = state.kind === "edit" ? state.record : undefined;
  const typeCode = state.kind === "edit" ? state.record.type : state.typeCode;
  const def = getRecordType(typeCode);
  if (!def) return <UnknownType record={record} onClose={onClose} />;
  return <TypedSheet def={def} record={record} initialPetId={state.kind === "edit" ? state.record.petId : state.petId} pets={pets} onClose={onClose} />;
}

function UnknownType({ record, onClose }: { record: PetRecord | undefined; onClose: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="space-y-4 px-4 pb-8">
      <DrawerHeader className="px-0">
        <DrawerTitle className="font-heading">未知型別</DrawerTitle>
      </DrawerHeader>
      <p className="text-sm text-muted-foreground">這筆紀錄的型別「{record?.type}」不在目前版本的註冊表中,無法編輯。</p>
      {record && (
        <>
          <Button variant="ghost" className="h-11 w-full rounded-pill text-destructive" onClick={() => setConfirm(true)}>
            <Trash2 size={18} aria-hidden="true" /> 刪除這筆紀錄
          </Button>
          <ConfirmDialog
            open={confirm}
            onOpenChange={setConfirm}
            title="刪除這筆紀錄?"
            confirmLabel="確定刪除"
            destructive
            onConfirm={async () => {
              await recordRepo.softDelete(record.id);
              onClose();
            }}
          />
        </>
      )}
    </div>
  );
}

interface TypedSheetProps {
  def: RecordTypeDef;
  record: PetRecord | undefined;
  initialPetId: string;
  pets: Pet[];
  onClose: () => void;
}

function TypedSheet({ def, record, initialPetId, pets, onClose }: TypedSheetProps) {
  const [petId, setPetId] = useState(initialPetId);
  const originalPhotoIds = record?.photoIds ?? [];
  const [photoIds, setPhotoIds] = useState<string[]>(originalPhotoIds);
  const addedIds = useRef<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useForm<RecordFormValues>({ resolver: zodResolver(buildRecordFormSchema(def)), defaultValues: initialFormValues(def, record) });

  const pet = pets.find((p) => p.id === petId);
  const eligible = pets.filter((p) => def.species.includes(p.species));
  const species = pet?.species ?? "dog";
  const Icon = def.icon;
  const cls = CATEGORY_CLASS[def.category];
  const PayloadForm = def.Form;

  function updatePhotoIds(next: string[]) {
    for (const id of next) if (!photoIds.includes(id) && !addedIds.current.includes(id)) addedIds.current.push(id);
    setPhotoIds(next);
  }

  async function cancel() {
    // Photos picked in this session but not saved (whether or not later removed again).
    for (const id of addedIds.current) await photoRepo.remove(id);
    onClose();
  }

  async function submit(values: RecordFormValues) {
    if (!petId) {
      toast.error("請先選擇寵物");
      return;
    }
    if (pet && !def.species.includes(pet.species)) {
      toast.error("這個型別不適用於所選的寵物");
      return;
    }
    const data = toNewRecord(values, def, petId, photoIds);
    if (record) {
      await recordRepo.update(record.id, { ...data, endedAt: data.endedAt, note: data.note });
      for (const id of originalPhotoIds) if (!photoIds.includes(id)) await photoRepo.remove(id);
      toast.success("已更新");
    } else {
      await recordRepo.add(data);
      toast.success("已記錄");
    }
    for (const id of addedIds.current) if (!photoIds.includes(id)) await photoRepo.remove(id);
    onClose();
  }

  async function remove() {
    if (!record) return;
    await recordRepo.softDelete(record.id);
    toast.success("已刪除");
    onClose();
  }

  return (
    <form onSubmit={form.handleSubmit(submit)} className="flex max-h-[92dvh] flex-col">
      <DrawerHeader className="flex-row items-center gap-3 text-left">
        <span className={`flex size-11 items-center justify-center rounded-pill ${cls.soft} ${cls.text}`}>
          <Icon size={22} aria-hidden="true" />
        </span>
        <div className="flex-1">
          <DrawerTitle className="font-heading">{def.label}</DrawerTitle>
          <p className="text-sm text-muted-foreground">{pet ? pet.name : "請選擇寵物"}</p>
        </div>
      </DrawerHeader>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 pb-4">
        {!record && pets.length > 1 && (
          <Field label="寵物">
            <ChoiceChips ariaLabel="寵物" options={eligible.map((p) => ({ value: p.id, label: p.name }))} value={petId} onChange={(v) => v && setPetId(v)} />
          </Field>
        )}

        <div className={def.hasDuration ? "grid grid-cols-2 gap-3" : ""}>
          <Field label={def.hasDuration ? "開始" : "時間"} htmlFor="rec-occurred" error={form.formState.errors.occurredAt?.message}>
            <div className="flex gap-2">
              <Input id="rec-occurred" type="datetime-local" step={60} className="h-12 text-base" {...form.register("occurredAt")} />
              {!def.hasDuration && (
                <Button type="button" variant="outline" className="h-12 rounded-control px-3" onClick={() => form.setValue("occurredAt", toLocalInputValue(nowIso()), { shouldDirty: true })}>
                  現在
                </Button>
              )}
            </div>
          </Field>
          {def.hasDuration && (
            <Field label="結束(可留空)" htmlFor="rec-ended" error={form.formState.errors.endedAt?.message}>
              <Input id="rec-ended" type="datetime-local" step={60} className="h-12 text-base" {...form.register("endedAt")} />
            </Field>
          )}
        </div>

        {PayloadForm && <PayloadForm form={form} species={species} />}

        <Field label={def.noteRequired ? "備註" : "備註(可留空)"} htmlFor="rec-note" error={form.formState.errors.note?.message}>
          <Textarea id="rec-note" rows={2} className="text-base" {...form.register("note")} />
        </Field>

        <Field label="照片">
          <PhotoPicker value={photoIds} onChange={updatePhotoIds} />
        </Field>
      </div>

      <div className="space-y-2 border-t border-border px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+12px)]">
        <div className="flex gap-2">
          <Button type="button" variant="ghost" className="h-12 rounded-pill px-5" onClick={cancel}>
            取消
          </Button>
          <Button type="submit" className="h-12 flex-1 rounded-pill text-base font-semibold" disabled={form.formState.isSubmitting}>
            儲存
          </Button>
        </div>
        {record && (
          <Button type="button" variant="ghost" className="h-11 w-full rounded-pill text-destructive" onClick={() => setConfirmDelete(true)}>
            <Trash2 size={18} aria-hidden="true" /> 刪除這筆紀錄
          </Button>
        )}
      </div>

      <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} title="刪除這筆紀錄?" description="刪除後不會出現在時間軸與報告。" confirmLabel="確定刪除" destructive onConfirm={remove} />
    </form>
  );
}
```

說明:
- `recordRepo.update(record.id, { ...data, endedAt: data.endedAt, note: data.note })` 刻意把 `endedAt` / `note` 明確寫成 `undefined`,Dexie 的 `update` 遇到 `undefined` 會刪掉該屬性,清空欄位才會生效。
- 抽屜被往下滑關閉時,vaul 會呼叫 `onOpenChange(false)` → `onClose`,此時本次新增但未儲存的照片會留在 `photos` 表(只有按「取消」才清)。Task 13 的備份會把未被任何紀錄引用的照片略過,M3 同步前再加孤兒清理;M1 接受這個小漏洞。

- [x] **Step 7: RecordCard**

`src/components/record/RecordCard.tsx`:
```tsx
import { CircleAlert } from "lucide-react";
import { PhotoThumb } from "@/components/PhotoThumb";
import type { PetRecord } from "@/data/types";
import { timeLabel } from "@/domain/time";
import { CATEGORY_CLASS, getRecordType } from "@/record-types";

interface RecordCardProps {
  record: PetRecord;
  /** Shown as a small tag when listing several pets together. */
  petName?: string;
  onClick: () => void;
}

export function RecordCard({ record, petName, onClick }: RecordCardProps) {
  const def = getRecordType(record.type);
  const Icon = def?.icon ?? CircleAlert;
  const cls = def ? CATEGORY_CLASS[def.category] : { soft: "bg-muted", text: "text-muted-foreground", dot: "bg-muted-foreground" };
  const label = def?.label ?? "未知型別";
  const summary = def ? def.summary(record) : record.type;
  const showNote = record.note && !def?.noteRequired;

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full cursor-pointer items-start gap-3 rounded-card bg-card p-4 text-left shadow-card transition-colors active:bg-muted"
    >
      <span className={`mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-pill ${cls.soft} ${cls.text}`}>
        <Icon size={20} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="font-semibold">{label}</span>
          {petName && <span className="rounded-pill bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary-foreground">{petName}</span>}
          <span className="ml-auto text-sm text-muted-foreground">{timeLabel(record.occurredAt)}</span>
        </span>
        <span className="mt-0.5 block truncate text-sm text-foreground">{summary}</span>
        {showNote && <span className="mt-0.5 block truncate text-sm text-muted-foreground">{record.note}</span>}
        {record.photoIds.length > 0 && (
          <span className="mt-2 flex gap-2">
            {record.photoIds.slice(0, 3).map((id) => (
              <PhotoThumb key={id} photoId={id} size={44} />
            ))}
            {record.photoIds.length > 3 && <span className="self-center text-xs text-muted-foreground">+{record.photoIds.length - 3}</span>}
          </span>
        )}
      </span>
    </button>
  );
}
```

- [x] **Step 8: AppShell 與第一版首頁**

`src/app/AppShell.tsx`:
```tsx
import { Outlet } from "react-router";
import { RecordSheetProvider } from "@/components/record/RecordSheetProvider";
import { Toaster } from "@/components/ui/sonner";
import { BottomNav } from "./BottomNav";
import { InstallHint } from "./InstallHint";
import { UpdatePrompt } from "./UpdatePrompt";

export function AppShell() {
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

`src/pages/HomePage.tsx`(第一版):
```tsx
import { useLiveQuery } from "dexie-react-hooks";
import { PawPrint } from "lucide-react";
import { Link } from "react-router";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";
import { PetSwitcher } from "@/components/PetSwitcher";
import { Fab } from "@/components/record/Fab";
import { RecordCard } from "@/components/record/RecordCard";
import { useRecordSheet } from "@/components/record/RecordSheetProvider";
import { recordRepo } from "@/data/repos/recordRepo";
import { ALL_PETS } from "@/domain/pet";
import { useCurrentPet } from "@/hooks/usePets";

export default function HomePage() {
  const { pets, selection, pet, loading, select } = useCurrentPet();
  const sheet = useRecordSheet();
  const recent = useLiveQuery(
    () => (selection ? recordRepo.listRecent(selection === ALL_PETS ? null : selection, 10) : Promise.resolve([])),
    [selection],
  );

  if (loading) return <TopBar title="首頁" />;

  if (pets.length === 0) {
    return (
      <>
        <TopBar title="首頁" />
        <main className="px-4">
          <EmptyState
            icon={PawPrint}
            title="還沒有寵物"
            description="先新增一隻,就可以開始記錄。"
            action={
              <Link to="/more/pets/new" className="inline-flex h-11 items-center rounded-pill bg-primary px-6 font-semibold text-primary-foreground">
                新增寵物
              </Link>
            }
          />
        </main>
      </>
    );
  }

  return (
    <>
      <TopBar title="首頁" />
      <main className="space-y-6 px-4">
        <PetSwitcher pets={pets} selection={selection} onSelect={(id) => void select(id)} />
        <section>
          <h2 className="mb-2 px-1 font-heading text-base">最近紀錄</h2>
          {recent && recent.length === 0 && <p className="px-1 text-sm text-muted-foreground">還沒有紀錄,按右下角的 + 開始。</p>}
          <ul className="space-y-3">
            {recent?.map((r) => (
              <li key={r.id}>
                <RecordCard record={r} petName={selection === ALL_PETS ? pets.find((p) => p.id === r.petId)?.name : undefined} onClick={() => sheet.openEdit(r)} />
              </li>
            ))}
          </ul>
        </section>
      </main>
      <Fab onClick={() => sheet.openTypePicker(pet ? pet.id : null)} />
    </>
  );
}
```

- [x] **Step 9: 執行**

```powershell
npm run typecheck
npm run test
npm run test:e2e
```
Expected: typecheck 無錯;單元測試全過;e2e `record.spec` 4 個通過。若照片測試在 headless chromium 卡在壓縮(`browser-image-compression` 的 worker),在 `compressToJpeg` 的預設選項改 `useWebWorker: false` 並同步更新 `imageCompress.test.ts` 的期望值,其餘不變。

- [x] **Step 10: Commit**

```powershell
git add -A
git commit -m "feat: add record sheet with create, edit and delete, record cards and FAB"
```

---

### Task 10: 快速記錄列與設定頁

**Files:**
- Create: `src/domain/quickRecord.ts`, `src/domain/quickRecord.test.ts`
- Create: `src/hooks/useQuickTypes.ts`
- Create: `src/components/record/QuickRecordBar.tsx`
- Create: `src/pages/more/QuickRecordSettingsPage.tsx`
- Modify: `src/pages/MorePage.tsx`, `src/app/router.tsx`, `src/pages/HomePage.tsx`
- Create: `tests/e2e/quick.spec.ts`

**Interfaces:**
- Consumes:`settingsRepo` + `SETTING_KEYS.quickRecordTypes`(M0)、`defaultQuickTypes`(Task 8)、`listRecordTypes` / `getRecordType`(Task 6)、`useRecordSheet`(Task 9)、`ChoiceChips`;shadcn `Checkbox`、`Label`、`Button`。
- Produces:
  - 設定值形狀:`quickRecordTypes = { dog?: string[]; cat?: string[] }`(依物種分開)
  - `resolveQuickTypes(stored: unknown, species: Species, known: string[]): string[]`
  - `useQuickTypes(species): { codes: string[]; loading: boolean; setCodes(next: string[] | ((current: string[]) => string[])): Promise<void> }`(寫入序列化,避免連續切換遺失更新)
  - `<QuickRecordBar pet />`(`role="group"`,`aria-label="快速記錄"`)
  - 路由 `/more/quick-record`

- [x] **Step 1: 寫失敗測試**

`src/domain/quickRecord.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { resolveQuickTypes } from "@/domain/quickRecord";

const known = ["feeding", "water", "weight", "poop", "pee", "litter_clean", "medication", "skin", "outing", "vet_visit", "note"];

describe("resolveQuickTypes", () => {
  it("uses species defaults when nothing is stored", () => {
    expect(resolveQuickTypes(null, "dog", known)).toEqual(["feeding", "water", "poop", "pee", "outing"]);
    expect(resolveQuickTypes(undefined, "cat", known)).toEqual(["feeding", "water", "litter_clean", "poop", "pee"]);
  });

  it("uses the stored list for that species and drops unknown codes", () => {
    const stored = { dog: ["weight", "ghost", "water"], cat: ["note"] };
    expect(resolveQuickTypes(stored, "dog", known)).toEqual(["weight", "water"]);
    expect(resolveQuickTypes(stored, "cat", known)).toEqual(["note"]);
  });

  it("falls back to defaults when the stored shape is malformed", () => {
    expect(resolveQuickTypes({ dog: "water" }, "dog", known)).toEqual(["feeding", "water", "poop", "pee", "outing"]);
    expect(resolveQuickTypes(["water"], "dog", known)).toEqual(["feeding", "water", "poop", "pee", "outing"]);
  });

  it("allows an empty list when the user unticked everything", () => {
    expect(resolveQuickTypes({ dog: [] }, "dog", known)).toEqual([]);
  });
});
```

`tests/e2e/quick.spec.ts`:
```ts
import { expect, test } from "@playwright/test";

test("quick record bar records with defaults and follows the settings page", async ({ page }) => {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill("小黑");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);

  await page.goto("/");
  const bar = page.getByRole("group", { name: "快速記錄" });
  await expect(bar.getByRole("button", { name: "飲水" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "體重" })).toHaveCount(0);

  await bar.getByRole("button", { name: "飲水" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("飲水");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /飲水.*100 ml/ })).toBeVisible();

  await page.goto("/more/quick-record");
  await page.getByRole("checkbox", { name: "飲水" }).click();
  await page.getByRole("checkbox", { name: "體重" }).click();

  await page.goto("/");
  await expect(bar.getByRole("button", { name: "飲水" })).toHaveCount(0);
  await expect(bar.getByRole("button", { name: "體重" })).toBeVisible();
});
```

- [x] **Step 2: 執行,確認失敗**

```powershell
npm run test
```
Expected: FAIL,找不到 `@/domain/quickRecord`。

- [x] **Step 3: 實作 domain 與 hook**

`src/domain/quickRecord.ts`:
```ts
import type { Species } from "@/data/types";
import { defaultQuickTypes } from "./pet";

/** Stored under SETTING_KEYS.quickRecordTypes. */
export type QuickTypeSettings = Partial<Record<Species, string[]>>;

function storedList(stored: unknown, species: Species): string[] | undefined {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return undefined;
  const list = (stored as Record<string, unknown>)[species];
  if (!Array.isArray(list)) return undefined;
  return list.filter((x): x is string => typeof x === "string");
}

/** The quick-record codes for a species: the user's list if stored, else the defaults; unknown codes dropped. */
export function resolveQuickTypes(stored: unknown, species: Species, known: string[]): string[] {
  const list = storedList(stored, species) ?? defaultQuickTypes(species);
  return list.filter((code) => known.includes(code));
}
```

`src/hooks/useQuickTypes.ts`:
```ts
import { useLiveQuery } from "dexie-react-hooks";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import type { Species } from "@/data/types";
import { type QuickTypeSettings, resolveQuickTypes } from "@/domain/quickRecord";
import { listRecordTypes } from "@/record-types";

// Serialises setCodes calls across renders/hook instances so a second rapid toggle
// always builds on the result of the first, instead of racing it with a stale read.
let queue: Promise<void> = Promise.resolve();

export function useQuickTypes(species: Species): {
  codes: string[];
  loading: boolean;
  setCodes: (next: string[] | ((current: string[]) => string[])) => Promise<void>;
} {
  const stored = useLiveQuery(() => settingsRepo.get<QuickTypeSettings | null>(SETTING_KEYS.quickRecordTypes, null), []);
  const known = listRecordTypes().map((d) => d.code);
  const loading = stored === undefined;
  const codes = loading ? [] : resolveQuickTypes(stored, species, known);
  return {
    codes,
    loading,
    setCodes(next) {
      const run = async () => {
        const stored = await settingsRepo.get<QuickTypeSettings>(SETTING_KEYS.quickRecordTypes, {});
        const current = resolveQuickTypes(stored, species, known);
        const resolved = typeof next === "function" ? next(current) : next;
        await settingsRepo.set(SETTING_KEYS.quickRecordTypes, { ...stored, [species]: resolved });
      };
      queue = queue.then(run, run);
      return queue;
    },
  };
}
```

- [x] **Step 4: 執行單元測試**

```powershell
npm run test
```
Expected: quickRecord 4 通過。

- [x] **Step 5: 快速記錄列**

`src/components/record/QuickRecordBar.tsx`:
```tsx
import { SlidersHorizontal } from "lucide-react";
import { Link } from "react-router";
import type { Pet } from "@/data/types";
import { useQuickTypes } from "@/hooks/useQuickTypes";
import { CATEGORY_CLASS, getRecordType } from "@/record-types";
import { useRecordSheet } from "./RecordSheetProvider";

export function QuickRecordBar({ pet }: { pet: Pet }) {
  const { codes } = useQuickTypes(pet.species);
  const sheet = useRecordSheet();
  return (
    <div role="group" aria-label="快速記錄" className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1">
      {codes.map((code) => {
        const def = getRecordType(code);
        if (!def) return null;
        const Icon = def.icon;
        return (
          <button
            key={code}
            type="button"
            onClick={() => sheet.openCreate(code, pet.id)}
            className="flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-pill border border-border bg-card px-4 text-sm font-semibold text-foreground shadow-card transition-colors active:bg-muted"
          >
            <Icon size={18} aria-hidden="true" className={CATEGORY_CLASS[def.category].text} />
            {def.label}
          </button>
        );
      })}
      <Link
        to="/more/quick-record"
        aria-label="快速記錄設定"
        className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-pill border border-border bg-card text-muted-foreground transition-colors active:bg-muted"
      >
        <SlidersHorizontal size={18} aria-hidden="true" />
      </Link>
    </div>
  );
}
```

- [x] **Step 6: 設定頁**

`src/pages/more/QuickRecordSettingsPage.tsx`:
```tsx
import { useState } from "react";
import { TopBar } from "@/app/TopBar";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import type { Species } from "@/data/types";
import { SPECIES_LABEL, defaultQuickTypes } from "@/domain/pet";
import { useQuickTypes } from "@/hooks/useQuickTypes";
import { CATEGORY_CLASS, type RecordTypeDef, listRecordTypes } from "@/record-types";

function TypeList({ title, defs, codes, onToggle }: { title: string; defs: RecordTypeDef[]; codes: string[]; onToggle: (code: string) => void }) {
  if (defs.length === 0) return null;
  return (
    <section>
      <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{title}</h2>
      <ul className="overflow-hidden rounded-card bg-card shadow-card">
        {defs.map((def) => {
          const Icon = def.icon;
          const id = `qt-${def.code}`;
          return (
            <li key={def.code} className="flex min-h-12 items-center gap-3 border-b border-border px-4 last:border-b-0">
              <Checkbox id={id} checked={codes.includes(def.code)} onCheckedChange={() => onToggle(def.code)} className="size-5" />
              <Label htmlFor={id} className="flex min-h-12 flex-1 cursor-pointer items-center gap-2 text-base font-normal">
                <Icon size={18} aria-hidden="true" className={CATEGORY_CLASS[def.category].text} />
                {def.label}
              </Label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function QuickRecordSettingsPage() {
  const [species, setSpecies] = useState<Species>("dog");
  const { codes, loading, setCodes } = useQuickTypes(species);
  const all = listRecordTypes();
  const forSpecies = listRecordTypes(species);
  const others = all.filter((d) => !d.species.includes(species));

  function toggle(code: string) {
    void setCodes((current) => {
      const next = current.includes(code) ? current.filter((c) => c !== code) : [...current, code];
      // Keep registry order so the bar is stable.
      return all.map((d) => d.code).filter((c) => next.includes(c));
    });
  }

  return (
    <>
      <TopBar title="快速記錄設定" back />
      <main className="space-y-5 px-4">
        <ChoiceChips
          ariaLabel="物種"
          options={(["dog", "cat"] as const).map((s) => ({ value: s, label: SPECIES_LABEL[s] }))}
          value={species}
          onChange={(v) => v && setSpecies(v)}
        />
        <p className="px-1 text-sm text-muted-foreground">勾選的型別會出現在首頁的快速記錄列;狗與貓分開設定。</p>
        {!loading && (
          <>
            <TypeList title="適用型別" defs={forSpecies} codes={codes} onToggle={toggle} />
            <TypeList title="其他物種的型別(手動開啟)" defs={others} codes={codes} onToggle={toggle} />
            <Button variant="outline" className="h-11 rounded-pill" onClick={() => void setCodes(defaultQuickTypes(species))}>
              恢復預設
            </Button>
          </>
        )}
      </main>
    </>
  );
}
```

- [x] **Step 7: 接線**

`src/pages/MorePage.tsx` 的 `ROWS` 改為:
```tsx
const ROWS: Row[] = [
  { to: "/more/pets", label: "寵物", icon: PawPrint, hint: "新增、編輯、封存" },
  { to: "/more/quick-record", label: "快速記錄設定", icon: SlidersHorizontal, hint: "快速記錄列顯示哪些型別" },
];
```
並把 import 改為 `import { ChevronRight, PawPrint, SlidersHorizontal, type LucideIcon } from "lucide-react";`。

`src/app/router.tsx` 的 `more.children` 加一行(放在 `pets/:petId` 之後):
```tsx
          { path: "quick-record", element: <QuickRecordSettingsPage /> },
```
並加 `import QuickRecordSettingsPage from "@/pages/more/QuickRecordSettingsPage";`。

`src/pages/HomePage.tsx`:在 `<PetSwitcher ... />` 之後、`<section>` 之前插入:
```tsx
        {pet ? (
          <QuickRecordBar pet={pet} />
        ) : (
          <p className="px-1 text-sm text-muted-foreground">選擇一隻寵物即可使用快速記錄。</p>
        )}
```
並加 `import { QuickRecordBar } from "@/components/record/QuickRecordBar";`。

- [x] **Step 8: 執行**

```powershell
npm run typecheck
npm run test
npm run test:e2e
```
Expected: 全過;`quick.spec` 1 個通過。

- [x] **Step 9: Commit**

```powershell
git add -A
git commit -m "feat: add quick record bar with per-species settings page"
```

---

### Task 11: 日曆(月曆色點、當日清單、時間軸與型別篩選)

**Files:**
- Create: `src/domain/calendar.ts`, `src/domain/calendar.test.ts`
- Modify: `src/pages/CalendarPage.tsx`(整檔覆蓋)
- Create: `tests/e2e/calendar.spec.ts`

**Interfaces:**
- Consumes:`recordRepo.listBetween`(Task 1)、`dayKey`、`dayRangeIso`、`fromDayKey`(Task 1)、`getRecordType` / `listRecordTypes` / `CATEGORY_CLASS` / `Category`(Task 2–6)、`RecordCard`、`Fab`、`useRecordSheet`(Task 9)、`useCurrentPet`(Task 8)、`CategoryDot`(Task 2)、`ChoiceChips`。
- Produces(純函式):
  - `monthGrid(year, month): MonthCell[]`(`month` 1–12;42 格,週日起)`MonthCell = { key: string; day: number; inMonth: boolean }`
  - `monthRange(year, month): { from: string; to: string }`(42 格頭尾兩天的 ISO 邊界)
  - `shiftMonth(year, month, delta): { year; month }`、`monthTitle(year, month): string`(`"2026 年 9 月"`)
  - `groupByDay<T extends { occurredAt: string }>(records: T[]): Map<string, T[]>`(保留輸入順序)
  - `categoryDots(records, categoryOf, max = 4): Map<string, Category[]>`
  - `dayHeading(dayKey, today: Date): string`(`"今天 · 9月17日 週四"`、`"昨天 · …"`、`"9月15日 週二"`)

- [x] **Step 1: 寫失敗測試**

`src/domain/calendar.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { categoryDots, dayHeading, groupByDay, monthGrid, monthRange, monthTitle, shiftMonth } from "@/domain/calendar";

function rec(occurredAt: string, type: string): PetRecord {
  return { id: occurredAt + type, petId: "p", type, occurredAt, photoIds: [], payload: {}, source: "manual", createdAt: "", updatedAt: "" };
}

describe("calendar domain", () => {
  it("monthGrid has 42 cells starting on Sunday", () => {
    const cells = monthGrid(2026, 9); // 2026-09-01 is a Tuesday
    expect(cells).toHaveLength(42);
    expect(cells[0]).toEqual({ key: "2026-08-30", day: 30, inMonth: false });
    expect(cells[2]).toEqual({ key: "2026-09-01", day: 1, inMonth: true });
    expect(cells[41].key).toBe("2026-10-10");
    expect(cells.filter((c) => c.inMonth)).toHaveLength(30);
  });

  it("monthRange covers the grid, shiftMonth wraps years, monthTitle formats", () => {
    const { from, to } = monthRange(2026, 9);
    expect(from).toBe(new Date(2026, 7, 30).toISOString());
    expect(to).toBe(new Date(2026, 9, 10, 23, 59, 59, 999).toISOString());
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(monthTitle(2026, 9)).toBe("2026 年 9 月");
  });

  it("groupByDay keys by local day and keeps order", () => {
    const a = rec(new Date(2026, 8, 17, 8).toISOString(), "water");
    const b = rec(new Date(2026, 8, 17, 20).toISOString(), "poop");
    const c = rec(new Date(2026, 8, 16, 9).toISOString(), "water");
    const g = groupByDay([b, a, c]);
    expect([...g.keys()]).toEqual(["2026-09-17", "2026-09-16"]);
    expect(g.get("2026-09-17")).toEqual([b, a]);
  });

  it("categoryDots dedupes categories per day and caps the count", () => {
    const day = new Date(2026, 8, 17, 8).toISOString();
    const cat = (t: string) => ({ water: "feeding", feeding: "feeding", poop: "health", skin: "health", medication: "medical", outing: "activity", litter_clean: "grooming" })[t] as never;
    const dots = categoryDots([rec(day, "water"), rec(day, "feeding"), rec(day, "poop"), rec(day, "medication"), rec(day, "outing"), rec(day, "litter_clean"), rec(day, "ghost")], cat, 4);
    expect(dots.get("2026-09-17")).toEqual(["feeding", "health", "medical", "activity"]);
  });

  it("dayHeading marks today and yesterday", () => {
    const today = new Date(2026, 8, 17);
    expect(dayHeading("2026-09-17", today)).toBe("今天 · 9月17日 週四");
    expect(dayHeading("2026-09-16", today)).toBe("昨天 · 9月16日 週三");
    expect(dayHeading("2026-09-01", today)).toBe("9月1日 週二");
  });
});
```

`tests/e2e/calendar.spec.ts`:
```ts
import { expect, test } from "@playwright/test";

test("calendar shows a dot and the day list, timeline filters by type", async ({ page }) => {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill("小黑");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);

  await page.goto("/");
  await page.getByRole("group", { name: "快速記錄" }).getByRole("button", { name: "飲水" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /飲水.*100 ml/ })).toBeVisible();

  const now = new Date();
  const todayLabel = `${now.getMonth() + 1}月${now.getDate()}日`;

  await page.goto("/calendar");
  const todayCell = page.getByRole("button", { name: todayLabel, exact: true });
  await expect(todayCell.locator("[data-category]")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: /今天/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /飲水.*100 ml/ })).toBeVisible();

  await page.getByRole("radio", { name: "時間軸" }).click();
  await expect(page.getByRole("heading", { name: /今天/ })).toBeVisible();
  await page.getByRole("radio", { name: "體重" }).click();
  await expect(page.getByRole("button", { name: /飲水.*100 ml/ })).toHaveCount(0);
  await page.getByRole("radio", { name: "全部" }).click();
  await expect(page.getByRole("button", { name: /飲水.*100 ml/ })).toBeVisible();
});
```

- [x] **Step 2: 執行,確認失敗**

```powershell
npm run test
```
Expected: FAIL,找不到 `@/domain/calendar`。

- [x] **Step 3: 實作 domain/calendar.ts**

`src/domain/calendar.ts`:
```ts
import type { PetRecord } from "@/data/types";
import type { Category } from "@/record-types/types";
import { dayKey, dayRangeIso, fromDayKey } from "./time";

export interface MonthCell {
  key: string;
  day: number;
  inMonth: boolean;
}

/** 6 weeks x 7 days, Sunday first, covering the given month (1-12). */
export function monthGrid(year: number, month: number): MonthCell[] {
  const first = new Date(year, month - 1, 1);
  const start = new Date(year, month - 1, 1 - first.getDay());
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    return { key: dayKey(d), day: d.getDate(), inMonth: d.getMonth() === month - 1 };
  });
}

export function monthRange(year: number, month: number): { from: string; to: string } {
  const cells = monthGrid(year, month);
  return { from: dayRangeIso(cells[0].key).from, to: dayRangeIso(cells[41].key).to };
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const d = new Date(year, month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

export function monthTitle(year: number, month: number): string {
  return `${year} 年 ${month} 月`;
}

export function groupByDay<T extends { occurredAt: string }>(records: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of records) {
    const key = dayKey(r.occurredAt);
    const list = map.get(key);
    if (list) list.push(r);
    else map.set(key, [r]);
  }
  return map;
}

/** Distinct categories per day in first-seen order, at most `max`. Unknown types are skipped. */
export function categoryDots(records: PetRecord[], categoryOf: (type: string) => Category | undefined, max = 4): Map<string, Category[]> {
  const map = new Map<string, Category[]>();
  for (const r of records) {
    const cat = categoryOf(r.type);
    if (!cat) continue;
    const key = dayKey(r.occurredAt);
    const list = map.get(key) ?? [];
    if (!list.includes(cat) && list.length < max) list.push(cat);
    map.set(key, list);
  }
  return map;
}

const WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"];

export function dayHeading(key: string, today: Date): string {
  const d = fromDayKey(key);
  const base = `${d.getMonth() + 1}月${d.getDate()}日 週${WEEKDAY[d.getDay()]}`;
  const todayKey = dayKey(today);
  if (key === todayKey) return `今天 · ${base}`;
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (key === dayKey(yesterday)) return `昨天 · ${base}`;
  return base;
}
```

- [x] **Step 4: 執行單元測試**

```powershell
npm run test
```
Expected: calendar 5 通過。

- [x] **Step 5: CalendarPage**

`src/pages/CalendarPage.tsx`(整檔覆蓋):
```tsx
import { useLiveQuery } from "dexie-react-hooks";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { TopBar } from "@/app/TopBar";
import { CategoryDot } from "@/components/CategoryDot";
import { EmptyState } from "@/components/EmptyState";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Fab } from "@/components/record/Fab";
import { RecordCard } from "@/components/record/RecordCard";
import { useRecordSheet } from "@/components/record/RecordSheetProvider";
import { recordRepo } from "@/data/repos/recordRepo";
import type { PetRecord } from "@/data/types";
import { categoryDots, dayHeading, groupByDay, monthGrid, monthRange, monthTitle, shiftMonth } from "@/domain/calendar";
import { ALL_PETS } from "@/domain/pet";
import { dayKey, nowIso } from "@/domain/time";
import { useCurrentPet } from "@/hooks/usePets";
import { getRecordType, listRecordTypes } from "@/record-types";

type Mode = "month" | "timeline";
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
const TIMELINE_STEP_DAYS = 90;

export default function CalendarPage() {
  const { pets, selection, pet, loading } = useCurrentPet();
  const sheet = useRecordSheet();
  const today = new Date();
  const [mode, setMode] = useState<Mode>("month");
  const [ym, setYm] = useState({ year: today.getFullYear(), month: today.getMonth() + 1 });
  const [selectedDay, setSelectedDay] = useState(dayKey(today));
  const [typeFilter, setTypeFilter] = useState("all");
  const [timelineDays, setTimelineDays] = useState(TIMELINE_STEP_DAYS);

  const petQuery = selection === ALL_PETS ? null : selection;
  const petName = (r: PetRecord) => (selection === ALL_PETS ? pets.find((p) => p.id === r.petId)?.name : undefined);

  function goToMonth(delta: number) {
    const next = shiftMonth(ym.year, ym.month, delta);
    setYm(next);
    const isCurrentMonth = next.year === today.getFullYear() && next.month === today.getMonth() + 1;
    setSelectedDay(isCurrentMonth ? dayKey(today) : `${next.year}-${String(next.month).padStart(2, "0")}-01`);
  }

  const monthRecords = useLiveQuery(() => {
    if (!selection || mode !== "month") return Promise.resolve([] as PetRecord[]);
    const { from, to } = monthRange(ym.year, ym.month);
    return recordRepo.listBetween(petQuery, from, to);
  }, [selection, mode, ym.year, ym.month]);

  const timelineRecords = useLiveQuery(() => {
    if (!selection || mode !== "timeline") return Promise.resolve([] as PetRecord[]);
    const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - timelineDays).toISOString();
    return recordRepo.listBetween(petQuery, from, nowIso());
  }, [selection, mode, timelineDays]);

  const cells = useMemo(() => monthGrid(ym.year, ym.month), [ym]);
  const dots = useMemo(() => categoryDots(monthRecords ?? [], (t) => getRecordType(t)?.category), [monthRecords]);
  const byDay = useMemo(() => groupByDay(monthRecords ?? []), [monthRecords]);
  const dayRecords = byDay.get(selectedDay) ?? [];

  const filterOptions = [{ value: "all", label: "全部" }, ...listRecordTypes(pet?.species).map((d) => ({ value: d.code, label: d.label }))];
  const timelineGroups = useMemo(() => {
    const filtered = (timelineRecords ?? []).filter((r) => typeFilter === "all" || r.type === typeFilter);
    return [...groupByDay(filtered.slice().reverse()).entries()];
  }, [timelineRecords, typeFilter]);

  if (loading) return <TopBar title="日曆" />;

  return (
    <>
      <TopBar title="日曆" />
      <main className="space-y-4 px-4">
        <ChoiceChips ariaLabel="檢視模式" options={[{ value: "month", label: "月曆" }, { value: "timeline", label: "時間軸" }]} value={mode} onChange={(v) => v && setMode(v)} />

        {mode === "month" && (
          <>
            <div className="flex items-center justify-between">
              <button type="button" aria-label="上個月" onClick={() => goToMonth(-1)} className="flex size-11 cursor-pointer items-center justify-center rounded-pill active:bg-muted">
                <ChevronLeft size={24} />
              </button>
              <div className="flex items-center gap-2">
                <h2 className="font-heading text-lg">{monthTitle(ym.year, ym.month)}</h2>
                <button
                  type="button"
                  onClick={() => {
                    setYm({ year: today.getFullYear(), month: today.getMonth() + 1 });
                    setSelectedDay(dayKey(today));
                  }}
                  className="h-11 cursor-pointer rounded-pill bg-primary-soft px-4 text-sm font-semibold text-primary-foreground"
                >
                  今天
                </button>
              </div>
              <button type="button" aria-label="下個月" onClick={() => goToMonth(1)} className="flex size-11 cursor-pointer items-center justify-center rounded-pill active:bg-muted">
                <ChevronRight size={24} />
              </button>
            </div>

            <div className="rounded-card bg-card p-2 shadow-card">
              <div className="grid grid-cols-7 text-center text-xs font-semibold text-muted-foreground">
                {WEEKDAYS.map((w) => (
                  <div key={w} className="py-1">
                    {w}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {cells.map((cell) => {
                  const isToday = cell.key === dayKey(today);
                  const selected = cell.key === selectedDay;
                  const d = cell.key.split("-");
                  return (
                    <button
                      key={cell.key}
                      type="button"
                      aria-label={`${Number(d[1])}月${Number(d[2])}日`}
                      aria-pressed={selected}
                      onClick={() => setSelectedDay(cell.key)}
                      className={`flex min-h-12 cursor-pointer flex-col items-center justify-start gap-1 rounded-control py-1 transition-colors ${
                        selected ? "bg-primary-soft" : "active:bg-muted"
                      } ${cell.inMonth ? "text-foreground" : "text-muted-foreground/60"}`}
                    >
                      <span className={`flex size-7 items-center justify-center rounded-pill text-sm ${isToday ? "bg-primary font-semibold text-primary-foreground" : ""}`}>{cell.day}</span>
                      <span className="flex h-2 gap-0.5">
                        {(dots.get(cell.key) ?? []).map((c) => (
                          <span key={c} data-category={c}>
                            <CategoryDot category={c} size={6} />
                          </span>
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <section>
              <h2 className="mb-2 px-1 font-heading text-base">{dayHeading(selectedDay, today)}</h2>
              {dayRecords.length === 0 ? (
                <p className="px-1 text-sm text-muted-foreground">這天沒有紀錄。</p>
              ) : (
                <ul className="space-y-3">
                  {dayRecords.map((r) => (
                    <li key={r.id}>
                      <RecordCard record={r} petName={petName(r)} onClick={() => sheet.openEdit(r)} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}

        {mode === "timeline" && (
          <>
            <ChoiceChips ariaLabel="型別篩選" options={filterOptions} value={typeFilter} onChange={(v) => setTypeFilter(v ?? "all")} />
            {timelineRecords && timelineGroups.length === 0 && <EmptyState icon={CalendarDays} title="這段期間沒有紀錄" description={`最近 ${timelineDays} 天`} />}
            {timelineGroups.map(([key, list]) => (
              <section key={key}>
                <h2 className="mb-2 px-1 font-heading text-base">{dayHeading(key, today)}</h2>
                <ul className="space-y-3">
                  {list.map((r) => (
                    <li key={r.id}>
                      <RecordCard record={r} petName={petName(r)} onClick={() => sheet.openEdit(r)} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <button
              type="button"
              onClick={() => setTimelineDays((d) => d + TIMELINE_STEP_DAYS)}
              className="h-11 w-full cursor-pointer rounded-pill border border-border bg-card text-sm font-semibold transition-colors active:bg-muted"
            >
              載入更早(目前顯示最近 {timelineDays} 天)
            </button>
          </>
        )}
      </main>
      {pets.length > 0 && <Fab onClick={() => sheet.openTypePicker(pet ? pet.id : null)} />}
    </>
  );
}
```

說明:
- 月曆的紀錄查詢用 42 格的頭尾當範圍,跨月的格子也有色點。
- 時間軸把 `listBetween`(升冪)反轉成降冪後再分組,所以最新的一天在最上面、同一天內最新的在最上面。
- `data-category` 屬性是給 e2e 數色點用的,沒有樣式作用。

- [x] **Step 6: 執行**

```powershell
npm run typecheck
npm run test
npm run test:e2e
```
Expected: 全過;`calendar.spec` 1 個通過。

- [x] **Step 7: Commit**

```powershell
git add -A
git commit -m "feat: add calendar month view with category dots and filtered timeline"
```

---

### Task 12: 備份與還原(zip 打包、驗證、交易式還原、Web Share)

**Files:**
- Create: `src/domain/backup/schema.ts`
- Create: `src/domain/backup/pack.ts`, `src/domain/backup/unpack.ts`, `src/domain/backup/backup.test.ts`
- Create: `src/data/repos/backupRepo.ts`, `src/data/repos/backupRepo.test.ts`
- Modify: `src/data/repos/photoRepo.ts`(加 `rowFromBytes`,見下)
- Create: `src/platform/share.ts`, `src/platform/share.test.ts`
- Create: `src/pages/more/BackupPage.tsx`
- Modify: `src/pages/MorePage.tsx`, `src/app/router.tsx`
- Create: `tests/e2e/backup.spec.ts`

**Interfaces:**
- Consumes:`db`、`SCHEMA_VERSION`(Task 1;`backupRepo` 再匯出給 UI 用)、`photoRepo.listAll` 與新加的 `photoRepo.rowFromBytes(meta, bytes)`(照片列存 bytes,不可直接讀寫 `db.photos` 的 `blob`)、`payloadSchemasByCode`(Task 2)、`settingsRepo` + `SETTING_KEYS.lastBackupAt`(M0)、`dayKey`、`timeLabel`、`nowIso`(Task 1 / 9)、`ConfirmDialog`(Task 8)。
- Produces:
  - `petSchema`、`recordSchema`、`photoMetaSchema`、`settingSchema`、`manifestSchema`、`backupDataSchema`;型別 `BackupData`、`BackupManifest`、`PhotoMeta`
  - `packBackup(data: BackupData, photos: Map<string, Uint8Array>, exportedAt: string, schemaVersion: number): Uint8Array`
  - `backupFileName(exportedAt: string): string`(`pet-health-backup-YYYY-MM-DD.zip`)
  - `unpackBackup(bytes: Uint8Array, payloadSchemas: Record<string, ZodType>): { ok: true; bundle: BackupBundle } | { ok: false; errors: string[] }`;`BackupBundle = { manifest; data; photos: Map<string, Uint8Array> }`
  - `backupRepo.exportAll(): Promise<{ data: BackupData; photos: Map<string, Uint8Array> }>`(略過沒有任何未刪除紀錄或寵物引用的孤兒照片)
  - `backupRepo.replaceAll(data, photos): Promise<void>`(單一交易:清空 4 張表再寫入;任何錯誤整體回滾)
  - `canShareFiles(): boolean`、`shareOrDownload(file: File): Promise<"shared" | "downloaded" | "cancelled">`
  - 路由 `/more/backup`;還原用的檔案輸入 `id="restore-file"`(e2e 依此選檔)

- [x] **Step 1: 寫失敗測試(domain)**

`src/domain/backup/backup.test.ts`:
```ts
import { strFromU8, unzipSync, zipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { backupFileName, packBackup } from "@/domain/backup/pack";
import type { BackupData } from "@/domain/backup/schema";
import { unpackBackup } from "@/domain/backup/unpack";

const now = "2026-09-17T01:02:03.000Z";
const data: BackupData = {
  pets: [{ id: "p1", name: "小黑", species: "dog", sex: "male", chipHistory: [], anniversaries: [], createdAt: now, updatedAt: now }],
  records: [
    { id: "r1", petId: "p1", type: "water", occurredAt: now, photoIds: ["ph1"], payload: { amountMl: 100 }, source: "manual", createdAt: now, updatedAt: now },
    { id: "r2", petId: "p1", type: "future_type", occurredAt: now, photoIds: [], payload: { x: 1 }, source: "manual", createdAt: now, updatedAt: now },
  ],
  photos: [{ id: "ph1", width: 10, height: 10, byteSize: 3, createdAt: now }],
  settings: [{ key: "currentPetId", value: "p1" }],
};
const photos = new Map([["ph1", new Uint8Array([1, 2, 3])]]);
const schemas = { water: z.object({ amountMl: z.int().min(1) }) };

describe("backup pack/unpack", () => {
  it("names the file by export day", () => {
    expect(backupFileName(new Date(2026, 8, 17, 9).toISOString())).toBe("pet-health-backup-2026-09-17.zip");
  });

  it("packs manifest, data and photos and unpacks them back", () => {
    const zip = packBackup(data, photos, now, 2);
    const files = unzipSync(zip);
    expect(Object.keys(files).sort()).toEqual(["data.json", "manifest.json", "photos/ph1.jpg"]);
    const manifest = JSON.parse(strFromU8(files["manifest.json"]));
    expect(manifest).toEqual({ app: "pet-health", schemaVersion: 2, exportedAt: now, counts: { pets: 1, records: 2, photos: 1 } });

    const result = unpackBackup(zip, schemas);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bundle.data).toEqual(data);
      expect([...result.bundle.photos.get("ph1")!]).toEqual([1, 2, 3]);
      expect(result.bundle.manifest.counts.records).toBe(2);
    }
  });

  it("rejects non-zip input and missing entries", () => {
    const bad = unpackBackup(new Uint8Array([1, 2, 3, 4]), schemas);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]).toContain("不是有效的備份檔");

    const noData = unpackBackup(zipSync({ "manifest.json": strToU8("{}") }), schemas);
    expect(noData.ok).toBe(false);
    if (!noData.ok) expect(noData.errors.join("\n")).toContain("data.json");
  });

  it("reports payload, reference and photo errors with locations", () => {
    const broken: BackupData = {
      ...data,
      records: [
        { ...data.records[0], payload: { amountMl: 0 } },
        { ...data.records[1], id: "r3", petId: "nope" },
      ],
    };
    const zip = packBackup(broken, new Map(), now, 2);
    const result = unpackBackup(zip, schemas);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((e) => e.startsWith("records[0]") && e.includes("water"))).toBe(true);
      expect(result.errors.some((e) => e.startsWith("records[1]") && e.includes("nope"))).toBe(true);
      expect(result.errors.some((e) => e.includes("photos/ph1.jpg"))).toBe(true);
    }
  });

  it("rejects a manifest from another app or bad schema rows", () => {
    const zip = zipSync({
      "manifest.json": strToU8(JSON.stringify({ app: "other", schemaVersion: 1, exportedAt: now, counts: { pets: 0, records: 0, photos: 0 } })),
      "data.json": strToU8(JSON.stringify({ pets: [{ id: "p" }], records: [], photos: [], settings: [] })),
    });
    const result = unpackBackup(zip, schemas);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((e) => e.startsWith("manifest"))).toBe(true);
      expect(result.errors.some((e) => e.startsWith("data"))).toBe(true);
    }
  });
});
```

`src/data/repos/backupRepo.test.ts`:
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { backupRepo } from "@/data/repos/backupRepo";
import { petRepo } from "@/data/repos/petRepo";
import { photoRepo } from "@/data/repos/photoRepo";
import { recordRepo } from "@/data/repos/recordRepo";
import { settingsRepo } from "@/data/repos/settingsRepo";

async function clearAll() {
  await Promise.all([db.pets.clear(), db.records.clear(), db.photos.clear(), db.settings.clear()]);
}

describe("backupRepo", () => {
  beforeEach(clearAll);

  it("exports every table and skips orphan photos", async () => {
    const pet = await petRepo.create({ name: "A", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const used = await photoRepo.add(new Blob([new Uint8Array([9])]), 1, 1);
    await photoRepo.add(new Blob([new Uint8Array([8])]), 1, 1); // orphan
    await recordRepo.add({ petId: pet.id, type: "water", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [used.id], payload: { amountMl: 1 }, source: "manual" });
    await settingsRepo.set("currentPetId", pet.id);

    const { data, photos } = await backupRepo.exportAll();
    expect(data.pets).toHaveLength(1);
    expect(data.records).toHaveLength(1);
    expect(data.photos.map((p) => p.id)).toEqual([used.id]);
    expect([...photos.get(used.id)!]).toEqual([9]);
    expect(data.settings).toEqual([{ key: "currentPetId", value: pet.id }]);
  });

  it("replaceAll wipes existing data and writes the bundle", async () => {
    await petRepo.create({ name: "OLD", species: "cat", sex: "unknown", chipHistory: [], anniversaries: [] });
    const now = "2026-09-17T00:00:00.000Z";
    await backupRepo.replaceAll(
      {
        pets: [{ id: "p1", name: "NEW", species: "dog", sex: "male", chipHistory: [], anniversaries: [], createdAt: now, updatedAt: now }],
        records: [{ id: "r1", petId: "p1", type: "water", occurredAt: now, photoIds: ["ph1"], payload: { amountMl: 5 }, source: "import", createdAt: now, updatedAt: now }],
        photos: [{ id: "ph1", width: 2, height: 2, byteSize: 2, createdAt: now }],
        settings: [{ key: "currentPetId", value: "p1" }],
      },
      new Map([["ph1", new Uint8Array([1, 2])]]),
    );
    expect((await db.pets.toArray()).map((p) => p.name)).toEqual(["NEW"]);
    expect((await recordRepo.get("r1"))?.payload).toEqual({ amountMl: 5 });
    const photo = await photoRepo.get("ph1");
    expect(photo?.byteSize).toBe(2);
    expect(new Uint8Array(await photo!.blob.arrayBuffer())).toEqual(new Uint8Array([1, 2]));
    expect(await settingsRepo.get("currentPetId", null)).toBe("p1");
  });

  it("replaceAll rolls back completely when a write fails", async () => {
    const old = await petRepo.create({ name: "KEEP", species: "cat", sex: "unknown", chipHistory: [], anniversaries: [] });
    const now = "2026-09-17T00:00:00.000Z";
    const dup = { id: "same", petId: "p1", type: "water", occurredAt: now, photoIds: [], payload: {}, source: "import" as const, createdAt: now, updatedAt: now };
    await expect(
      backupRepo.replaceAll(
        { pets: [{ id: "p1", name: "NEW", species: "dog", sex: "male", chipHistory: [], anniversaries: [], createdAt: now, updatedAt: now }], records: [dup, dup], photos: [], settings: [] },
        new Map(),
      ),
    ).rejects.toThrow();
    expect((await db.pets.toArray()).map((p) => p.id)).toEqual([old.id]);
    expect(await db.records.count()).toBe(0);
  });
});
```

`src/platform/share.test.ts`:
```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { canShareFiles, shareOrDownload } from "@/platform/share";

const file = new File([new Uint8Array([1])], "x.zip", { type: "application/zip" });

describe("shareOrDownload", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shares when the browser can share files", async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share, canShare: () => true });
    expect(canShareFiles()).toBe(true);
    expect(await shareOrDownload(file)).toBe("shared");
    expect(share).toHaveBeenCalledWith({ files: [file], title: "x.zip" });
  });

  it("reports cancellation", async () => {
    vi.stubGlobal("navigator", { share: async () => { throw new DOMException("cancel", "AbortError"); }, canShare: () => true });
    expect(await shareOrDownload(file)).toBe("cancelled");
  });

  it("falls back to a download link without share support", async () => {
    vi.stubGlobal("navigator", {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined });
    expect(canShareFiles()).toBe(false);
    expect(await shareOrDownload(file)).toBe("downloaded");
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });
});
```

- [x] **Step 2: 寫失敗的 e2e**

`tests/e2e/backup.spec.ts`:
```ts
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

async function seed(page: Page) {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill("小黑");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);
  await page.goto("/");
  await page.getByRole("group", { name: "快速記錄" }).getByRole("button", { name: "飲水" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /飲水.*100 ml/ })).toBeVisible();
}

test("export, then restore in a fresh browser context", async ({ page, browser }) => {
  await seed(page);
  await page.goto("/more/backup");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "匯出備份" }).click()]);
  const zip = readFileSync((await download.path())!);
  expect(download.suggestedFilename()).toMatch(/^pet-health-backup-\d{4}-\d{2}-\d{2}\.zip$/);
  await expect(page.getByText(/上次備份:\d{4}-\d{2}-\d{2}/)).toBeVisible();

  const { baseURL, viewport, isMobile, hasTouch, deviceScaleFactor } = test.info().project.use;
  const fresh = await browser.newContext({ baseURL, viewport, isMobile, hasTouch, deviceScaleFactor });
  const page2 = await fresh.newPage();
  await page2.goto("/more/backup");
  await page2.setInputFiles("#restore-file", { name: "backup.zip", mimeType: "application/zip", buffer: zip });
  await expect(page2.getByText("1 隻寵物")).toBeVisible();
  await page2.getByRole("button", { name: "還原", exact: true }).click();
  await page2.getByRole("button", { name: "確定還原" }).click();
  await expect(page2).toHaveURL(/\/$/);
  await expect(page2.getByRole("button", { name: /飲水.*100 ml/ })).toBeVisible();
  await expect(page2.getByText("小黑").first()).toBeVisible();
  await fresh.close();
});

test("a corrupt file is rejected", async ({ page }) => {
  await page.goto("/more/backup");
  await page.setInputFiles("#restore-file", { name: "bad.zip", mimeType: "application/zip", buffer: Buffer.from("not a zip") });
  await expect(page.getByRole("alert")).toContainText("不是有效的備份檔");
  await expect(page.getByRole("button", { name: "還原", exact: true })).toHaveCount(0);
});
```

- [x] **Step 3: 執行,確認失敗**

```powershell
npm run test
```
Expected: FAIL,找不到 `@/domain/backup/*`、`@/data/repos/backupRepo`、`@/platform/share`。

- [x] **Step 4: 實作 schema、pack、unpack**

`src/domain/backup/schema.ts`:
```ts
import { z } from "zod";

const iso = z.iso.datetime({ offset: true });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const petSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  species: z.enum(["dog", "cat"]),
  photoId: z.string().optional(),
  birthday: day.optional(),
  homecomingDate: day.optional(),
  sex: z.enum(["male", "female", "unknown"]),
  breed: z.string().optional(),
  neutered: z.boolean().optional(),
  chip: z
    .object({ number: z.string(), brand: z.string().optional(), registeredAt: z.string().optional(), registeredBy: z.string().optional() })
    .optional(),
  chipHistory: z.array(z.object({ date: z.string(), event: z.string(), note: z.string().optional() })),
  mother: z
    .object({ chipNumber: z.string().optional(), breed: z.string().optional(), birthYear: z.number().optional(), litterNo: z.number().optional() })
    .optional(),
  anniversaries: z.array(z.object({ id: z.string(), name: z.string(), icon: z.string(), date: z.string(), remind: z.boolean() })),
  archivedAt: iso.optional(),
  createdAt: iso,
  updatedAt: iso,
  deletedAt: iso.optional(),
});

export const recordSchema = z.object({
  id: z.string().min(1),
  petId: z.string().min(1),
  type: z.string().min(1),
  occurredAt: iso,
  endedAt: iso.optional(),
  note: z.string().optional(),
  photoIds: z.array(z.string()),
  payload: z.record(z.string(), z.unknown()),
  source: z.enum(["manual", "todo", "import"]),
  scheduleId: z.string().optional(),
  occurrenceKey: z.string().optional(),
  createdAt: iso,
  updatedAt: iso,
  deletedAt: iso.optional(),
});

export const photoMetaSchema = z.object({
  id: z.string().min(1),
  width: z.int().min(1),
  height: z.int().min(1),
  byteSize: z.int().min(0),
  createdAt: iso,
});

export const settingSchema = z.object({ key: z.string().min(1), value: z.unknown() });

export const manifestSchema = z.object({
  app: z.literal("pet-health"),
  schemaVersion: z.int().min(1),
  exportedAt: iso,
  counts: z.object({ pets: z.int().min(0), records: z.int().min(0), photos: z.int().min(0) }),
});

export const backupDataSchema = z.object({
  pets: z.array(petSchema),
  records: z.array(recordSchema),
  photos: z.array(photoMetaSchema),
  settings: z.array(settingSchema),
});

export type BackupData = z.infer<typeof backupDataSchema>;
export type BackupManifest = z.infer<typeof manifestSchema>;
export type PhotoMeta = z.infer<typeof photoMetaSchema>;

export interface BackupBundle {
  manifest: BackupManifest;
  data: BackupData;
  photos: Map<string, Uint8Array>;
}
```

`src/domain/backup/pack.ts`:
```ts
import { type Zippable, strToU8, zipSync } from "fflate";
import { dayKey } from "@/domain/time";
import type { BackupData, BackupManifest } from "./schema";

export function backupFileName(exportedAt: string): string {
  return `pet-health-backup-${dayKey(exportedAt)}.zip`;
}

/** zip layout: manifest.json, data.json, photos/<id>.jpg (stored, not re-compressed). */
export function packBackup(data: BackupData, photos: Map<string, Uint8Array>, exportedAt: string, schemaVersion: number): Uint8Array {
  const manifest: BackupManifest = {
    app: "pet-health",
    schemaVersion,
    exportedAt,
    counts: { pets: data.pets.length, records: data.records.length, photos: photos.size },
  };
  const files: Zippable = {
    "manifest.json": strToU8(JSON.stringify(manifest)),
    "data.json": strToU8(JSON.stringify(data)),
  };
  for (const [id, bytes] of photos) files[`photos/${id}.jpg`] = [bytes, { level: 0 }];
  return zipSync(files);
}
```

`src/domain/backup/unpack.ts`:
```ts
import { strFromU8, unzipSync } from "fflate";
import type { ZodError, ZodType } from "zod";
import { type BackupBundle, backupDataSchema, manifestSchema } from "./schema";

export type UnpackResult = { ok: true; bundle: BackupBundle } | { ok: false; errors: string[] };

function issues(prefix: string, error: ZodError): string[] {
  return error.issues.map((i) => `${prefix}${i.path.length ? "." + i.path.join(".") : ""}: ${i.message}`);
}

function parseJson(bytes: Uint8Array | undefined, name: string): { value?: unknown; error?: string } {
  if (!bytes) return { error: `缺少 ${name}` };
  try {
    return { value: JSON.parse(strFromU8(bytes)) };
  } catch {
    return { error: `${name} 不是合法的 JSON` };
  }
}

/**
 * Validate a backup zip completely before anything touches the database.
 * payloadSchemas: record type code -> zod schema (from the registry). Unknown types are kept as-is.
 */
export function unpackBackup(bytes: Uint8Array, payloadSchemas: Record<string, ZodType>): UnpackResult {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    return { ok: false, errors: ["這不是有效的備份檔(無法解壓縮)"] };
  }

  const errors: string[] = [];
  const manifestJson = parseJson(files["manifest.json"], "manifest.json");
  const dataJson = parseJson(files["data.json"], "data.json");
  if (manifestJson.error) errors.push(manifestJson.error);
  if (dataJson.error) errors.push(dataJson.error);
  if (errors.length) return { ok: false, errors };

  const manifest = manifestSchema.safeParse(manifestJson.value);
  if (!manifest.success) errors.push(...issues("manifest", manifest.error));
  const data = backupDataSchema.safeParse(dataJson.value);
  if (!data.success) errors.push(...issues("data", data.error));
  if (!manifest.success || !data.success) return { ok: false, errors };

  const petIds = new Set(data.data.pets.map((p) => p.id));
  data.data.records.forEach((r, i) => {
    if (!petIds.has(r.petId)) errors.push(`records[${i}] (${r.type}): 找不到寵物 ${r.petId}`);
    const schema = payloadSchemas[r.type];
    if (schema) {
      const parsed = schema.safeParse(r.payload);
      if (!parsed.success) errors.push(...issues(`records[${i}] (${r.type}) payload`, parsed.error));
    }
  });

  const photos = new Map<string, Uint8Array>();
  for (const meta of data.data.photos) {
    const entry = files[`photos/${meta.id}.jpg`];
    if (!entry) errors.push(`缺少照片檔 photos/${meta.id}.jpg`);
    else photos.set(meta.id, entry);
  }

  if (errors.length) return { ok: false, errors };
  return { ok: true, bundle: { manifest: manifest.data, data: data.data, photos } };
}
```

- [x] **Step 5: 實作 backupRepo 與 share**

`src/data/repos/photoRepo.ts` — 在 `photoRepo` 物件內(`listAll` 之後)加入,因為 `photos` 表實際存的是 `bytes + type`(Task 1 的唯一偏離),還原時要寫同樣的列形狀:
```ts
  /** Row shape the photos table stores, for bulk restore; typed as Photo because the table is declared that way. */
  rowFromBytes(meta: Omit<Photo, "blob">, bytes: Uint8Array): Photo {
    const stored: StoredPhoto = { ...meta, bytes: bytes.slice().buffer, type: "image/jpeg" };
    return stored as unknown as Photo;
  },
```

`src/data/repos/backupRepo.ts`:
```ts
import { db } from "@/data/db";
import type { Pet, PetRecord, Photo, Setting } from "@/data/types";
import { photoRepo } from "@/data/repos/photoRepo";
import type { BackupData } from "@/domain/backup/schema";

// UI reads the schema version through the repo, never from @/data/db directly.
export { SCHEMA_VERSION } from "@/data/db";

export const backupRepo = {
  /** Everything in the four tables; photos only if some pet or record still points at them. */
  async exportAll(): Promise<{ data: BackupData; photos: Map<string, Uint8Array> }> {
    // photos go through photoRepo: the stored row keeps raw bytes, photoRepo rebuilds the Blob.
    const [pets, records, allPhotos, settings] = await Promise.all([db.pets.toArray(), db.records.toArray(), photoRepo.listAll(), db.settings.toArray()]);
    const referenced = new Set<string>();
    for (const p of pets) if (p.photoId) referenced.add(p.photoId);
    for (const r of records) if (!r.deletedAt) r.photoIds.forEach((id) => referenced.add(id));
    const kept = allPhotos.filter((p) => referenced.has(p.id));
    const photos = new Map<string, Uint8Array>();
    for (const p of kept) photos.set(p.id, new Uint8Array(await p.blob.arrayBuffer()));
    return {
      data: {
        pets: pets as BackupData["pets"],
        records: records as BackupData["records"],
        photos: kept.map(({ id, width, height, byteSize, createdAt }) => ({ id, width, height, byteSize, createdAt })),
        settings: settings.map((s) => ({ key: s.key, value: s.value })),
      },
      photos,
    };
  },

  /** Atomic: clear and rewrite all four tables. Dexie rolls the whole transaction back on any error. */
  async replaceAll(data: BackupData, photos: Map<string, Uint8Array>): Promise<void> {
    const photoRows: Photo[] = data.photos.map((meta) => {
      const bytes = photos.get(meta.id);
      if (!bytes) throw new Error(`Missing photo bytes for ${meta.id}`);
      return photoRepo.rowFromBytes(meta, bytes);
    });
    const settingRows: Setting[] = data.settings.map((s) => ({ key: s.key, value: s.value }));
    await db.transaction("rw", [db.pets, db.records, db.photos, db.settings], async () => {
      await Promise.all([db.pets.clear(), db.records.clear(), db.photos.clear(), db.settings.clear()]);
      await db.pets.bulkAdd(data.pets as Pet[]);
      await db.records.bulkAdd(data.records as PetRecord[]);
      await db.photos.bulkAdd(photoRows);
      await db.settings.bulkPut(settingRows);
    });
  },
};
```

`src/platform/share.ts`:
```ts
export function canShareFiles(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.share === "function" && typeof navigator.canShare === "function";
}

/**
 * iOS: Web Share sheet ("Save to Files" -> iCloud Drive).
 * Desktop browsers without file sharing (dev / e2e only): fall back to a download link.
 */
export async function shareOrDownload(file: File): Promise<"shared" | "downloaded" | "cancelled"> {
  if (canShareFiles() && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return "shared";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return "cancelled";
      throw err;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "downloaded";
}
```

- [x] **Step 6: 執行單元測試**

```powershell
npm run test
```
Expected: backup 5、backupRepo 3、share 3 通過。若 `err instanceof DOMException` 在 jsdom 為 false,改成 `(err as { name?: string }).name === "AbortError"`。

- [x] **Step 7: BackupPage 與接線**

`src/pages/more/BackupPage.tsx`:
```tsx
import { useLiveQuery } from "dexie-react-hooks";
import { Download, FileUp, LoaderCircle } from "lucide-react";
import { type ChangeEvent, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { backupRepo, SCHEMA_VERSION } from "@/data/repos/backupRepo";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { backupFileName, packBackup } from "@/domain/backup/pack";
import type { BackupBundle } from "@/domain/backup/schema";
import { unpackBackup } from "@/domain/backup/unpack";
import { dayKey, nowIso, timeLabel } from "@/domain/time";
import { shareOrDownload } from "@/platform/share";
import { payloadSchemasByCode } from "@/record-types";

function dateTime(iso: string): string {
  return `${dayKey(iso)} ${timeLabel(iso)}`;
}

export default function BackupPage() {
  const navigate = useNavigate();
  const lastBackupAt = useLiveQuery(() => settingsRepo.get<string | null>(SETTING_KEYS.lastBackupAt, null), []);
  const [exporting, setExporting] = useState(false);
  const [bundle, setBundle] = useState<BackupBundle>();
  const [errors, setErrors] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [restoring, setRestoring] = useState(false);

  async function exportBackup() {
    setExporting(true);
    try {
      const { data, photos } = await backupRepo.exportAll();
      const exportedAt = nowIso();
      const bytes = packBackup(data, photos, exportedAt, SCHEMA_VERSION);
      const file = new File([bytes as BlobPart], backupFileName(exportedAt), { type: "application/zip" }); // TS 5.9: Uint8Array<ArrayBufferLike> is not a BlobPart
      const outcome = await shareOrDownload(file);
      if (outcome === "cancelled") return;
      await settingsRepo.set(SETTING_KEYS.lastBackupAt, exportedAt);
      toast.success(outcome === "shared" ? "已交給分享面板,請選「儲存到檔案」" : "已下載備份檔");
    } catch (err) {
      console.error(err);
      toast.error("匯出失敗,請再試一次");
    } finally {
      setExporting(false);
    }
  }

  async function pickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    setBundle(undefined);
    setErrors([]);
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = unpackBackup(bytes, payloadSchemasByCode());
    if (result.ok) setBundle(result.bundle);
    else setErrors(result.errors);
  }

  async function restore() {
    if (!bundle) return;
    setRestoring(true);
    try {
      await backupRepo.replaceAll(bundle.data, bundle.photos);
      toast.success("已還原");
      navigate("/");
    } catch (err) {
      console.error(err);
      toast.error("還原失敗,原本的資料沒有變動");
    } finally {
      setRestoring(false);
    }
  }

  return (
    <>
      <TopBar title="備份與還原" back />
      <main className="space-y-4 px-4">
        <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
          <h2 className="font-heading text-base">匯出備份</h2>
          <p className="text-sm text-muted-foreground">{lastBackupAt ? `上次備份:${dateTime(lastBackupAt)}` : "還沒有備份過。"}</p>
          <p className="text-sm text-muted-foreground">iPhone 上會開啟分享面板,選「儲存到檔案」放進 iCloud Drive;內容含所有寵物、紀錄、照片與設定。</p>
          <Button className="h-12 w-full rounded-pill text-base font-semibold" disabled={exporting} onClick={exportBackup}>
            {exporting ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <Download size={18} aria-hidden="true" />}
            匯出備份
          </Button>
        </section>

        <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
          <h2 className="font-heading text-base">從備份還原</h2>
          <p className="text-sm text-muted-foreground">還原會先清空這支手機上的資料,再寫入備份檔的內容。建議先匯出一次目前資料。</p>
          <input id="restore-file" type="file" accept=".zip,application/zip" className="sr-only" onChange={pickFile} />
          <Label
            htmlFor="restore-file"
            className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-pill border border-border bg-card text-base font-semibold transition-colors active:bg-muted"
          >
            <FileUp size={18} aria-hidden="true" /> 選擇備份檔
          </Label>

          {errors.length > 0 && (
            <div role="alert" className="space-y-1 rounded-control bg-destructive/10 p-3 text-sm text-destructive">
              <p className="font-semibold">{errors[0].includes("不是有效的備份檔") ? "這不是有效的備份檔" : "備份檔內容有問題,沒有寫入任何資料:"}</p>
              <ul className="list-inside list-disc">
                {errors.slice(0, 5).map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
              {errors.length > 5 && <p>…另有 {errors.length - 5} 個問題</p>}
            </div>
          )}

          {bundle && (
            <div className="space-y-3 rounded-control bg-muted p-3">
              <p className="text-sm">
                匯出於 {dateTime(bundle.manifest.exportedAt)}
                <br />
                {bundle.manifest.counts.pets} 隻寵物 · {bundle.manifest.counts.records} 筆紀錄 · {bundle.manifest.counts.photos} 張照片
              </p>
              <Button variant="destructive" className="h-12 w-full rounded-pill text-base font-semibold" disabled={restoring} onClick={() => setConfirm(true)}>
                還原
              </Button>
            </div>
          )}
        </section>
      </main>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="確定要還原?"
        description="這支手機目前的所有寵物、紀錄與照片會被備份檔的內容取代,無法復原。"
        confirmLabel="確定還原"
        destructive
        onConfirm={restore}
      />
    </>
  );
}
```
`src/pages/MorePage.tsx` 的 `ROWS` 加第三列(import 加 `Database`):
```tsx
  { to: "/more/backup", label: "備份與還原", icon: Database, hint: "匯出 zip 到「檔案」,或從備份還原" },
```

`src/app/router.tsx` 的 `more.children` 加:
```tsx
          { path: "backup", element: <BackupPage /> },
```
並加 `import BackupPage from "@/pages/more/BackupPage";`。

與規劃 8.2 的差異:規劃寫「還原前自動先把現有資料匯出到暫存」;這裡改用 Dexie 單一交易,寫入途中任何錯誤都整體回滾、原資料不動(`backupRepo.test` 第三個測試驗證),頁面文字另提醒使用者先匯出一次。效果相同、少一份暫存檔。

- [x] **Step 8: 執行**

```powershell
npm run typecheck
npm run test
npm run test:e2e
```
Expected: 全過;`backup.spec` 2 個通過。headless chromium 沒有 `navigator.share`,所以走下載路徑,`download.suggestedFilename()` 符合 `pet-health-backup-YYYY-MM-DD.zip`。

- [x] **Step 9: Commit**

```powershell
git add -A
git commit -m "feat: add zip backup export via web share and validated transactional restore"
```

---

### Task 13: 首頁定稿(摘要卡、統計格、最近 3 筆、備份提示)

**Files:**
- Create: `src/domain/backupStatus.ts`, `src/domain/backupStatus.test.ts`
- Create: `src/components/StatTile.tsx`, `src/components/BackupStatusCard.tsx`
- Modify: `src/pages/HomePage.tsx`(整檔覆蓋)
- Create: `tests/e2e/home.spec.ts`

**Interfaces:**
- Consumes:`recordRepo.listBetween / listRecent / latestOfType`(Task 1)、`dayRangeIso`、`dayKey`(Task 1)、`ageText`、`daysSince`、`daysUntilAnniversary`、`SPECIES_LABEL`、`ALL_PETS`(Task 8)、`useCurrentPet`、`PetSwitcher`、`PetAvatar`(Task 8)、`QuickRecordBar`(Task 10)、`RecordCard`、`Fab`、`useRecordSheet`(Task 9)、`settingsRepo` + `SETTING_KEYS.lastBackupAt`(M0)、`getRecordType`(Task 2)。
- Produces:
  - `backupStatus(lastBackupAt: string | null, hasData: boolean, today: Date): { level: "ok" | "warn" | "danger"; message: string }`(30 天黃、90 天紅,依規劃 8.3)
  - `<StatTile value unit? label sub? />`
  - `<BackupStatusCard />`(`level === "ok"` 時不渲染)

- [x] **Step 1: 寫失敗測試**

`src/domain/backupStatus.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { backupStatus } from "@/domain/backupStatus";

const today = new Date(2026, 8, 17);
const daysAgo = (n: number) => new Date(2026, 8, 17 - n, 12).toISOString();

describe("backupStatus", () => {
  it("is quiet with no data and no backup", () => {
    expect(backupStatus(null, false, today)).toEqual({ level: "ok", message: "" });
  });

  it("warns when there is data but never a backup", () => {
    expect(backupStatus(null, true, today).level).toBe("warn");
    expect(backupStatus(null, true, today).message).toContain("還沒有備份過");
  });

  it("is ok under 30 days, warns from 30, danger from 90", () => {
    expect(backupStatus(daysAgo(29), true, today).level).toBe("ok");
    expect(backupStatus(daysAgo(30), true, today)).toEqual({ level: "warn", message: "已 30 天沒有備份。" });
    expect(backupStatus(daysAgo(89), true, today).level).toBe("warn");
    expect(backupStatus(daysAgo(90), true, today)).toEqual({ level: "danger", message: "已 90 天沒有備份。" });
  });
});
```

`tests/e2e/home.spec.ts`:
```ts
import { expect, test } from "@playwright/test";

test("home shows the summary card, today's count and the backup reminder", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "首頁" })).toBeVisible();
  await expect(page.getByText("還沒有寵物")).toBeVisible();

  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill("小黑");
  await page.getByLabel("生日").fill("2024-01-01");
  await page.getByLabel("到家日").fill("2024-03-01");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);

  await page.goto("/");
  const summary = page.getByRole("region", { name: "寵物摘要" });
  await expect(summary).toContainText("小黑");
  await expect(summary).toContainText("歲");
  await expect(summary).toContainText("到家");

  const todayTile = page.getByRole("group", { name: "今日紀錄" });
  await expect(todayTile).toContainText("0");
  await page.getByRole("group", { name: "快速記錄" }).getByRole("button", { name: "飲水" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "儲存" }).click();
  await expect(todayTile).toContainText("1");
  await expect(page.getByRole("heading", { name: "最近紀錄" })).toBeVisible();
  await expect(page.getByRole("button", { name: /飲水.*100 ml/ })).toBeVisible();

  const backup = page.getByRole("status", { name: "備份提醒" });
  await expect(backup).toContainText("還沒有備份過");
  await backup.getByRole("link", { name: "立即備份" }).click();
  await expect(page).toHaveURL(/\/more\/backup$/);
});
```

- [x] **Step 2: 執行,確認失敗**

```powershell
npm run test
```
Expected: FAIL,找不到 `@/domain/backupStatus`。

- [x] **Step 3: 實作 domain 與元件**

`src/domain/backupStatus.ts`:
```ts
import { differenceInCalendarDays } from "date-fns";

export type BackupLevel = "ok" | "warn" | "danger";

/** Spec 8.3: yellow after 30 days without a backup, red after 90. */
export function backupStatus(lastBackupAt: string | null, hasData: boolean, today: Date): { level: BackupLevel; message: string } {
  if (!lastBackupAt) return hasData ? { level: "warn", message: "還沒有備份過,建議先備份一次。" } : { level: "ok", message: "" };
  const days = differenceInCalendarDays(today, new Date(lastBackupAt));
  if (days >= 90) return { level: "danger", message: `已 ${days} 天沒有備份。` };
  if (days >= 30) return { level: "warn", message: `已 ${days} 天沒有備份。` };
  return { level: "ok", message: "" };
}
```

`src/components/StatTile.tsx`:
```tsx
interface StatTileProps {
  value: string | number;
  unit?: string;
  label: string;
  sub?: string;
}

/** Number-first tile (Obe-style): big value, small unit, label under it. */
export function StatTile({ value, unit, label, sub }: StatTileProps) {
  return (
    <div role="group" aria-label={label} className="rounded-card bg-card p-3 shadow-card">
      <p className="font-heading text-2xl leading-none">
        {value}
        {unit && <span className="ml-1 text-sm text-muted-foreground">{unit}</span>}
      </p>
      <p className="mt-1 text-xs font-semibold text-muted-foreground">{label}</p>
      {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}
```

`src/components/BackupStatusCard.tsx`:
```tsx
import { useLiveQuery } from "dexie-react-hooks";
import { TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { backupStatus } from "@/domain/backupStatus";

export function BackupStatusCard({ hasData }: { hasData: boolean }) {
  const lastBackupAt = useLiveQuery(() => settingsRepo.get<string | null>(SETTING_KEYS.lastBackupAt, null), []);
  if (lastBackupAt === undefined) return null;
  const status = backupStatus(lastBackupAt, hasData, new Date());
  if (status.level === "ok") return null;
  const tone = status.level === "danger" ? "bg-destructive/10 text-destructive" : "bg-primary-soft text-primary-foreground";
  return (
    <div role="status" aria-label="備份提醒" className={`flex items-center gap-3 rounded-card p-4 ${tone}`}>
      <TriangleAlert size={22} aria-hidden="true" className="shrink-0" />
      <p className="flex-1 text-sm">{status.message}</p>
      <Link to="/more/backup" className="h-11 shrink-0 rounded-pill bg-card px-3 text-sm font-semibold leading-11 text-foreground shadow-card">
        立即備份
      </Link>
    </div>
  );
}
```

- [x] **Step 4: HomePage 定稿**

`src/pages/HomePage.tsx`(整檔覆蓋):
```tsx
import { useLiveQuery } from "dexie-react-hooks";
import { ChevronRight, PawPrint } from "lucide-react";
import { Link } from "react-router";
import { TopBar } from "@/app/TopBar";
import { BackupStatusCard } from "@/components/BackupStatusCard";
import { EmptyState } from "@/components/EmptyState";
import { PetAvatar } from "@/components/PetAvatar";
import { PetSwitcher } from "@/components/PetSwitcher";
import { StatTile } from "@/components/StatTile";
import { Fab } from "@/components/record/Fab";
import { QuickRecordBar } from "@/components/record/QuickRecordBar";
import { RecordCard } from "@/components/record/RecordCard";
import { useRecordSheet } from "@/components/record/RecordSheetProvider";
import { recordRepo } from "@/data/repos/recordRepo";
import { ALL_PETS, SPECIES_LABEL, ageText, daysSince, daysUntilAnniversary } from "@/domain/pet";
import { dayKey, dayRangeIso } from "@/domain/time";
import { useCurrentPet } from "@/hooks/usePets";

export default function HomePage() {
  const { pets, selection, pet, loading, select } = useCurrentPet();
  const sheet = useRecordSheet();
  const today = new Date();
  const petQuery = selection === ALL_PETS ? null : selection;

  const todayRecords = useLiveQuery(() => {
    if (!selection) return Promise.resolve([]);
    const { from, to } = dayRangeIso(dayKey(today));
    return recordRepo.listBetween(petQuery, from, to);
  }, [selection]);
  const recent = useLiveQuery(() => (selection ? recordRepo.listRecent(petQuery, 3) : Promise.resolve([])), [selection]);
  const latestWeight = useLiveQuery(() => (pet ? recordRepo.latestOfType(pet.id, "weight") : Promise.resolve(undefined)), [pet?.id]);

  if (loading) return <TopBar title="首頁" />;

  if (pets.length === 0) {
    return (
      <>
        <TopBar title="首頁" />
        <main className="px-4">
          <EmptyState
            icon={PawPrint}
            title="還沒有寵物"
            description="先新增一隻,就可以開始記錄。"
            action={
              <Link to="/more/pets/new" className="inline-flex h-11 items-center rounded-pill bg-primary px-6 font-semibold text-primary-foreground">
                新增寵物
              </Link>
            }
          />
        </main>
      </>
    );
  }

  const nextAnniversary = pet?.anniversaries
    .map((a) => ({ name: a.name, days: daysUntilAnniversary(a.date, today) }))
    .sort((a, b) => a.days - b.days)[0];
  const weightKg = latestWeight ? (latestWeight.payload as { kg: number }).kg : undefined;

  return (
    <>
      <TopBar title="首頁" />
      <main className="space-y-5 px-4 pb-20">
        <PetSwitcher pets={pets} selection={selection} onSelect={(id) => void select(id)} />

        {pet ? (
          <section aria-label="寵物摘要" className="flex items-center gap-4 rounded-card bg-card p-4 shadow-card">
            <PetAvatar pet={pet} size={64} />
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-heading text-xl">{pet.name}</h2>
              <p className="text-sm text-muted-foreground">
                {SPECIES_LABEL[pet.species]}
                {ageText(pet.birthday, today) ? ` · ${ageText(pet.birthday, today)}` : ""}
                {pet.breed ? ` · ${pet.breed}` : ""}
              </p>
              {pet.homecomingDate && <p className="text-sm text-muted-foreground">到家第 {daysSince(pet.homecomingDate, today) + 1} 天</p>}
            </div>
            <Link to={`/more/pets/${pet.id}`} aria-label="編輯寵物" className="flex size-11 items-center justify-center rounded-pill text-muted-foreground active:bg-muted">
              <ChevronRight size={22} />
            </Link>
          </section>
        ) : (
          <section aria-label="寵物摘要" className="rounded-card bg-card p-4 shadow-card">
            <h2 className="font-heading text-xl">全部寵物</h2>
            <p className="text-sm text-muted-foreground">{pets.map((p) => p.name).join("、")}</p>
          </section>
        )}

        <div className="grid grid-cols-3 gap-2">
          <StatTile value={todayRecords?.length ?? 0} unit="筆" label="今日紀錄" />
          {pet ? (
            <>
              <StatTile value={weightKg ?? "—"} unit={weightKg ? "kg" : undefined} label="最近體重" sub={latestWeight ? dayKey(latestWeight.occurredAt) : "尚未記錄"} />
              <StatTile value={nextAnniversary ? nextAnniversary.days : "—"} unit={nextAnniversary ? "天" : undefined} label="下個紀念日" sub={nextAnniversary?.name ?? "未設定"} />
            </>
          ) : (
            <StatTile value={pets.length} unit="隻" label="寵物" />
          )}
        </div>

        {pet ? <QuickRecordBar pet={pet} /> : <p className="px-1 text-sm text-muted-foreground">選擇一隻寵物即可使用快速記錄。</p>}

        <BackupStatusCard hasData={pets.length > 0} />

        <section>
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="font-heading text-base">最近紀錄</h2>
            <Link to="/calendar" className="inline-flex min-h-11 items-center px-2 -mr-2 text-sm font-semibold text-primary-strong">
              查看全部
            </Link>
          </div>
          {recent && recent.length === 0 && <p className="px-1 text-sm text-muted-foreground">還沒有紀錄,用上面的快速記錄或右下角的 + 開始。</p>}
          <ul className="space-y-3">
            {recent?.map((r) => (
              <li key={r.id}>
                <RecordCard record={r} petName={selection === ALL_PETS ? pets.find((p) => p.id === r.petId)?.name : undefined} onClick={() => sheet.openEdit(r)} />
              </li>
            ))}
          </ul>
        </section>
      </main>
      <Fab onClick={() => sheet.openTypePicker(pet ? pet.id : null)} />
    </>
  );
}
```

說明:
- 「到家第 N 天」用 `daysSince + 1`,到家當天顯示第 1 天;Task 8 的寵物頁顯示的是經過天數 `N 天`,兩者定義不同是刻意的。
- `useLiveQuery` 的 deps 沒放 `today`,因為 `today` 每次 render 都是新物件;跨午夜時要重新整理才會更新,可接受。

- [x] **Step 5: 執行**

```powershell
npm run typecheck
npm run test
npm run test:e2e
```
Expected: 全過;`home.spec` 1 個通過。`record.spec`、`quick.spec`、`calendar.spec`、`backup.spec` 因為首頁改版仍然要通過(它們只依賴快速記錄列、FAB 與紀錄卡)。

- [x] **Step 6: Commit**

```powershell
git add -A
git commit -m "feat: finish home page with summary card, stat tiles and backup reminder"
```

---

### Task 14: 全量驗證、S2 驗收、文件

**Files:**
- Modify: `README.md`, `CLAUDE.md`
- Modify: `docs/superpowers/plans/2026-09-17-m1-core-records.md`(勾掉完成的步驟)

- [x] **Step 1: 全量驗證**

```powershell
npm run typecheck
npm run test
npm run build
npm run test:e2e
```
Expected: 四個指令全部成功;e2e 總計 M0 的 shell / pwa 加上 pets 2、record 4、quick 1、calendar 1、backup 2、home 1。

- [x] **Step 2: 手動走一次 375px 版面檢查**

```powershell
npm run dev
```
用 Chrome DevTools 切到 375×667,逐頁確認:首頁、日曆(月曆 + 時間軸)、更多、寵物清單、寵物表單(展開全部區塊)、快速記錄設定、備份與還原、紀錄抽屜(皮膚型別,最長的表單)。檢查項:無水平捲動、底部內容沒被 Tab 列遮住、抽屜內容可捲到「儲存」、所有按鈕高度 ≥ 44px。有問題就地修,修完重跑 Step 1。

- [ ] **Step 3: 部署**

```powershell
npm run deploy
```
Expected: wrangler 印出 Worker 網址(與 M0 相同)。

- [ ] **Step 4: iPhone 驗收(S2,手動)**

在已加入主畫面的 App 上(若已開啟會先出現「有新版本」提示,按更新):

1. 「更多 → 寵物」建立一狗一貓,各附一張相簿照片;首頁切換列出現兩隻與「全部」。
2. 每隻各記 3 種型別(含拍照、皮膚量表選部位),快速記錄列依物種不同;貓看不到「出去玩」。
3. 日曆:今天有色點;點日期看到當天清單;時間軸依型別篩選正確;切換寵物後兩邊資料分開。
4. 編輯一筆改時間,刪除一筆(二段確認),時間軸同步更新。
5. 「更多 → 備份與還原 → 匯出備份」→ 分享面板 → 「儲存到檔案」→ iCloud Drive;首頁備份提示消失。
6. Safari 開無痕視窗進同一網址(未安裝、全新的 IndexedDB)→ 更多 → 備份與還原 → 選擇剛才的 zip → 預覽數量正確 → 還原 → 首頁看到兩隻寵物、紀錄與照片一致。
7. 飛航模式下新增一筆紀錄、拍一張照,關 App 再開仍在。
8. 連續使用 7 天後回頭看時間軸與月曆(S2 正式起算)。

任一項失敗:回到對應任務修正,重跑 Step 1 與 Step 3。

- [x] **Step 5: 文件**

`README.md` 末尾追加:
```markdown
## M1 功能(核心記錄)

- 多寵物(狗 / 貓),首頁切換列與「全部」模式;寵物資料含晶片、母親、紀念日、封存。
- 11 種紀錄型別(食物、飲水、體重、大便、尿尿、清貓砂、用藥、皮膚、出去玩、就醫、備註),型別是註冊表:`src/record-types/`,新增型別只加檔案並在 `index.ts` 登記。
- 拍照 / 相簿附加照片,存前壓縮為長邊 1600px、≤ 0.3 MB 的 JPEG,存在 IndexedDB 的 `photos` 表。
- 日曆:月曆色點(依類別)、當日清單、時間軸型別篩選。
- 快速記錄列:依物種預設,可在「更多 → 快速記錄設定」調整。
- 備份:`更多 → 備份與還原` 匯出 zip(manifest.json、data.json、photos/),iPhone 走分享面板存到「檔案」;還原前逐表 zod 驗證,單一交易寫入,失敗整體回滾。首頁在 30 天未備份時提醒,90 天轉紅。
- 皮膚量表頁固定顯示:「本 App 的量表與紀錄僅供飼主觀察與與獸醫溝通,不構成醫療建議。」
```

`CLAUDE.md` 的「規則」段落追加三行:
```markdown
- 紀錄表單一律 react-hook-form + zodResolver;表單值形狀固定 `{ occurredAt, endedAt?, note?, payload }`,`datetime-local` 字串到存檔時才轉 ISO(`src/domain/time.ts`)。
- 可選欄位沒有值時省略屬性或設 `undefined`,不存 `null`(唯一索引 `occurrenceKey` 依賴這點)。
- 備份格式與驗證在 `src/domain/backup/`,任何資料表欄位變動要同步改 `schema.ts` 並加一個 Dexie `version()`。
```

- [x] **Step 6: 勾選計畫並 Commit**

把本計畫檔內所有已完成步驟的 `- [ ]` 改為 `- [x]`。

```powershell
git add -A
git commit -m "docs: document M1 features and rules, mark M1 plan complete"
```

---

## M1 完成定義

- `npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e` 全綠。
- 部署後的 iPhone 主畫面 App 通過 Task 14 Step 4 的 1–7 項;第 8 項開始計 S2 的 7 天。
- 規劃文件第 9 章 M1 範圍逐項對應:寵物清單與切換列(Task 8)、寵物基本資料全欄位(Task 8)、註冊表與 11 型(Task 2–6)、時間軸 / 月曆色點 / 當日清單(Task 11)、快速記錄列與設定(Task 10)、拍照附加與檢視(Task 7、9)、備份匯出與還原(Task 12)、醫療免責文字(Task 5)。
- M2 接手點:`schedules` 表、`occurrencesOn()`、今日待辦元件、ICS 匯出;`records.occurrenceKey` 唯一索引與 `source: "todo"` 已在 M1 就位。`recordRepo.softDelete` 會一併清掉 `occurrenceKey`,同一 occurrence 可再次寫入。

## 審查後修正(2026-09-21,整分支審查)

整分支審查後追加的修正 commit;本計畫各 Task 的程式碼區塊以這些 commit 的實際內容為準:

- `4a7ec19` 寵物編輯可清空可選欄位:`petForm.ts` 新增 `toPetPatch()`(每個可選 key 明確送 `undefined`),`PetFormPage` 編輯路徑改用。
- `95d669f` `RecordTypeDef.species` 只決定預設可見性:`RecordSheet` 移除物種拒存;寵物 chip 在目前寵物不在名單時退回全部寵物;`RecordSheetProvider` 全部模式選第一隻符合物種的寵物;`CalendarPage` 篩選加入已載入紀錄中出現的型別;新增 e2e「貓開啟出去玩可儲存」。
- `c4b0a20` 編輯紀錄只送 `occurredAt/endedAt/note/payload/photoIds`(`recordForm.ts` `editPatch()`),不覆寫 `source` 與識別欄位。
- `b85ca41` 手勢 / 背景關閉抽屜也走 `cancel()`,清掉本次新增未儲存的照片。
- `bfcf5fc` `unpackBackup(bytes, schemas, currentSchemaVersion)` 拒絕 `schemaVersion` 較新的備份;payload schema 查表改用 `Object.hasOwn`。
- `f396681`、`b8181d1` 「全部」模式的首頁 / 日曆只計入未封存寵物的紀錄;最近紀錄先取 30 筆再過濾取 3。
- `97e781b` `recordRepo.softDelete` 一併清掉 `occurrenceKey`。

延後項目(記錄於 ledger,M2 前處理):`photoRepo.sweepOrphans()`、路由層 `React.lazy` 拆 877 kB 主 chunk、`listRecent` 支援 petIds 過濾、匯出前 `backupDataSchema` 自檢。
