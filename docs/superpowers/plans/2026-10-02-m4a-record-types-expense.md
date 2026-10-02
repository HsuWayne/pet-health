# M4-A 補齊紀錄型別與記帳 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 補上 8 個紀錄型別與 `grooming` 的洗劑欄位,排程支援每 N 週/每 N 月/每年,驅蟲與疫苗存檔後提示建提醒,記帳頁提供月檢視與年檢視。

**Architecture:** 型別照註冊表模式各一個檔案。排程不加新規則種類,只在 `monthly` 規則加選填 `everyMonths`,表單把「每 N 週」「每年」換算成既有規則。記帳不開新資料表:`src/domain/expense/` 的純函式把 `expense` 紀錄與有費用的 `vet_visit` 轉成統一的支出列,頁面經 `useExpenses` 讀取。

**Tech Stack:** React 19、TypeScript 5、react-hook-form + zod 4、Dexie 4(`dexie-react-hooks`)、date-fns 4、sonner 2、lucide-react、Vitest 5 + fake-indexeddb、Playwright。

**Spec:** `docs/superpowers/specs/2026-10-02-m4a-record-types-expense-design.md`

## Global Constraints

- 分支:依專案分支政策,里程碑功能直接做在 `main`。
- 不動資料表、不加 Dexie `version()`、`SCHEMA_VERSION` 不變;不改同步協定;`worker/` 沒有程式要改;不新增 npm 相依。
- 介面文字繁體中文;程式碼、註解、commit 訊息英文。
- UI 不直接 import `@/data/db`,只經 `@/data/repos/*`;計算邏輯放 `src/domain/`(純函式,有單元測試);`src/domain/` 不可 import `src/record-types/`(Worker 會引用 domain)。
- 圖示只用 lucide-react;顏色只用 token,不寫裸 hex;觸控目標 ≥ 44px(`min-h-11` / `size-11`);375px 寬不可有水平捲動;底部內容避開 Tab 列與 safe area。
- 紀錄表單一律 react-hook-form + zodResolver;表單值形狀固定 `{ occurredAt, endedAt?, note?, payload }`。
- 可選欄位沒有值時省略屬性或設 `undefined`,不存 `null`。`everyMonths` 為 1 時省略,不存 1。
- 上限(照 spec):產品名稱 ≤ 40 字;`shampoo` ≤ 40 字;`item` ≤ 40 字;`other` ≤ 100 字;`names` 1–10 個、每個 ≤ 20 字;`amount` 整數 1–9,999,999;`vomitCount` 整數 0–20;`limpScore` 0–3;`everyMonths` 2–24;每 N 天 1–365、每 N 週 1–52、每 N 月 1–24。
- 每個任務 commit 前必過:`npm run typecheck`、`npm run test`、`npm run build`;動到 `src/` 的 UI 或 `tests/e2e/` 的任務再加 `npm run test:e2e`。
- 跑 e2e 前確認 4173 埠沒有舊的 preview 伺服器(`playwright.config.ts` 設了 `reuseExistingServer`,舊伺服器會提供舊的 build)。
- 每一行改動都要對得上本計畫;不順手重構、不改排版。
- commit 訊息結尾加上執行當下 session 提供的 attribution 行(`Co-Authored-By: …`)。
- 本計畫的程式碼是讀原始碼後寫的,沒有實際跑過;e2e 的選擇器與「預期失敗訊息」是預測。實際輸出不同時,先讀錯誤找原因,不要改測試去遷就錯的行為。

## Review Focus

1. 朋友名字打了字但沒按「加入」就直接按儲存:名字應該被存下來,不該默默丟掉或擋下存檔。→ Task 5 e2e。
2. 每 N 月的排程起始日在 29–31 日:短月份取月底,而且仍然每 N 個月一次,不能變成每月或漏掉。→ Task 1 單元測試。
3. 同步或還原進來的壞資料(支出金額不是正整數、分類不認得、看診費用為 0 或缺):記帳頁略過那一筆,總額不受影響,不能整頁壞掉。→ Task 6 單元測試。
4. 編輯既有的「每 14 天」排程:讀回顯示成 2 週,不改任何欄位直接存檔後規則仍是 14 天;「每 30 天」維持天。→ Task 2 單元測試。
5. 勾了洗澡、填了洗劑,之後取消洗澡:存檔的紀錄不該帶著看不到的洗劑。→ Task 3 e2e。

## File Structure

| 檔案 | 動作 | 責任 |
|---|---|---|
| `src/data/types.ts` | 改 | `monthly` 規則加 `everyMonths?` |
| `src/domain/schedule/occurrences.ts` | 改 | `firstMonthly`(從 `buildIcs.ts` 搬來並 export);`monthly` 展開支援 `everyMonths` |
| `src/domain/schedule/ruleText.ts` | 改 | 「每 N 個月」「每年 M 月 D 日」文字;選填第二參數 `startDate` |
| `src/domain/ics/buildIcs.ts` | 改 | `FREQ=MONTHLY;INTERVAL=N`;改用共用的 `firstMonthly` |
| `src/domain/backup/schema.ts` | 改 | `monthly` 規則接受 `everyMonths` |
| `src/pages/more/scheduleForm.ts` | 改 | 週期選項與換算;`suggestedScheduleForm` 預填 |
| `src/pages/more/ScheduleFormPage.tsx` | 改 | 每 N〔天/週/月〕與每年的欄位;讀查詢參數預填 |
| `src/pages/more/SchedulesPage.tsx` | 改 | `ruleText` 傳入 `startDate` |
| `src/record-types/types.ts` | 改 | `RecordTypeDef.suggestSchedule?` |
| `src/record-types/beddingWash.tsx` | 新增 | `bedding_wash` 型別 |
| `src/record-types/productTypes.tsx` | 新增 | `deworming`、`rabies_vaccine`、`combo_vaccine`(共用產生器) |
| `src/record-types/grooming.tsx` | 改 | `shampoo` 欄位 |
| `src/record-types/joint.tsx`、`condition.tsx` | 新增 | 關節、精神食慾型別 |
| `src/record-types/friend.tsx` | 新增 | 朋友型別 |
| `src/record-types/expense.tsx` | 新增 | 支出型別 |
| `src/record-types/vetVisit.tsx` | 改 | 只改一行註解 |
| `src/record-types/index.ts` | 改 | 註冊新型別 |
| `src/data/repos/recordRepo.ts` | 改 | `listOfType` |
| `src/domain/friendNames.ts` | 新增 | 從紀錄取不重複的朋友名字 |
| `src/hooks/useFriendNames.ts` | 新增 | 以前記過的朋友名字 |
| `src/domain/expense/categories.ts` | 新增 | 支出分類代碼與標籤 |
| `src/domain/expense/expense.ts` | 新增 | `toExpenseRows`、`monthSummary`、`yearSummary`、`formatAmount` |
| `src/domain/time.ts` | 改 | `monthRangeIso`、`yearRangeIso` |
| `src/hooks/useExpenses.ts` | 新增 | 某期間的支出列(live) |
| `src/components/expense/CategoryBars.tsx`、`MonthBars.tsx`、`ExpenseList.tsx` | 新增 | 記帳頁的三個區塊 |
| `src/pages/ExpensePage.tsx` | 改寫 | 記帳頁 |
| `src/components/record/RecordSheet.tsx` | 改 | 存檔後的建立提醒提示 |
| `tests/e2e/expense.spec.ts` | 新增 | 記帳頁 e2e |
| `tests/e2e/record.spec.ts`、`schedule.spec.ts` | 改 | 新型別、提示、週期的 e2e |
| `docs/specs/狗狗健康記錄App-規劃文件-v3.md`、`CLAUDE.md` | 改 | 文件同步 |

每個新型別與 domain 檔都有同名的 `.test.ts`。

---

### Task 1: 排程規則 `everyMonths`(型別、展開、文字、ICS、備份)

**Files:**
- Modify: `src/data/types.ts:114`
- Modify: `src/domain/schedule/occurrences.ts`
- Modify: `src/domain/schedule/ruleText.ts`
- Modify: `src/domain/ics/buildIcs.ts:1-3,69-77,97-103`
- Modify: `src/domain/backup/schema.ts:64`
- Test: `src/domain/schedule/occurrences.test.ts`、`src/domain/schedule/ruleText.test.ts`、`src/domain/ics/buildIcs.test.ts`、`src/domain/backup/backup.test.ts`

**Interfaces:**
- Consumes: 無。
- Produces:
  - `ScheduleRule` 的 monthly 成員:`{ kind: "monthly"; dayOfMonth: number; time: string; everyMonths?: number }`
  - `firstMonthly(startDate: string, dayOfMonth: number): string`(從 `@/domain/schedule/occurrences` export;回傳 dayKey)
  - `ruleText(rule: ScheduleRule, startDate?: string): string`

- [ ] **Step 1: 寫失敗的測試**

在 `src/domain/schedule/occurrences.test.ts` 的 `describe("occurrencesOn", …)` 內,`"interval counts from startDate"` 之前加入:

```ts
  it("monthly with everyMonths fires every N months from the first occurrence", () => {
    const s = sched({ kind: "monthly", dayOfMonth: 15, time: "09:00", everyMonths: 3 }, { startDate: "2026-10-02" });
    expect(occurrencesOn(s, "2026-10-15")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2026-11-15")).toEqual([]);
    expect(occurrencesOn(s, "2026-12-15")).toEqual([]);
    expect(occurrencesOn(s, "2027-01-15")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2027-01-14")).toEqual([]);
  });

  it("everyMonths counts from the next month when startDate is past the day", () => {
    const s = sched({ kind: "monthly", dayOfMonth: 15, time: "09:00", everyMonths: 2 }, { startDate: "2026-10-20" });
    expect(occurrencesOn(s, "2026-11-15")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2026-12-15")).toEqual([]);
    expect(occurrencesOn(s, "2027-01-15")).toEqual(["09:00"]);
  });

  it("everyMonths keeps the month-end clamp", () => {
    const s = sched({ kind: "monthly", dayOfMonth: 31, time: "09:00", everyMonths: 3 }, { startDate: "2026-11-30" });
    expect(occurrencesOn(s, "2026-11-30")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2026-12-31")).toEqual([]);
    expect(occurrencesOn(s, "2027-01-31")).toEqual([]);
    expect(occurrencesOn(s, "2027-02-28")).toEqual(["09:00"]);
    expect(occurrencesOn(s, "2027-05-31")).toEqual(["09:00"]);
  });

  it("everyMonths 12 is yearly, Feb 29 falls on Feb 28 in common years", () => {
    const yearly = sched({ kind: "monthly", dayOfMonth: 2, time: "09:00", everyMonths: 12 }, { startDate: "2027-10-02", endDate: "2029-10-01" });
    expect(occurrencesOn(yearly, "2027-10-02")).toEqual(["09:00"]);
    expect(occurrencesOn(yearly, "2028-04-02")).toEqual([]);
    expect(occurrencesOn(yearly, "2028-10-02")).toEqual(["09:00"]);
    expect(occurrencesOn(yearly, "2029-10-02")).toEqual([]); // after endDate
    const leap = sched({ kind: "monthly", dayOfMonth: 29, time: "09:00", everyMonths: 12 }, { startDate: "2028-02-29" });
    expect(occurrencesOn(leap, "2029-02-28")).toEqual(["09:00"]);
    expect(occurrencesOn(leap, "2029-03-29")).toEqual([]);
  });
```

同檔最上方的 import 改成:

```ts
import { firstMonthly, occurrenceIso, occurrenceKey, occurrencesOn } from "@/domain/schedule/occurrences";
```

並在檔尾加入:

```ts
describe("firstMonthly", () => {
  it("returns the first matching day on or after startDate, clamped to the month end", () => {
    expect(firstMonthly("2026-10-02", 15)).toBe("2026-10-15");
    expect(firstMonthly("2026-10-15", 15)).toBe("2026-10-15");
    expect(firstMonthly("2026-10-20", 15)).toBe("2026-11-15");
    expect(firstMonthly("2026-11-30", 31)).toBe("2026-11-30");
  });
});
```

`src/domain/schedule/ruleText.test.ts` 在既有 `it` 之後加入:

```ts
  it("describes every-N-months and yearly rules", () => {
    expect(ruleText({ kind: "monthly", dayOfMonth: 15, time: "09:00", everyMonths: 3 })).toBe("每 3 個月 15 日 09:00");
    expect(ruleText({ kind: "monthly", dayOfMonth: 2, time: "09:00", everyMonths: 12 }, "2027-10-02")).toBe("每年 10 月 2 日 09:00");
    expect(ruleText({ kind: "monthly", dayOfMonth: 31, time: "09:00", everyMonths: 12 }, "2026-11-30")).toBe("每年 11 月 30 日 09:00");
    expect(ruleText({ kind: "monthly", dayOfMonth: 2, time: "09:00", everyMonths: 12 })).toBe("每 12 個月 2 日 09:00");
    expect(ruleText({ kind: "monthly", dayOfMonth: 15, time: "09:00" }, "2026-10-02")).toBe("每月 15 日 09:00");
  });
```

`src/domain/ics/buildIcs.test.ts` 在 `"monthly: plain BYMONTHDAY up to 28, clamp expression above"` 那個 `it` 之後加入:

```ts
  it("monthly with everyMonths adds INTERVAL and keeps the clamp expression", () => {
    const a = buildIcs({ schedules: [sched({ rule: { kind: "monthly", dayOfMonth: 15, time: "09:00", everyMonths: 3 }, startDate: "2026-10-02" })], pets: [pet], now });
    expect(a).toContain("DTSTART:20261015T090000\r\n");
    expect(a).toContain("RRULE:FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=15\r\n");
    const b = buildIcs({ schedules: [sched({ rule: { kind: "monthly", dayOfMonth: 31, time: "09:00", everyMonths: 12 }, startDate: "2026-11-30", endDate: "2028-12-31" })], pets: [pet], now });
    expect(b).toContain("DTSTART:20261130T090000\r\n");
    expect(b).toContain("RRULE:FREQ=MONTHLY;INTERVAL=12;BYMONTHDAY=31,-1;BYSETPOS=1;UNTIL=20281231T235959\r\n");
  });
```

`src/domain/backup/backup.test.ts`:原本的 `import type { BackupData } from "@/domain/backup/schema";` 整行換成 `import { type BackupData, scheduleRuleSchema } from "@/domain/backup/schema";`,並在檔尾加入:

```ts
describe("scheduleRuleSchema", () => {
  it("accepts everyMonths 2 to 24 on a monthly rule and keeps it", () => {
    const rule = { kind: "monthly", dayOfMonth: 15, time: "09:00", everyMonths: 3 };
    expect(scheduleRuleSchema.parse(rule)).toEqual(rule);
    expect(scheduleRuleSchema.safeParse({ kind: "monthly", dayOfMonth: 15, time: "09:00" }).success).toBe(true);
    expect(scheduleRuleSchema.safeParse({ ...rule, everyMonths: 1 }).success).toBe(false);
    expect(scheduleRuleSchema.safeParse({ ...rule, everyMonths: 25 }).success).toBe(false);
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run src/domain/schedule src/domain/ics/buildIcs.test.ts src/domain/backup/backup.test.ts`
Expected: FAIL。`firstMonthly` 不是 function;`everyMonths` 的展開測試在 `2026-11-15` 得到 `["09:00"]`;`ruleText` 得到「每月 15 日 09:00」;ICS 沒有 `INTERVAL`;`scheduleRuleSchema.parse` 把 `everyMonths` 去掉。

- [ ] **Step 3: 實作**

`src/data/types.ts` 第 114 行換成:

```ts
  | { kind: "monthly"; dayOfMonth: number; time: string; everyMonths?: number } // clamps to the last day of shorter months; everyMonths (2-24, omitted = every month) counts from the first occurrence on/after startDate
```

`src/domain/schedule/occurrences.ts`:最上方三行 import 換成下面這段(多了 `dayKey` 與 `firstMonthly`):

```ts
import { differenceInCalendarDays, getDaysInMonth } from "date-fns";
import type { Schedule, Weekday } from "@/data/types";
import { dayKey, fromDayKey } from "@/domain/time";

/** The first day on or after startDate that is `dayOfMonth`, or the month's last day when the month is shorter. */
export function firstMonthly(startDate: string, dayOfMonth: number): string {
  const start = fromDayKey(startDate);
  for (let m = 0; m < 2; m++) {
    const first = new Date(start.getFullYear(), start.getMonth() + m, 1);
    const d = new Date(first.getFullYear(), first.getMonth(), Math.min(dayOfMonth, getDaysInMonth(first)));
    if (d >= start) return dayKey(d);
  }
  return startDate;
}
```

並把 `occurrencesOn` 裡 `case "monthly":` 那兩行換成:

```ts
    case "monthly": {
      if (date.getDate() !== Math.min(rule.dayOfMonth, getDaysInMonth(date))) return [];
      const every = rule.everyMonths ?? 1;
      if (every > 1) {
        const first = fromDayKey(firstMonthly(schedule.startDate, rule.dayOfMonth));
        const months = (date.getFullYear() - first.getFullYear()) * 12 + date.getMonth() - first.getMonth();
        if (months % every !== 0) return [];
      }
      return [rule.time];
    }
```

`src/domain/schedule/ruleText.ts` 整檔換成:

```ts
import type { ScheduleRule } from "@/data/types";
import { fromDayKey } from "@/domain/time";
import { firstMonthly } from "./occurrences";

export const WEEKDAY_LABEL = ["日", "一", "二", "三", "四", "五", "六"];

/** One-line Chinese summary of a rule for lists. startDate lets a yearly rule name its month. */
export function ruleText(rule: ScheduleRule, startDate?: string): string {
  switch (rule.kind) {
    case "daily":
      return `每天 ${[...rule.times].sort().join("、")}`;
    case "weekly":
      return `每週${[...rule.weekdays].sort((a, b) => a - b).map((d) => WEEKDAY_LABEL[d]).join("、")} ${rule.time}`;
    case "monthly": {
      const every = rule.everyMonths ?? 1;
      if (every === 1) return `每月 ${rule.dayOfMonth} 日 ${rule.time}`;
      if (every === 12 && startDate) {
        const first = fromDayKey(firstMonthly(startDate, rule.dayOfMonth));
        return `每年 ${first.getMonth() + 1} 月 ${first.getDate()} 日 ${rule.time}`;
      }
      return `每 ${every} 個月 ${rule.dayOfMonth} 日 ${rule.time}`;
    }
    case "interval":
      return `每 ${rule.everyDays} 天 ${rule.time}`;
    case "once":
      return `${rule.date} ${rule.time}`;
  }
}
```

`src/domain/ics/buildIcs.ts`:

- 刪掉檔內的 `function firstMonthly(startDate: string, dayOfMonth: number): string { … }`(第 69–77 行)。
- 第 1 行 `import { getDaysInMonth } from "date-fns";` 刪掉(搬走後這個檔不再使用它;若 `tsc` 回報別處還在用就保留)。
- 在 `import { dayKey, fromDayKey } from "@/domain/time";` 之後加一行 `import { firstMonthly } from "@/domain/schedule/occurrences";`
- `case "monthly":` 區塊最後兩行(`const byDay = …` 與 `return […]`)換成:

```ts
      const byDay = r.dayOfMonth <= 28 ? `BYMONTHDAY=${r.dayOfMonth}` : `BYMONTHDAY=${r.dayOfMonth},-1;BYSETPOS=1`;
      const interval = r.everyMonths && r.everyMonths > 1 ? `INTERVAL=${r.everyMonths};` : "";
      return [{ ...base, uid, dtstart: `DTSTART:${localDateTime(first, r.time)}`, rrule: `FREQ=MONTHLY;${interval}${byDay}${until}` }];
```

`src/domain/backup/schema.ts` 第 64 行換成:

```ts
  z.object({ kind: z.literal("monthly"), dayOfMonth: z.int().min(1).max(31), time, everyMonths: z.int().min(2).max(24).optional() }),
```

- [ ] **Step 4: 跑測試確認通過**

Run: `npx vitest run src/domain` 然後 `npm run typecheck`
Expected: 全部 PASS;typecheck 無錯(兩個 tsc 專案,Worker 專案會編到 `buildIcs.ts`)。

- [ ] **Step 5: Commit**

```bash
git add src/data/types.ts src/domain/schedule src/domain/ics src/domain/backup
git commit -m "feat(schedule): monthly rules can repeat every N months"
```

---

### Task 2: 排程表單的每 N〔天/週/月〕與每年

**Files:**
- Modify: `src/pages/more/scheduleForm.ts`
- Modify: `src/pages/more/ScheduleFormPage.tsx`(import、interval 區塊、起始日欄位)
- Modify: `src/pages/more/SchedulesPage.tsx:43`
- Test: `src/pages/more/scheduleForm.test.ts`、`tests/e2e/schedule.spec.ts`

**Interfaces:**
- Consumes: Task 1 的 `everyMonths`、`ruleText(rule, startDate?)`。
- Produces(`src/pages/more/scheduleForm.ts`):
  - `RULE_KINDS = ["daily", "weekly", "monthly", "interval", "yearly", "once"]`(`yearly` 只是表單選項,存成 `monthly` + `everyMonths: 12`)
  - `EVERY_UNITS = ["day", "week", "month"]`、`type EveryUnit`、`EVERY_UNIT_LABEL`
  - `ScheduleFormValues` 的 `everyDays` 改名 `everyN: number`,新增 `everyUnit: EveryUnit`
  - `EMPTY_SCHEDULE_FORM`(`everyN: 30`、`everyUnit: "day"`)

- [ ] **Step 1: 寫失敗的單元測試**

`src/pages/more/scheduleForm.test.ts`:

把 `"bounds numbers and time format"` 裡這一行

```ts
    expect(messages({ ...base, kind: "interval", everyDays: undefined })).toEqual(["everyDays: 請填 1 到 365"]);
```

換成

```ts
    expect(messages({ ...base, kind: "interval", everyN: undefined })).toEqual(["everyN: 請填 1 到 365"]);
```

在 `describe("scheduleFormSchema", …)` 內最後加入:

```ts
  it("caps every-N by its unit, only for the interval kind", () => {
    expect(messages({ ...base, kind: "interval", everyUnit: "week", everyN: 53 })).toEqual(["everyN: 請填 1 到 52"]);
    expect(messages({ ...base, kind: "interval", everyUnit: "week", everyN: 52 })).toEqual([]);
    expect(messages({ ...base, kind: "interval", everyUnit: "month", everyN: 25 })).toEqual(["everyN: 請填 1 到 24"]);
    expect(messages({ ...base, kind: "interval", everyUnit: "month", everyN: 24 })).toEqual([]);
    expect(messages({ ...base, kind: "daily", everyUnit: "month", everyN: 30 })).toEqual([]);
  });
```

在 `describe("toNewSchedule / toSchedulePatch", …)` 內最後加入:

```ts
  it("interval: days, weeks and months map to stored rules", () => {
    const v: ScheduleFormValues = { ...base, kind: "interval", time: "09:00", startDate: "2026-10-15" };
    expect(toNewSchedule({ ...v, everyUnit: "day", everyN: 10 }).rule).toEqual({ kind: "interval", everyDays: 10, time: "09:00" });
    expect(toNewSchedule({ ...v, everyUnit: "week", everyN: 2 }).rule).toEqual({ kind: "interval", everyDays: 14, time: "09:00" });
    expect(toNewSchedule({ ...v, everyUnit: "month", everyN: 3 }).rule).toEqual({ kind: "monthly", dayOfMonth: 15, time: "09:00", everyMonths: 3 });
    const everyMonth = toNewSchedule({ ...v, everyUnit: "month", everyN: 1 }).rule;
    expect(everyMonth).toEqual({ kind: "monthly", dayOfMonth: 15, time: "09:00" });
    expect(everyMonth).not.toHaveProperty("everyMonths");
  });
  it("yearly: stored as every 12 months on the start date's day", () => {
    const s = toNewSchedule({ ...base, kind: "yearly", time: "09:00", startDate: "2027-10-02" });
    expect(s.rule).toEqual({ kind: "monthly", dayOfMonth: 2, time: "09:00", everyMonths: 12 });
    expect(s.startDate).toBe("2027-10-02");
  });
```

在 `describe("toFormValues", …)` 內最後加入:

```ts
  const stored = (rule: Schedule["rule"], startDate: string): Schedule => ({ id: "s", petId: "p1", recordType: "medication", title: "藥", rule, alertMinutesBefore: 0, active: true, startDate, createdAt: "", updatedAt: "", dirty: 0 });

  it("shows a multiple of 7 days as weeks and saves it back unchanged", () => {
    const s = stored({ kind: "interval", everyDays: 14, time: "09:00" }, "2026-10-01");
    const v = toFormValues(s);
    expect([v.kind, v.everyUnit, v.everyN]).toEqual(["interval", "week", 2]);
    expect(toNewSchedule(v).rule).toEqual(s.rule);
  });
  it("keeps other day counts as days", () => {
    const s = stored({ kind: "interval", everyDays: 30, time: "09:00" }, "2026-10-01");
    const v = toFormValues(s);
    expect([v.kind, v.everyUnit, v.everyN]).toEqual(["interval", "day", 30]);
    expect(toNewSchedule(v).rule).toEqual(s.rule);
  });
  it("shows everyMonths as every N months, 12 as yearly, and round-trips both", () => {
    const quarterly = stored({ kind: "monthly", dayOfMonth: 15, time: "09:00", everyMonths: 3 }, "2026-10-15");
    const q = toFormValues(quarterly);
    expect([q.kind, q.everyUnit, q.everyN]).toEqual(["interval", "month", 3]);
    expect(toNewSchedule(q).rule).toEqual(quarterly.rule);
    const yearly = stored({ kind: "monthly", dayOfMonth: 2, time: "09:00", everyMonths: 12 }, "2027-10-02");
    const y = toFormValues(yearly);
    expect(y.kind).toBe("yearly");
    expect(toNewSchedule(y).rule).toEqual(yearly.rule);
  });
  it("a plain monthly rule keeps its own day of month", () => {
    const s = stored({ kind: "monthly", dayOfMonth: 31, time: "09:00" }, "2026-09-01");
    const v = toFormValues(s);
    expect([v.kind, v.dayOfMonth]).toEqual(["monthly", 31]);
    expect(toNewSchedule(v).rule).toEqual(s.rule);
  });
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run src/pages/more/scheduleForm.test.ts`
Expected: FAIL(`everyN`、`everyUnit`、`yearly` 都還不存在;typecheck 也會報 `ScheduleFormValues` 沒有這些欄位)。

- [ ] **Step 3: 實作 `scheduleForm.ts`**

`src/pages/more/scheduleForm.ts` 從檔頭到 `toFormValues` 結束換成下面這段(`toNewSchedule`、`toSchedulePatch` 不動):

```ts
import { z } from "zod";
import type { NewSchedule, Schedule, ScheduleRule, Weekday } from "@/data/types";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const dayOrEmpty = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "日期格式錯誤");
const time = z.string().regex(TIME, "請選時間");

/** Form choices. "yearly" is not a stored rule kind: it saves as monthly with everyMonths 12. */
export const RULE_KINDS = ["daily", "weekly", "monthly", "interval", "yearly", "once"] as const;
export type RuleKind = (typeof RULE_KINDS)[number];
export const RULE_KIND_LABEL: Record<RuleKind, string> = { daily: "每天", weekly: "每週", monthly: "每月", interval: "每 N 天/週/月", yearly: "每年", once: "單次" };

export const EVERY_UNITS = ["day", "week", "month"] as const;
export type EveryUnit = (typeof EVERY_UNITS)[number];
export const EVERY_UNIT_LABEL: Record<EveryUnit, string> = { day: "天", week: "週", month: "個月" };
const EVERY_MAX: Record<EveryUnit, number> = { day: 365, week: 52, month: 24 };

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
    everyN: z.int({ error: "請填 1 到 365" }).min(1, "請填 1 到 365").max(365, "請填 1 到 365"),
    everyUnit: z.enum(EVERY_UNITS),
    onceDate: dayOrEmpty,
    startDate: z.string().regex(DAY, "請選起始日"),
    endDate: dayOrEmpty,
    alert: z.enum(ALERT_OPTIONS),
    active: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "weekly" && v.weekdays.length === 0) ctx.addIssue({ code: "custom", path: ["weekdays"], message: "至少選一天" });
    if (v.kind === "interval" && v.everyN > EVERY_MAX[v.everyUnit]) ctx.addIssue({ code: "custom", path: ["everyN"], message: `請填 1 到 ${EVERY_MAX[v.everyUnit]}` });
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
  everyN: 30,
  everyUnit: "day",
  onceDate: "",
  startDate: "",
  endDate: "",
  alert: "0",
  active: true,
};

/** Every-N-months and yearly rules repeat on the start date's day of month. */
function startDay(v: ScheduleFormValues): number {
  return Number(v.startDate.slice(8, 10));
}

function ruleFromForm(v: ScheduleFormValues): ScheduleRule {
  switch (v.kind) {
    case "daily":
      return { kind: "daily", times: [...new Set(v.times.map((t) => t.value))].sort() };
    case "weekly":
      return { kind: "weekly", weekdays: [...new Set(v.weekdays.map(Number))].sort((a, b) => a - b) as Weekday[], time: v.time };
    case "monthly":
      return { kind: "monthly", dayOfMonth: v.dayOfMonth, time: v.time };
    case "interval":
      if (v.everyUnit === "month") {
        return v.everyN === 1 ? { kind: "monthly", dayOfMonth: startDay(v), time: v.time } : { kind: "monthly", dayOfMonth: startDay(v), time: v.time, everyMonths: v.everyN };
      }
      return { kind: "interval", everyDays: v.everyUnit === "week" ? v.everyN * 7 : v.everyN, time: v.time };
    case "yearly":
      return { kind: "monthly", dayOfMonth: startDay(v), time: v.time, everyMonths: 12 };
    case "once":
      return { kind: "once", date: v.onceDate, time: v.time };
  }
}

function alertOption(minutes: number): AlertOption {
  const s = String(minutes);
  return (ALERT_OPTIONS as readonly string[]).includes(s) ? (s as AlertOption) : "0";
}

/** How a stored rule is shown: which form kind, and the every-N number and unit. */
function everyFromRule(r: ScheduleRule): { kind: RuleKind; everyN: number; everyUnit: EveryUnit } {
  const fallback = { everyN: EMPTY_SCHEDULE_FORM.everyN, everyUnit: EMPTY_SCHEDULE_FORM.everyUnit };
  if (r.kind === "interval") {
    return r.everyDays % 7 === 0 ? { kind: "interval", everyN: r.everyDays / 7, everyUnit: "week" } : { kind: "interval", everyN: r.everyDays, everyUnit: "day" };
  }
  if (r.kind === "monthly" && r.everyMonths) {
    return r.everyMonths === 12 ? { kind: "yearly", ...fallback } : { kind: "interval", everyN: r.everyMonths, everyUnit: "month" };
  }
  return { kind: r.kind, ...fallback };
}

export function toFormValues(s: Schedule): ScheduleFormValues {
  const r = s.rule;
  return {
    ...EMPTY_SCHEDULE_FORM,
    petId: s.petId,
    recordType: s.recordType,
    title: s.title,
    ...everyFromRule(r),
    times: r.kind === "daily" ? r.times.map((value) => ({ value })) : EMPTY_SCHEDULE_FORM.times,
    weekdays: r.kind === "weekly" ? r.weekdays.map(String) : [],
    time: r.kind === "daily" ? EMPTY_SCHEDULE_FORM.time : r.time,
    dayOfMonth: r.kind === "monthly" ? r.dayOfMonth : EMPTY_SCHEDULE_FORM.dayOfMonth,
    onceDate: r.kind === "once" ? r.date : "",
    startDate: s.startDate,
    endDate: s.endDate ?? "",
    alert: alertOption(s.alertMinutesBefore),
    active: s.active,
  };
}
```

- [ ] **Step 4: 跑單元測試確認通過**

Run: `npx vitest run src/pages/more/scheduleForm.test.ts`
Expected: PASS。

- [ ] **Step 5: 改表單頁與清單頁**

`src/pages/more/ScheduleFormPage.tsx`:

從 `./scheduleForm` 的 import 加入 `EVERY_UNITS` 與 `EVERY_UNIT_LABEL`(維持字母順序,放在 `EMPTY_SCHEDULE_FORM` 之後):

```ts
import {
  ALERT_LABEL,
  ALERT_OPTIONS,
  EMPTY_SCHEDULE_FORM,
  EVERY_UNITS,
  EVERY_UNIT_LABEL,
  RULE_KINDS,
  RULE_KIND_LABEL,
  type ScheduleFormValues,
  scheduleFormSchema,
  toFormValues,
  toNewSchedule,
  toSchedulePatch,
} from "./scheduleForm";
```

把 `{values.kind === "interval" && ( … )}` 整個區塊換成:

```tsx
        {values.kind === "interval" && (
          <>
            <Field label="每幾" htmlFor="sch-every" error={err.everyN?.message}>
              <Input id="sch-every" type="number" inputMode="numeric" min="1" max="365" className={input} {...form.register("everyN", { setValueAs: toIntOrUndefined })} />
            </Field>
            <Field label="單位" error={err.everyUnit?.message}>
              <Controller
                control={form.control}
                name="everyUnit"
                render={({ field }) => (
                  <ChoiceChips ariaLabel="單位" options={EVERY_UNITS.map((u) => ({ value: u, label: EVERY_UNIT_LABEL[u] }))} value={field.value} onChange={(v) => v && field.onChange(v)} />
                )}
              />
            </Field>
          </>
        )}
```

把起始日那個 `Field` 換成(只多了 `hint`):

```tsx
            <Field label="起始日" htmlFor="sch-start" error={err.startDate?.message} hint={values.kind === "interval" || values.kind === "yearly" ? "這天是第一次提醒日" : undefined}>
              <Input id="sch-start" type="date" className={input} {...form.register("startDate")} />
            </Field>
```

`src/pages/more/SchedulesPage.tsx` 第 43 行換成:

```tsx
            {def?.label ?? "未知型別"} · {ruleText(schedule.rule, schedule.startDate)}
```

- [ ] **Step 6: 寫 e2e**

在 `tests/e2e/schedule.spec.ts` 檔尾加入:

```ts
test("every 3 months: due on the start day, skipped the month after", async ({ page }) => {
  await createPet(page, "小黑");
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 15);
  await page.goto("/more/schedules/new");
  await page.getByRole("radio", { name: "用藥" }).click();
  await page.getByRole("radio", { name: "每 N 天/週/月" }).click();
  await page.getByLabel("每幾").fill("3");
  await page.getByRole("radio", { name: "個月" }).click();
  await page.getByLabel("起始日").fill(dayInput(start));
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);
  await expect(page.getByText("用藥 · 每 3 個月 15 日 09:00")).toBeVisible();

  await page.goto("/calendar");
  const box = page.getByRole("checkbox", { name: "用藥 09:00" });
  const pick = (d: Date) => page.getByRole("button", { name: `${d.getMonth() + 1}月15日`, exact: true }).click();
  await pick(start);
  await expect(box).toBeVisible();
  await page.getByRole("button", { name: "下個月" }).click();
  await pick(new Date(start.getFullYear(), start.getMonth() + 1, 15));
  await expect(box).toHaveCount(0);
  await page.getByRole("button", { name: "下個月" }).click();
  await page.getByRole("button", { name: "下個月" }).click();
  await pick(new Date(start.getFullYear(), start.getMonth() + 3, 15));
  await expect(box).toBeVisible();
});

test("a yearly schedule names its month and day and reopens as yearly", async ({ page }) => {
  await createPet(page, "小黑");
  const start = new Date();
  await page.goto("/more/schedules/new");
  await page.getByRole("radio", { name: "體重" }).click();
  await page.getByRole("radio", { name: "每年" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);
  await expect(page.getByText(`體重 · 每年 ${start.getMonth() + 1} 月 ${start.getDate()} 日 09:00`)).toBeVisible();

  await page.getByRole("link", { name: /體重/ }).click();
  await expect(page.getByRole("radio", { name: "每年" })).toBeChecked();
});

test("every 2 weeks is stored as 14 days and reopens as weeks", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/more/schedules/new");
  await page.getByRole("radio", { name: "體重" }).click();
  await page.getByRole("radio", { name: "每 N 天/週/月" }).click();
  await page.getByLabel("每幾").fill("2");
  await page.getByRole("radio", { name: "週", exact: true }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByText("體重 · 每 14 天 09:00")).toBeVisible();

  await page.getByRole("link", { name: /體重/ }).click();
  await expect(page.getByLabel("每幾")).toHaveValue("2");
  await expect(page.getByRole("radio", { name: "週", exact: true })).toBeChecked();
});
```

說明:第一個測試假設行事曆頁點任何一天都會列出那天的待辦(既有的逾期測試點昨天就是這樣)。如果行事曆對未來月份不展開待辦,保留「清單文字」那段斷言,把點日期的部分改成只驗當月 15 日;展開邏輯已由 Task 1 的單元測試覆蓋。

- [ ] **Step 7: 跑全部檢查**

Run: `npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e`
Expected: 全過。既有 e2e 沒有用到「每 N 天」這個標籤(已 grep 確認)。

- [ ] **Step 8: Commit**

```bash
git add src/pages/more tests/e2e/schedule.spec.ts
git commit -m "feat(schedule): every N days/weeks/months and yearly in the schedule form"
```

---

### Task 3: 洗寢具、驅蟲、兩種疫苗型別,與美容的洗劑欄位

**Files:**
- Modify: `src/record-types/types.ts`(`RecordTypeDef` 加一個欄位)
- Create: `src/record-types/beddingWash.tsx`、`src/record-types/beddingWash.test.ts`
- Create: `src/record-types/productTypes.tsx`、`src/record-types/productTypes.test.ts`
- Modify: `src/record-types/grooming.tsx`、`src/record-types/grooming.test.ts`
- Modify: `src/record-types/index.ts`、`src/record-types/index.test.ts`
- Test: `tests/e2e/record.spec.ts`

**Interfaces:**
- Consumes: 無。
- Produces:
  - `RecordTypeDef.suggestSchedule?: "monthly" | "yearly"`(Task 7 使用)
  - `beddingWashType`、`dewormingType`、`rabiesVaccineType`、`comboVaccineType`
  - 型別代碼 `bedding_wash`、`deworming`、`rabies_vaccine`、`combo_vaccine`
  - `GroomingPayload.shampoo?: string`

- [ ] **Step 1: 寫失敗的測試**

`src/record-types/beddingWash.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { beddingWashType } from "@/record-types/beddingWash";

describe("bedding_wash type", () => {
  it("is for dogs and cats with an empty payload and no form", () => {
    expect(beddingWashType.code).toBe("bedding_wash");
    expect(beddingWashType.category).toBe("grooming");
    expect(beddingWashType.species).toEqual(["dog", "cat"]);
    expect(beddingWashType.payloadSchema.safeParse({}).success).toBe(true);
    expect(beddingWashType.Form).toBeNull();
  });

  it("summarises as washed", () => {
    const r: PetRecord = { id: "r", petId: "p", type: "bedding_wash", occurredAt: "", photoIds: [], payload: {}, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
    expect(beddingWashType.summary(r)).toBe("已清洗");
  });
});
```

`src/record-types/productTypes.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { comboVaccineType, dewormingType, rabiesVaccineType } from "@/record-types/productTypes";

function rec(type: string, payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type, occurredAt: "2026-10-02T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}

describe("deworming and vaccine types", () => {
  it("have their codes, category, species and suggested repeat", () => {
    expect([dewormingType.code, rabiesVaccineType.code, comboVaccineType.code]).toEqual(["deworming", "rabies_vaccine", "combo_vaccine"]);
    for (const d of [dewormingType, rabiesVaccineType, comboVaccineType]) {
      expect(d.category).toBe("medical");
      expect(d.species).toEqual(["dog", "cat"]);
      expect(d.Form).not.toBeNull();
    }
    expect(dewormingType.suggestSchedule).toBe("monthly");
    expect(rabiesVaccineType.suggestSchedule).toBe("yearly");
    expect(comboVaccineType.suggestSchedule).toBe("yearly");
  });

  it("product is optional, trimmed and at most 40 characters", () => {
    expect(dewormingType.payloadSchema.safeParse({}).success).toBe(true);
    expect(dewormingType.payloadSchema.parse({ product: " 一錠除 " })).toEqual({ product: "一錠除" });
    expect(dewormingType.payloadSchema.safeParse({ product: "x".repeat(41) }).success).toBe(false);
  });

  it("summarises as the product, or as done without one", () => {
    expect(dewormingType.summary(rec("deworming", { product: "一錠除" }))).toBe("一錠除");
    expect(rabiesVaccineType.summary(rec("rabies_vaccine", {}))).toBe("已完成");
  });
});
```

`src/record-types/grooming.test.ts`,在 `describe` 內最後加入:

```ts
  it("shampoo is optional, at most 40 characters, and shown after 洗澡", () => {
    expect(groomingType.payloadSchema.safeParse({ items: ["bath"], shampoo: "低敏洗劑" }).success).toBe(true);
    expect(groomingType.payloadSchema.safeParse({ items: ["bath"], shampoo: "x".repeat(41) }).success).toBe(false);
    expect(groomingType.summary(rec({ items: ["bath", "nails"], shampoo: "低敏洗劑", shop: "毛孩美容" }))).toBe("洗澡(低敏洗劑)、剪指甲 · 毛孩美容");
    expect(groomingType.summary(rec({ items: ["nails"], shampoo: "低敏洗劑" }))).toBe("剪指甲");
  });
```

`src/record-types/index.test.ts`,第一個 `it` 換成:

```ts
  it("registers every type in display order", () => {
    expect(listRecordTypes().map((d) => d.code)).toEqual([
      "feeding", "water", "weight", "poop", "pee", "litter_clean", "grooming", "bedding_wash", "medication", "deworming", "rabies_vaccine", "combo_vaccine", "skin", "outing", "vet_visit", "note",
    ]);
  });
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run src/record-types`
Expected: FAIL(找不到 `beddingWash`、`productTypes` 模組;grooming 的 summary 得到「洗澡、剪指甲 · 毛孩美容」;index 少四個型別)。

- [ ] **Step 3: 實作**

`src/record-types/types.ts`,在 `RecordTypeDef` 的 `formDefaults?: Record<string, unknown>;` 之後加入:

```ts
  /** After a manual save, offer to create a reminder with this repeat when the pet has none for this type. */
  suggestSchedule?: "monthly" | "yearly";
```

`src/record-types/beddingWash.tsx`:

```tsx
import { BedDouble } from "lucide-react";
import { z } from "zod";
import type { RecordTypeDef } from "./types";

const schema = z.object({});
type BeddingWashPayload = z.infer<typeof schema>;

export const beddingWashType: RecordTypeDef<BeddingWashPayload> = {
  code: "bedding_wash",
  label: "洗寢具",
  icon: BedDouble,
  category: "grooming",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: {},
  Form: null,
  summary: () => "已清洗",
};
```

`src/record-types/productTypes.tsx`:

```tsx
import { Bug, type LucideIcon, ShieldPlus, Syringe } from "lucide-react";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { emptyToUndefined, payloadError } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import type { RecordFormProps, RecordTypeDef } from "./types";

const schema = z.object({
  product: z.string().trim().max(40, "最多 40 字").optional(),
});
export type ProductPayload = z.infer<typeof schema>;

interface ProductTypeOptions {
  code: string;
  label: string;
  icon: LucideIcon;
  suggestSchedule: "monthly" | "yearly";
  placeholder: string;
}

/** Preventive treatments that only record which product was used. */
function productType(o: ProductTypeOptions): RecordTypeDef<ProductPayload> {
  const inputId = `${o.code}-product`;
  function ProductForm({ form }: RecordFormProps) {
    return (
      <Field label="產品(可留空)" htmlFor={inputId} error={payloadError(form, "product")}>
        <Input id={inputId} className="h-12 text-base" placeholder={o.placeholder} {...form.register("payload.product", { setValueAs: emptyToUndefined })} />
      </Field>
    );
  }
  return {
    code: o.code,
    label: o.label,
    icon: o.icon,
    category: "medical",
    species: ["dog", "cat"],
    payloadSchema: schema,
    defaultPayload: {},
    suggestSchedule: o.suggestSchedule,
    Form: ProductForm,
    summary: (r) => (r.payload as ProductPayload).product || "已完成",
  };
}

export const dewormingType = productType({ code: "deworming", label: "驅蟲", icon: Bug, suggestSchedule: "monthly", placeholder: "一錠除、全能狗 S…" });
export const rabiesVaccineType = productType({ code: "rabies_vaccine", label: "狂犬病疫苗", icon: Syringe, suggestSchedule: "yearly", placeholder: "疫苗廠牌" });
export const comboVaccineType = productType({ code: "combo_vaccine", label: "多合一疫苗", icon: ShieldPlus, suggestSchedule: "yearly", placeholder: "八合一、五合一…" });
```

`src/record-types/grooming.tsx`:

schema 換成:

```ts
const schema = z.object({
  items: z.array(z.string()).min(1, "請至少選一個項目"),
  shop: z.string().trim().max(60, "最多 60 字").optional(),
  shampoo: z.string().trim().max(40, "最多 40 字").optional(),
});
```

`GroomingForm` 整個換成:

```tsx
function GroomingForm({ form }: RecordFormProps) {
  const items = (form.watch("payload.items") as string[] | undefined) ?? [];
  return (
    <>
      <Field label="項目" error={payloadError(form, "items")}>
        <Controller
          control={form.control}
          name="payload.items"
          render={({ field }) => (
            <ToggleChips
              ariaLabel="美容項目"
              options={GROOMING_ITEMS.map((i) => ({ value: i.code, label: i.label }))}
              value={(field.value as string[] | undefined) ?? []}
              onChange={(next) => {
                field.onChange(next);
                // The shampoo field disappears with 洗澡; do not keep a value the user can no longer see.
                if (!next.includes("bath")) form.setValue("payload.shampoo", undefined);
              }}
            />
          )}
        />
      </Field>
      {items.includes("bath") && (
        <Field label="洗劑(可留空)" htmlFor="grooming-shampoo" error={payloadError(form, "shampoo")}>
          <Input id="grooming-shampoo" className="h-12 text-base" {...form.register("payload.shampoo", { setValueAs: emptyToUndefined })} />
        </Field>
      )}
      <Field label="店家(可留空)" htmlFor="grooming-shop" error={payloadError(form, "shop")}>
        <Input id="grooming-shop" className="h-12 text-base" placeholder="自己洗可留空" {...form.register("payload.shop", { setValueAs: emptyToUndefined })} />
      </Field>
    </>
  );
}
```

`summary` 換成:

```ts
  summary: (r) => {
    const p = r.payload as GroomingPayload;
    const items = p.items.map((code) => (code === "bath" && p.shampoo ? `${groomingItemLabel(code)}(${p.shampoo})` : groomingItemLabel(code))).join("、");
    return p.shop ? `${items} · ${p.shop}` : items;
  },
```

`src/record-types/index.ts`:加入 import

```ts
import { beddingWashType } from "./beddingWash";
import { comboVaccineType, dewormingType, rabiesVaccineType } from "./productTypes";
```

註冊陣列換成:

```ts
([
  feedingType,
  waterType,
  weightType,
  poopType,
  peeType,
  litterCleanType,
  groomingType,
  beddingWashType,
  medicationType,
  dewormingType,
  rabiesVaccineType,
  comboVaccineType,
  skinType,
  outingType,
  vetVisitType,
  noteType,
] as RecordTypeDef[]).forEach(registerRecordType);
```

- [ ] **Step 4: 跑單元測試確認通過**

Run: `npx vitest run src/record-types`
Expected: PASS。

- [ ] **Step 5: 寫 e2e**

在 `tests/e2e/record.spec.ts` 檔尾加入:

```ts
test("deworming records the product", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "驅蟲", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("產品(可留空)").fill("一錠除");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /驅蟲.*一錠除/ })).toBeVisible();
});

test("the shampoo field follows 洗澡 and is dropped when 洗澡 is unticked", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "美容", exact: true }).click();
  const sheet = page.getByRole("dialog");
  const items = sheet.getByRole("group", { name: "美容項目" });
  await expect(sheet.getByLabel("洗劑(可留空)")).toHaveCount(0);
  await items.getByRole("button", { name: "洗澡" }).click();
  await sheet.getByLabel("洗劑(可留空)").fill("低敏洗劑");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /美容.*洗澡(低敏洗劑)/ })).toBeVisible();

  // Untick 洗澡 after typing a shampoo: the hidden value must not be saved.
  await page.getByRole("button", { name: /美容.*洗澡(低敏洗劑)/ }).click();
  await items.getByRole("button", { name: "洗澡" }).click();
  await items.getByRole("button", { name: "剪指甲" }).click();
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /美容.*剪指甲/ })).toBeVisible();
  await page.getByRole("button", { name: /美容.*剪指甲/ }).click();
  await items.getByRole("button", { name: "洗澡" }).click();
  await expect(sheet.getByLabel("洗劑(可留空)")).toHaveValue("");
});
```

- [ ] **Step 6: 跑全部檢查**

Run: `npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e`
Expected: 全過。

- [ ] **Step 7: Commit**

```bash
git add src/record-types tests/e2e/record.spec.ts
git commit -m "feat(records): bedding wash, deworming and vaccine types; shampoo on grooming"
```

---

### Task 4: 關節與精神食慾型別

**Files:**
- Create: `src/record-types/joint.tsx`、`src/record-types/joint.test.ts`
- Create: `src/record-types/condition.tsx`、`src/record-types/condition.test.ts`
- Modify: `src/record-types/index.ts`、`src/record-types/index.test.ts`
- Test: `tests/e2e/record.spec.ts`

**Interfaces:**
- Consumes: 無。
- Produces: `jointType`(代碼 `joint`,payload `{ limpScore: number; affectedLimbs: string[] }`)、`conditionType`(代碼 `condition`,payload `{ appetite: number; energy: number; vomitCount: number; other?: string }`)。M4-B 的報告會讀這兩個 payload。

- [ ] **Step 1: 寫失敗的測試**

`src/record-types/joint.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { jointType } from "@/record-types/joint";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "joint", occurredAt: "2026-10-02T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}
const messages = (v: unknown) => {
  const r = jointType.payloadSchema.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};

describe("joint type", () => {
  it("is a dog health type", () => {
    expect(jointType.code).toBe("joint");
    expect(jointType.category).toBe("health");
    expect(jointType.species).toEqual(["dog"]);
  });

  it("limpScore is 0 to 3; a limp needs at least one limb", () => {
    expect(messages({ limpScore: 0, affectedLimbs: [] })).toEqual([]);
    expect(messages({ limpScore: 2, affectedLimbs: ["lh"] })).toEqual([]);
    expect(messages({ limpScore: 2, affectedLimbs: [] })).toEqual(["affectedLimbs: 請選受影響的腳"]);
    expect(messages({ limpScore: 4, affectedLimbs: ["lh"] })).not.toEqual([]);
    expect(messages({ affectedLimbs: [] })).toEqual(["limpScore: 請選跛行程度"]);
  });

  it("summarises the score and the limbs", () => {
    expect(jointType.summary(rec({ limpScore: 0, affectedLimbs: [] }))).toBe("正常");
    expect(jointType.summary(rec({ limpScore: 1, affectedLimbs: ["lh", "rh"] }))).toBe("跛行 輕微 · 左後、右後");
    expect(jointType.summary(rec({ limpScore: 3, affectedLimbs: ["zz"] }))).toBe("跛行 不敢著地 · zz");
  });
});
```

`src/record-types/condition.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { conditionType } from "@/record-types/condition";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "condition", occurredAt: "2026-10-02T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}
const ok = (v: unknown) => conditionType.payloadSchema.safeParse(v).success;

describe("condition type", () => {
  it("is a health type for dogs and cats", () => {
    expect(conditionType.code).toBe("condition");
    expect(conditionType.category).toBe("health");
    expect(conditionType.species).toEqual(["dog", "cat"]);
  });

  it("bounds appetite, energy and vomit count", () => {
    expect(ok({ appetite: 3, energy: 3, vomitCount: 0 })).toBe(true);
    expect(ok({ appetite: 1, energy: 2, vomitCount: 20, other: "拉肚子" })).toBe(true);
    expect(ok({ appetite: 0, energy: 3, vomitCount: 0 })).toBe(false);
    expect(ok({ appetite: 3, energy: 4, vomitCount: 0 })).toBe(false);
    expect(ok({ appetite: 3, energy: 3, vomitCount: 21 })).toBe(false);
    expect(ok({ appetite: 3, energy: 3, vomitCount: -1 })).toBe(false);
    expect(ok({ appetite: 3, energy: 3 })).toBe(false);
    expect(ok({ appetite: 3, energy: 3, vomitCount: 0, other: "x".repeat(101) })).toBe(false);
  });

  it("summarises appetite and energy; vomiting and other only when present", () => {
    expect(conditionType.summary(rec({ appetite: 3, energy: 3, vomitCount: 0 }))).toBe("食慾 正常 · 精神 正常");
    expect(conditionType.summary(rec({ appetite: 3, energy: 1, vomitCount: 2 }))).toBe("食慾 正常 · 精神 差 · 嘔吐 2 次");
    expect(conditionType.summary(rec({ appetite: 2, energy: 2, vomitCount: 0, other: "拉肚子" }))).toBe("食慾 普通 · 精神 普通 · 拉肚子");
  });
});
```

`src/record-types/index.test.ts` 的順序陣列換成:

```ts
      "feeding", "water", "weight", "poop", "pee", "litter_clean", "grooming", "bedding_wash", "medication", "deworming", "rabies_vaccine", "combo_vaccine", "skin", "joint", "condition", "outing", "vet_visit", "note",
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run src/record-types`
Expected: FAIL(找不到 `joint`、`condition` 模組;index 少兩個型別)。

- [ ] **Step 3: 實作**

`src/record-types/joint.tsx`:

```tsx
import { Bone } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { ScalePicker } from "@/components/form/ScalePicker";
import { ToggleChips } from "@/components/form/ToggleChips";
import { payloadError } from "@/components/form/formUtils";
import type { RecordFormProps, RecordTypeDef } from "./types";

export const LIMP_LABELS = ["正常", "輕微", "明顯", "不敢著地"];
export const LIMBS = [
  { code: "lf", label: "左前" },
  { code: "rf", label: "右前" },
  { code: "lh", label: "左後" },
  { code: "rh", label: "右後" },
];
const limbLabelByCode = new Map(LIMBS.map((l) => [l.code, l.label] as const));

const schema = z
  .object({
    limpScore: z.int({ error: "請選跛行程度" }).min(0).max(3),
    affectedLimbs: z.array(z.string()),
  })
  .refine((v) => v.limpScore === 0 || v.affectedLimbs.length > 0, { path: ["affectedLimbs"], message: "請選受影響的腳" });
export type JointPayload = z.infer<typeof schema>;

function JointForm({ form }: RecordFormProps) {
  return (
    <>
      <Field label="跛行程度(0 正常 – 3 不敢著地)" error={payloadError(form, "limpScore")}>
        <Controller
          control={form.control}
          name="payload.limpScore"
          render={({ field }) => (
            <ScalePicker
              min={0}
              max={3}
              ariaLabel="跛行程度"
              labels={LIMP_LABELS.map((text, i) => ({ from: i, to: i, text }))}
              value={field.value as number | undefined}
              onChange={field.onChange}
            />
          )}
        />
      </Field>
      <Field label="受影響的腳" error={payloadError(form, "affectedLimbs")}>
        <Controller
          control={form.control}
          name="payload.affectedLimbs"
          render={({ field }) => (
            <ToggleChips ariaLabel="受影響的腳" options={LIMBS.map((l) => ({ value: l.code, label: l.label }))} value={(field.value as string[] | undefined) ?? []} onChange={field.onChange} />
          )}
        />
      </Field>
    </>
  );
}

export const jointType: RecordTypeDef<JointPayload> = {
  code: "joint",
  label: "關節",
  icon: Bone,
  category: "health",
  species: ["dog"],
  payloadSchema: schema,
  defaultPayload: { limpScore: 0, affectedLimbs: [] },
  formDefaults: { limpScore: undefined },
  Form: JointForm,
  summary: (r) => {
    const p = r.payload as JointPayload;
    if (p.limpScore === 0) return "正常";
    const limbs = p.affectedLimbs.map((code) => limbLabelByCode.get(code) ?? code).join("、");
    return `跛行 ${LIMP_LABELS[p.limpScore] ?? p.limpScore} · ${limbs}`;
  },
};
```

`src/record-types/condition.tsx`:

```tsx
import { Activity } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { ScalePicker } from "@/components/form/ScalePicker";
import { emptyToUndefined, payloadError, toIntOrUndefined } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import type { RecordFormProps, RecordTypeDef } from "./types";

/** Index = level; 0 is unused. */
const LEVEL_LABELS = ["", "差", "普通", "正常"];
const LEVEL_BANDS = [1, 2, 3].map((n) => ({ from: n, to: n, text: LEVEL_LABELS[n] }));

const schema = z.object({
  appetite: z.int({ error: "請選食慾" }).min(1).max(3),
  energy: z.int({ error: "請選精神" }).min(1).max(3),
  vomitCount: z.int({ error: "請填 0 到 20" }).min(0, "請填 0 到 20").max(20, "請填 0 到 20"),
  other: z.string().trim().max(100, "最多 100 字").optional(),
});
export type ConditionPayload = z.infer<typeof schema>;

function ConditionForm({ form }: RecordFormProps) {
  return (
    <>
      <Field label="食慾(1 差 – 3 正常)" error={payloadError(form, "appetite")}>
        <Controller
          control={form.control}
          name="payload.appetite"
          render={({ field }) => <ScalePicker min={1} max={3} ariaLabel="食慾" labels={LEVEL_BANDS} value={field.value as number | undefined} onChange={field.onChange} />}
        />
      </Field>
      <Field label="精神(1 差 – 3 正常)" error={payloadError(form, "energy")}>
        <Controller
          control={form.control}
          name="payload.energy"
          render={({ field }) => <ScalePicker min={1} max={3} ariaLabel="精神" labels={LEVEL_BANDS} value={field.value as number | undefined} onChange={field.onChange} />}
        />
      </Field>
      <Field label="嘔吐次數(沒有填 0)" htmlFor="condition-vomit" error={payloadError(form, "vomitCount")}>
        <Input
          id="condition-vomit"
          type="number"
          inputMode="numeric"
          min="0"
          max="20"
          step="1"
          className="h-12 text-base"
          {...form.register("payload.vomitCount", { setValueAs: toIntOrUndefined })}
        />
      </Field>
      <Field label="其他症狀(可留空)" htmlFor="condition-other" error={payloadError(form, "other")}>
        <Input id="condition-other" className="h-12 text-base" placeholder="拉肚子、咳嗽…" {...form.register("payload.other", { setValueAs: emptyToUndefined })} />
      </Field>
    </>
  );
}

export const conditionType: RecordTypeDef<ConditionPayload> = {
  code: "condition",
  label: "精神食慾",
  icon: Activity,
  category: "health",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { appetite: 3, energy: 3, vomitCount: 0 },
  Form: ConditionForm,
  summary: (r) => {
    const p = r.payload as ConditionPayload;
    const parts = [`食慾 ${LEVEL_LABELS[p.appetite] ?? p.appetite}`, `精神 ${LEVEL_LABELS[p.energy] ?? p.energy}`];
    if (p.vomitCount > 0) parts.push(`嘔吐 ${p.vomitCount} 次`);
    if (p.other) parts.push(p.other);
    return parts.join(" · ");
  },
};
```

`src/record-types/index.ts`:加入 import

```ts
import { jointType } from "./joint";
import { conditionType } from "./condition";
```

並在註冊陣列的 `skinType,` 之後插入兩行:

```ts
  jointType,
  conditionType,
```

- [ ] **Step 4: 跑單元測試確認通過**

Run: `npx vitest run src/record-types`
Expected: PASS(含 index 的「every type has a valid defaultPayload」)。

- [ ] **Step 5: 寫 e2e**

在 `tests/e2e/record.spec.ts` 檔尾加入:

```ts
test("joint needs a limb when limping; condition shows vomiting in the summary", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "關節", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radiogroup", { name: "跛行程度" }).getByRole("radio", { name: "2" }).click();
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(sheet.getByRole("alert")).toContainText("請選受影響的腳");
  await sheet.getByRole("group", { name: "受影響的腳" }).getByRole("button", { name: "左後" }).click();
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /關節.*跛行 明顯 · 左後/ })).toBeVisible();

  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "精神食慾", exact: true }).click();
  await sheet.getByRole("radiogroup", { name: "精神" }).getByRole("radio", { name: "1" }).click();
  await sheet.getByLabel("嘔吐次數(沒有填 0)").fill("2");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /精神食慾.*食慾 正常 · 精神 差 · 嘔吐 2 次/ })).toBeVisible();
});
```

- [ ] **Step 6: 跑全部檢查**

Run: `npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e`
Expected: 全過。

- [ ] **Step 7: Commit**

```bash
git add src/record-types tests/e2e/record.spec.ts
git commit -m "feat(records): joint and condition types"
```

---

### Task 5: 朋友型別(含以前記過的名字)

**Files:**
- Modify: `src/data/repos/recordRepo.ts`(在 `latestOfType` 之後加一個方法)
- Create: `src/domain/friendNames.ts`、`src/domain/friendNames.test.ts`
- Create: `src/hooks/useFriendNames.ts`
- Create: `src/record-types/friend.tsx`、`src/record-types/friend.test.ts`
- Modify: `src/record-types/index.ts`、`src/record-types/index.test.ts`
- Test: `src/data/repos/recordRepo.test.ts`、`tests/e2e/record.spec.ts`

**Interfaces:**
- Consumes: `usePets()`(`src/hooks/usePets.ts`,回傳 `Pet[] | undefined`)。
- Produces:
  - `recordRepo.listOfType(petIds: string[], type: string, limit: number): Promise<PetRecord[]>`(新到舊,最多 `limit` 筆,不含已刪除)
  - `friendNames(records: PetRecord[]): string[]`(不重複,照傳入順序)
  - `useFriendNames(): string[]`
  - `friendType`(代碼 `friend`,payload `{ names: string[] }`)

- [ ] **Step 1: 寫失敗的測試**

`src/data/repos/recordRepo.test.ts`,在 `describe("recordRepo", …)` 內最後加入:

```ts
  it("listOfType returns the newest records of a type across the given pets", async () => {
    await recordRepo.add(rec("p1", "2026-09-17T01:00:00.000Z", "friend"));
    const newest = await recordRepo.add(rec("p2", "2026-09-19T01:00:00.000Z", "friend"));
    await recordRepo.add(rec("p1", "2026-09-18T01:00:00.000Z", "friend"));
    await recordRepo.add(rec("p1", "2026-09-20T01:00:00.000Z", "water"));
    await recordRepo.add(rec("p3", "2026-09-21T01:00:00.000Z", "friend"));
    const gone = await recordRepo.add(rec("p1", "2026-09-22T01:00:00.000Z", "friend"));
    await recordRepo.softDelete(gone.id);

    const list = await recordRepo.listOfType(["p1", "p2"], "friend", 2);
    expect(list.map((r) => r.occurredAt)).toEqual(["2026-09-19T01:00:00.000Z", "2026-09-18T01:00:00.000Z"]);
    expect(list[0].id).toBe(newest.id);
    expect(await recordRepo.listOfType([], "friend", 5)).toEqual([]);
  });
```

`src/domain/friendNames.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { friendNames } from "@/domain/friendNames";

function rec(payload: unknown): PetRecord {
  return { id: "r", petId: "p", type: "friend", occurredAt: "", photoIds: [], payload: payload as Record<string, unknown>, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}

describe("friendNames", () => {
  it("lists distinct trimmed names in the order first seen", () => {
    expect(friendNames([rec({ names: ["麻糬", "小黑炭"] }), rec({ names: [" 麻糬 ", "阿福"] })])).toEqual(["麻糬", "小黑炭", "阿福"]);
  });

  it("skips records whose payload is not a list of names", () => {
    expect(friendNames([rec({}), rec({ names: "麻糬" }), rec({ names: [1, "", "  ", "阿福"] })])).toEqual(["阿福"]);
    expect(friendNames([])).toEqual([]);
  });
});
```

`src/record-types/friend.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { friendType } from "@/record-types/friend";

const messages = (v: unknown) => {
  const r = friendType.payloadSchema.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe("friend type", () => {
  it("is a dog activity type", () => {
    expect(friendType.code).toBe("friend");
    expect(friendType.category).toBe("activity");
    expect(friendType.species).toEqual(["dog"]);
  });

  it("needs 1 to 10 names of at most 20 characters", () => {
    expect(messages({ names: ["麻糬"] })).toEqual([]);
    expect(messages({ names: [] })).toEqual(["請至少加一個朋友"]);
    expect(messages({ names: Array.from({ length: 11 }, (_, i) => `n${i}`) })).toEqual(["最多 10 個"]);
    expect(messages({ names: ["x".repeat(21)] })).toEqual(["名字最多 20 字"]);
    expect(messages({ names: ["  "] })).not.toEqual([]);
  });

  it("summarises who the pet played with", () => {
    const r: PetRecord = { id: "r", petId: "p", type: "friend", occurredAt: "", photoIds: [], payload: { names: ["麻糬", "小黑炭"] }, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
    expect(friendType.summary(r)).toBe("和 麻糬、小黑炭 玩");
  });
});
```

`src/record-types/index.test.ts` 的順序陣列換成:

```ts
      "feeding", "water", "weight", "poop", "pee", "litter_clean", "grooming", "bedding_wash", "medication", "deworming", "rabies_vaccine", "combo_vaccine", "skin", "joint", "condition", "outing", "friend", "vet_visit", "note",
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run src/data/repos/recordRepo.test.ts src/domain/friendNames.test.ts src/record-types`
Expected: FAIL(`listOfType` 不是 function;找不到 `friendNames`、`friend` 模組;index 少一個型別)。

- [ ] **Step 3: 實作 repo、domain、hook**

`src/data/repos/recordRepo.ts`,在 `latestOfType` 方法之後加入:

```ts
  /** The newest `limit` records of one type across the given pets, newest first. */
  async listOfType(petIds: string[], type: string, limit: number): Promise<PetRecord[]> {
    const lists = await Promise.all(
      petIds.map((petId) =>
        db.records
          .where("[petId+type+occurredAt]")
          .between([petId, type, Dexie.minKey], [petId, type, Dexie.maxKey])
          .reverse()
          .filter(alive)
          .limit(limit)
          .toArray(),
      ),
    );
    return lists
      .flat()
      .sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : a.occurredAt > b.occurredAt ? -1 : 0))
      .slice(0, limit);
  },
```

`src/domain/friendNames.ts`:

```ts
import type { PetRecord } from "@/data/types";

/** Distinct friend names from friend records, in the order first seen (pass the newest record first). */
export function friendNames(records: PetRecord[]): string[] {
  const seen = new Set<string>();
  for (const r of records) {
    const names = (r.payload as { names?: unknown } | undefined)?.names;
    if (!Array.isArray(names)) continue;
    for (const n of names) {
      if (typeof n === "string" && n.trim()) seen.add(n.trim());
    }
  }
  return [...seen];
}
```

`src/hooks/useFriendNames.ts`:

```ts
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { recordRepo } from "@/data/repos/recordRepo";
import type { PetRecord } from "@/data/types";
import { friendNames } from "@/domain/friendNames";
import { usePets } from "@/hooks/usePets";

/** Names used in the 50 most recent friend records of the active pets, newest first. */
export function useFriendNames(): string[] {
  const pets = usePets();
  const petIdsKey = (pets ?? []).map((p) => p.id).join(",");
  const records = useLiveQuery(() => (petIdsKey ? recordRepo.listOfType(petIdsKey.split(","), "friend", 50) : Promise.resolve([] as PetRecord[])), [petIdsKey]);
  return useMemo(() => friendNames(records ?? []), [records]);
}
```

- [ ] **Step 4: 實作型別**

`src/record-types/friend.tsx`:

```tsx
import { Users, X } from "lucide-react";
import { useState } from "react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { payloadError } from "@/components/form/formUtils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFriendNames } from "@/hooks/useFriendNames";
import type { RecordFormProps, RecordTypeDef } from "./types";

const MAX_NAMES = 10;
const MAX_NAME_LENGTH = 20;

const schema = z.object({
  names: z.array(z.string().trim().min(1, "名字不可空白").max(MAX_NAME_LENGTH, "名字最多 20 字")).min(1, "請至少加一個朋友").max(MAX_NAMES, "最多 10 個"),
});
export type FriendPayload = z.infer<typeof schema>;

function NamesInput({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const suggestions = useFriendNames().filter((n) => !value.includes(n));

  function add(raw: string) {
    const name = raw.trim();
    if (!name || value.length >= MAX_NAMES || value.includes(name)) return;
    onChange([...value, name]);
  }

  function commitDraft() {
    add(draft);
    setDraft("");
  }

  return (
    <div className="space-y-3">
      {value.length > 0 && (
        <ul aria-label="已加入" className="flex flex-wrap gap-2">
          {value.map((n) => (
            <li key={n}>
              <button
                type="button"
                aria-label={`移除 ${n}`}
                onClick={() => onChange(value.filter((x) => x !== n))}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-pill border border-primary bg-primary-soft px-4 text-sm font-semibold text-primary-foreground"
              >
                {n}
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          id="friend-name"
          value={draft}
          maxLength={MAX_NAME_LENGTH}
          className="h-12 text-base"
          placeholder="朋友的名字"
          onChange={(e) => setDraft(e.target.value)}
          // A name typed but not added is still meant to be saved: 儲存 blurs this input first.
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            commitDraft();
          }}
        />
        <Button type="button" variant="outline" className="h-12 shrink-0 rounded-control px-4" onClick={commitDraft}>
          加入
        </Button>
      </div>
      {suggestions.length > 0 && (
        <div role="group" aria-label="以前記過的名字" className="flex flex-wrap gap-2">
          {suggestions.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => add(n)}
              className="min-h-11 cursor-pointer rounded-pill border border-border bg-card px-4 text-sm font-semibold text-foreground active:bg-muted"
            >
              {n}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function FriendForm({ form }: RecordFormProps) {
  return (
    <Field label="和誰玩" htmlFor="friend-name" error={payloadError(form, "names")}>
      <Controller control={form.control} name="payload.names" render={({ field }) => <NamesInput value={(field.value as string[] | undefined) ?? []} onChange={field.onChange} />} />
    </Field>
  );
}

export const friendType: RecordTypeDef<FriendPayload> = {
  code: "friend",
  label: "朋友",
  icon: Users,
  category: "activity",
  species: ["dog"],
  payloadSchema: schema,
  defaultPayload: { names: ["朋友"] },
  formDefaults: { names: [] },
  Form: FriendForm,
  summary: (r) => `和 ${(r.payload as FriendPayload).names.join("、")} 玩`,
};
```

`src/record-types/index.ts`:加入 `import { friendType } from "./friend";`,並在註冊陣列的 `outingType,` 之後插入 `friendType,`。

- [ ] **Step 5: 跑單元測試確認通過**

Run: `npx vitest run src/data/repos/recordRepo.test.ts src/domain/friendNames.test.ts src/record-types`
Expected: PASS。

- [ ] **Step 6: 寫 e2e**

在 `tests/e2e/record.spec.ts` 檔尾加入:

```ts
test("a friend name typed but not added is still saved, and is offered next time", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "朋友", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByPlaceholder("朋友的名字").fill("麻糬");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /朋友.*和 麻糬 玩/ })).toBeVisible();

  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "朋友", exact: true }).click();
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(sheet.getByRole("alert")).toContainText("請至少加一個朋友");
  await sheet.getByRole("group", { name: "以前記過的名字" }).getByRole("button", { name: "麻糬" }).click();
  await sheet.getByPlaceholder("朋友的名字").fill("阿福");
  await sheet.getByRole("button", { name: "加入" }).click();
  await expect(sheet.getByRole("button", { name: "移除 阿福" })).toBeVisible();
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /朋友.*和 麻糬、阿福 玩/ })).toBeVisible();
});
```

- [ ] **Step 7: 跑全部檢查**

Run: `npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e`
Expected: 全過。

- [ ] **Step 8: Commit**

```bash
git add src/data/repos src/domain/friendNames.ts src/domain/friendNames.test.ts src/hooks/useFriendNames.ts src/record-types tests/e2e/record.spec.ts
git commit -m "feat(records): friend type with names remembered from earlier records"
```

---

### Task 6: 支出型別與記帳計算

**Files:**
- Create: `src/domain/expense/categories.ts`
- Create: `src/domain/expense/expense.ts`、`src/domain/expense/expense.test.ts`
- Modify: `src/domain/time.ts`(在 `dayRangeIso` 之後加兩個函式)、`src/domain/time.test.ts`
- Create: `src/record-types/expense.tsx`、`src/record-types/expense.test.ts`
- Modify: `src/record-types/vetVisit.tsx:13`(只改註解)
- Modify: `src/record-types/index.ts`、`src/record-types/index.test.ts`

**Interfaces:**
- Consumes: 無。
- Produces:
  - `src/domain/expense/categories.ts`:`EXPENSE_CATEGORIES`(`{ code, label }[]`,順序 food/medical/grooming/supplies/other)、`type ExpenseCategory`、`EXPENSE_CATEGORY_CODES`、`expenseCategoryLabel(code: string): string`、`isExpenseCategory(v: unknown): v is ExpenseCategory`
  - `src/domain/expense/expense.ts`:
    - `interface ExpenseRow { recordId: string; petId: string; occurredAt: string; amount: number; category: ExpenseCategory; label: string; source: "expense" | "vet_visit" }`
    - `interface ExpenseSummary { total: number; byCategory: Record<ExpenseCategory, number> }`
    - `toExpenseRows(records: PetRecord[]): ExpenseRow[]`
    - `monthSummary(rows: ExpenseRow[]): ExpenseSummary`
    - `yearSummary(rows: ExpenseRow[], year: number): ExpenseSummary & { byMonth: number[] }`
    - `formatAmount(amount: number): string`(`$1,200`)
  - `src/domain/time.ts`:`monthRangeIso(year: number, month: number): { from: string; to: string }`(month 為 1–12)、`yearRangeIso(year: number): { from: string; to: string }`
  - `expenseType`(代碼 `expense`,payload `{ amount: number; category: ExpenseCategory; item?: string }`)

- [ ] **Step 1: 寫失敗的測試**

`src/domain/expense/expense.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { formatAmount, monthSummary, toExpenseRows, yearSummary } from "@/domain/expense/expense";

/** Local wall-clock time as ISO, so the tests pass in any timezone. */
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString();

function rec(id: string, type: string, occurredAt: string, payload: unknown, extra: Partial<PetRecord> = {}): PetRecord {
  return { id, petId: "p1", type, occurredAt, photoIds: [], payload: payload as Record<string, unknown>, source: "manual", createdAt: "", updatedAt: "", dirty: 0, ...extra };
}

describe("toExpenseRows", () => {
  it("turns expense records and vet visits with a cost into rows, newest first", () => {
    const rows = toExpenseRows([
      rec("e1", "expense", at(2026, 10, 1), { amount: 1200, category: "food", item: "飼料" }),
      rec("v1", "vet_visit", at(2026, 10, 2), { clinic: "毛毛動物醫院", reason: "複診", cost: 1500 }),
      rec("e2", "expense", at(2026, 9, 30), { amount: 580, category: "supplies" }),
      rec("w1", "water", at(2026, 10, 2), { amountMl: 100 }),
    ]);
    expect(rows).toEqual([
      { recordId: "v1", petId: "p1", occurredAt: at(2026, 10, 2), amount: 1500, category: "medical", label: "毛毛動物醫院", source: "vet_visit" },
      { recordId: "e1", petId: "p1", occurredAt: at(2026, 10, 1), amount: 1200, category: "food", label: "飼料", source: "expense" },
      { recordId: "e2", petId: "p1", occurredAt: at(2026, 9, 30), amount: 580, category: "supplies", label: "", source: "expense" },
    ]);
  });

  it("skips vet visits without a positive cost", () => {
    expect(
      toExpenseRows([
        rec("v1", "vet_visit", at(2026, 10, 2), { clinic: "A", reason: "x" }),
        rec("v2", "vet_visit", at(2026, 10, 2), { clinic: "A", reason: "x", cost: 0 }),
      ]),
    ).toEqual([]);
  });

  it("skips broken or deleted rows instead of throwing", () => {
    expect(
      toExpenseRows([
        rec("b1", "expense", at(2026, 10, 1), { amount: "1200", category: "food" }),
        rec("b2", "expense", at(2026, 10, 1), { amount: 12.5, category: "food" }),
        rec("b3", "expense", at(2026, 10, 1), { amount: -5, category: "food" }),
        rec("b4", "expense", at(2026, 10, 1), { amount: 100, category: "toys" }),
        rec("b5", "expense", at(2026, 10, 1), null),
        rec("b6", "vet_visit", at(2026, 10, 1), { clinic: 5, reason: "x", cost: 300 }),
        rec("b7", "expense", at(2026, 10, 1), { amount: 100, category: "food" }, { deletedAt: at(2026, 10, 2) }),
      ]),
    ).toEqual([{ recordId: "b6", petId: "p1", occurredAt: at(2026, 10, 1), amount: 300, category: "medical", label: "", source: "vet_visit" }]);
  });
});

describe("monthSummary / yearSummary", () => {
  const rows = toExpenseRows([
    rec("e1", "expense", at(2026, 1, 1, 0), { amount: 100, category: "food" }),
    rec("e2", "expense", at(2026, 10, 1), { amount: 1200, category: "food" }),
    rec("v1", "vet_visit", at(2026, 10, 2), { clinic: "A", reason: "x", cost: 1500 }),
    rec("e3", "expense", at(2026, 12, 31, 23), { amount: 50, category: "other" }),
    rec("e4", "expense", at(2027, 1, 1, 0), { amount: 999, category: "other" }),
  ]);

  it("monthSummary totals the rows it is given, by category", () => {
    expect(monthSummary([])).toEqual({ total: 0, byCategory: { food: 0, medical: 0, grooming: 0, supplies: 0, other: 0 } });
    const october = rows.filter((r) => ["e2", "v1"].includes(r.recordId));
    expect(monthSummary(october)).toEqual({ total: 2700, byCategory: { food: 1200, medical: 1500, grooming: 0, supplies: 0, other: 0 } });
  });

  it("yearSummary buckets by local month and ignores other years", () => {
    const y = yearSummary(rows, 2026);
    expect(y.total).toBe(2850);
    expect(y.byCategory).toEqual({ food: 1300, medical: 1500, grooming: 0, supplies: 0, other: 50 });
    expect(y.byMonth).toEqual([100, 0, 0, 0, 0, 0, 0, 0, 0, 2700, 0, 50]);
    expect(yearSummary(rows, 2027).total).toBe(999);
    expect(yearSummary(rows, 2025).byMonth).toEqual(Array(12).fill(0));
  });
});

describe("formatAmount", () => {
  it("prefixes $ and groups thousands", () => {
    expect(formatAmount(0)).toBe("$0");
    expect(formatAmount(1200)).toBe("$1,200");
    expect(formatAmount(9999999)).toBe("$9,999,999");
  });
});
```

`src/domain/time.test.ts`:import 加上 `monthRangeIso` 與 `yearRangeIso`,並在檔尾加入:

```ts
describe("monthRangeIso / yearRangeIso", () => {
  it("covers the local month from its first millisecond to its last", () => {
    expect(monthRangeIso(2026, 10)).toEqual({ from: new Date(2026, 9, 1).toISOString(), to: new Date(2026, 9, 31, 23, 59, 59, 999).toISOString() });
    expect(monthRangeIso(2026, 2).to).toBe(new Date(2026, 1, 28, 23, 59, 59, 999).toISOString());
    expect(monthRangeIso(2028, 2).to).toBe(new Date(2028, 1, 29, 23, 59, 59, 999).toISOString());
    expect(monthRangeIso(2026, 12)).toEqual({ from: new Date(2026, 11, 1).toISOString(), to: new Date(2026, 11, 31, 23, 59, 59, 999).toISOString() });
  });
  it("covers the local year", () => {
    expect(yearRangeIso(2026)).toEqual({ from: new Date(2026, 0, 1).toISOString(), to: new Date(2026, 11, 31, 23, 59, 59, 999).toISOString() });
  });
});
```

(先看 `src/domain/time.test.ts` 現有的 import 寫法,把兩個名字加進同一個 import;檔內已有 `describe`、`expect`、`it`。)

`src/record-types/expense.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { expenseType } from "@/record-types/expense";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "expense", occurredAt: "2026-10-02T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}
const ok = (v: unknown) => expenseType.payloadSchema.safeParse(v).success;

describe("expense type", () => {
  it("is an activity type for dogs and cats", () => {
    expect(expenseType.code).toBe("expense");
    expect(expenseType.category).toBe("activity");
    expect(expenseType.species).toEqual(["dog", "cat"]);
  });

  it("amount is a whole number from 1 to 9,999,999 in a known category", () => {
    expect(ok({ amount: 1, category: "food" })).toBe(true);
    expect(ok({ amount: 9_999_999, category: "other", item: "飼料" })).toBe(true);
    expect(ok({ amount: 0, category: "food" })).toBe(false);
    expect(ok({ amount: 10_000_000, category: "food" })).toBe(false);
    expect(ok({ amount: 12.5, category: "food" })).toBe(false);
    expect(ok({ category: "food" })).toBe(false);
    expect(ok({ amount: 100, category: "toys" })).toBe(false);
    expect(ok({ amount: 100, category: "food", item: "x".repeat(41) })).toBe(false);
  });

  it("summarises category, item and amount", () => {
    expect(expenseType.summary(rec({ amount: 1200, category: "food", item: "飼料" }))).toBe("食物 · 飼料 $1,200");
    expect(expenseType.summary(rec({ amount: 580, category: "supplies" }))).toBe("用品 $580");
  });
});
```

`src/record-types/index.test.ts` 的順序陣列換成:

```ts
      "feeding", "water", "weight", "poop", "pee", "litter_clean", "grooming", "bedding_wash", "medication", "deworming", "rabies_vaccine", "combo_vaccine", "skin", "joint", "condition", "outing", "friend", "vet_visit", "expense", "note",
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run src/domain/expense src/domain/time.test.ts src/record-types`
Expected: FAIL(找不到 `expense` 模組;`monthRangeIso` 不是 function;index 少一個型別)。

- [ ] **Step 3: 實作 domain**

`src/domain/expense/categories.ts`:

```ts
export const EXPENSE_CATEGORIES = [
  { code: "food", label: "食物" },
  { code: "medical", label: "醫療" },
  { code: "grooming", label: "美容" },
  { code: "supplies", label: "用品" },
  { code: "other", label: "其他" },
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]["code"];

export const EXPENSE_CATEGORY_CODES = EXPENSE_CATEGORIES.map((c) => c.code) as [ExpenseCategory, ...ExpenseCategory[]];

const labelByCode = new Map<string, string>(EXPENSE_CATEGORIES.map((c) => [c.code, c.label]));

export function expenseCategoryLabel(code: string): string {
  return labelByCode.get(code) ?? code;
}

export function isExpenseCategory(v: unknown): v is ExpenseCategory {
  return typeof v === "string" && labelByCode.has(v);
}
```

`src/domain/expense/expense.ts`:

```ts
import type { PetRecord } from "@/data/types";
import { EXPENSE_CATEGORIES, type ExpenseCategory, isExpenseCategory } from "./categories";

export interface ExpenseRow {
  recordId: string;
  petId: string;
  occurredAt: string;
  amount: number;
  category: ExpenseCategory;
  /** expense: the item ("" when not filled in); vet_visit: the clinic. */
  label: string;
  source: "expense" | "vet_visit";
}

export interface ExpenseSummary {
  total: number;
  byCategory: Record<ExpenseCategory, number>;
}

function isAmount(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v > 0;
}

function text(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/**
 * The one place that decides what counts as an expense: expense records, plus vet visits
 * with a cost (as medical). Rows that do not have a usable amount or category are skipped,
 * so synced or restored data that fails the form's validation cannot break the page.
 */
export function toExpenseRows(records: PetRecord[]): ExpenseRow[] {
  const rows: ExpenseRow[] = [];
  for (const r of records) {
    if (r.deletedAt) continue;
    const p = (r.payload ?? {}) as Record<string, unknown>;
    const base = { recordId: r.id, petId: r.petId, occurredAt: r.occurredAt };
    if (r.type === "expense") {
      if (isAmount(p.amount) && isExpenseCategory(p.category)) rows.push({ ...base, amount: p.amount, category: p.category, label: text(p.item), source: "expense" });
    } else if (r.type === "vet_visit") {
      if (isAmount(p.cost)) rows.push({ ...base, amount: p.cost, category: "medical", label: text(p.clinic), source: "vet_visit" });
    }
  }
  return rows.sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : a.occurredAt > b.occurredAt ? -1 : 0));
}

function emptyByCategory(): Record<ExpenseCategory, number> {
  return Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c.code, 0])) as Record<ExpenseCategory, number>;
}

/** Totals of the rows given; the caller passes one month's rows. */
export function monthSummary(rows: ExpenseRow[]): ExpenseSummary {
  const byCategory = emptyByCategory();
  let total = 0;
  for (const r of rows) {
    byCategory[r.category] += r.amount;
    total += r.amount;
  }
  return { total, byCategory };
}

/** Totals for one local calendar year, with a 12-slot month breakdown (index 0 = January). */
export function yearSummary(rows: ExpenseRow[], year: number): ExpenseSummary & { byMonth: number[] } {
  const byMonth: number[] = Array(12).fill(0);
  const inYear = rows.filter((r) => new Date(r.occurredAt).getFullYear() === year);
  for (const r of inYear) byMonth[new Date(r.occurredAt).getMonth()] += r.amount;
  return { ...monthSummary(inYear), byMonth };
}

export function formatAmount(amount: number): string {
  return `$${amount.toLocaleString("zh-TW")}`;
}
```

`src/domain/time.ts`,在 `dayRangeIso` 之後加入:

```ts
/** month is 1-12. Local calendar month, first to last millisecond. */
export function monthRangeIso(year: number, month: number): { from: string; to: string } {
  const start = new Date(year, month - 1, 1);
  const end = new Date(year, month, 0, 23, 59, 59, 999);
  return { from: start.toISOString(), to: end.toISOString() };
}

export function yearRangeIso(year: number): { from: string; to: string } {
  return { from: new Date(year, 0, 1).toISOString(), to: new Date(year, 11, 31, 23, 59, 59, 999).toISOString() };
}
```

- [ ] **Step 4: 實作型別**

`src/record-types/expense.tsx`:

```tsx
import { Wallet } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { emptyToUndefined, payloadError, toIntOrUndefined } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_CODES, type ExpenseCategory, expenseCategoryLabel } from "@/domain/expense/categories";
import { formatAmount } from "@/domain/expense/expense";
import type { RecordFormProps, RecordTypeDef } from "./types";

const schema = z.object({
  amount: z.int({ error: "請填整數金額" }).min(1, "金額要大於 0").max(9_999_999, "金額太大"),
  category: z.enum(EXPENSE_CATEGORY_CODES, { error: "請選分類" }),
  item: z.string().trim().max(40, "最多 40 字").optional(),
});
export type ExpensePayload = z.infer<typeof schema>;

function ExpenseForm({ form }: RecordFormProps) {
  return (
    <>
      <Field label="金額(元)" htmlFor="expense-amount" error={payloadError(form, "amount")}>
        <Input
          id="expense-amount"
          type="number"
          inputMode="numeric"
          min="1"
          step="1"
          className="h-12 text-base"
          {...form.register("payload.amount", { setValueAs: toIntOrUndefined })}
        />
      </Field>
      <Field label="分類" error={payloadError(form, "category")}>
        <Controller
          control={form.control}
          name="payload.category"
          render={({ field }) => (
            <ChoiceChips
              ariaLabel="分類"
              options={EXPENSE_CATEGORIES.map((c) => ({ value: c.code, label: c.label }))}
              value={field.value as ExpenseCategory | undefined}
              onChange={(v) => v && field.onChange(v)}
            />
          )}
        />
      </Field>
      <Field label="品項(可留空)" htmlFor="expense-item" error={payloadError(form, "item")}>
        <Input id="expense-item" className="h-12 text-base" placeholder="飼料、玩具、美容…" {...form.register("payload.item", { setValueAs: emptyToUndefined })} />
      </Field>
    </>
  );
}

export const expenseType: RecordTypeDef<ExpensePayload> = {
  code: "expense",
  label: "支出",
  icon: Wallet,
  category: "activity",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { amount: 100, category: "other" },
  formDefaults: { amount: undefined, category: "food" },
  Form: ExpenseForm,
  summary: (r) => {
    const p = r.payload as ExpensePayload;
    const what = p.item ? `${expenseCategoryLabel(p.category)} · ${p.item}` : expenseCategoryLabel(p.category);
    return `${what} ${formatAmount(p.amount)}`;
  },
};
```

`src/record-types/vetVisit.tsx` 第 13 行的註解換成:

```ts
  // The expense tab derives a medical expense from cost at read time (src/domain/expense/).
```

`src/record-types/index.ts`:加入 `import { expenseType } from "./expense";`,並在註冊陣列的 `vetVisitType,` 之後插入 `expenseType,`。

- [ ] **Step 5: 跑檢查**

Run: `npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e`
Expected: 全過(這個任務沒有新的 e2e;支出的 e2e 在 Task 8,跑一次是確認型別選擇器多了「支出」沒有打壞既有測試)。

- [ ] **Step 6: Commit**

```bash
git add src/domain/expense src/domain/time.ts src/domain/time.test.ts src/record-types
git commit -m "feat(expense): expense record type and read-time expense rows"
```

---

### Task 7: 存檔後提示建立提醒

**Files:**
- Modify: `src/pages/more/scheduleForm.ts`(加一個函式)
- Modify: `src/pages/more/ScheduleFormPage.tsx`(讀查詢參數預填)
- Modify: `src/components/record/RecordSheet.tsx`(`submit` 的新增分支)
- Test: `src/pages/more/scheduleForm.test.ts`、`tests/e2e/record.spec.ts`

**Interfaces:**
- Consumes: Task 2 的 `ScheduleFormValues`、`EMPTY_SCHEDULE_FORM`、`yearly` 選項;Task 3 的 `RecordTypeDef.suggestSchedule`;既有的 `scheduleRepo.listActive(petId: string | null): Promise<Schedule[]>`(只回啟用中、未刪除的排程)。
- Produces:
  - `suggestedScheduleForm(input: { petId: string; recordType: string; title: string; repeat: "monthly" | "yearly"; from: string }): ScheduleFormValues | null`(`from` 是紀錄當天的 dayKey;不是真實日期時回 `null`)
  - 路由約定:`/more/schedules/new?petId=<id>&type=<code>&from=<YYYY-MM-DD>`

- [ ] **Step 1: 寫失敗的單元測試**

`src/pages/more/scheduleForm.test.ts`:import 加上 `suggestedScheduleForm`,並在檔尾加入:

```ts
describe("suggestedScheduleForm", () => {
  const input = { petId: "p1", recordType: "deworming", title: "驅蟲" };

  it("monthly: same day of month, starting the day after the record", () => {
    const v = suggestedScheduleForm({ ...input, repeat: "monthly", from: "2026-10-02" });
    expect(v).toMatchObject({ petId: "p1", recordType: "deworming", title: "驅蟲", kind: "monthly", dayOfMonth: 2, startDate: "2026-10-03", time: "09:00" });
    expect(toNewSchedule(v!).rule).toEqual({ kind: "monthly", dayOfMonth: 2, time: "09:00" });
    expect(suggestedScheduleForm({ ...input, repeat: "monthly", from: "2026-01-31" })).toMatchObject({ dayOfMonth: 31, startDate: "2026-02-01" });
  });

  it("yearly: first reminder one year after the record", () => {
    const v = suggestedScheduleForm({ ...input, repeat: "yearly", from: "2026-10-02" });
    expect(v).toMatchObject({ kind: "yearly", startDate: "2027-10-02" });
    expect(toNewSchedule(v!).rule).toEqual({ kind: "monthly", dayOfMonth: 2, time: "09:00", everyMonths: 12 });
    expect(suggestedScheduleForm({ ...input, repeat: "yearly", from: "2028-02-29" })).toMatchObject({ startDate: "2029-02-28" });
  });

  it("returns null for a date that is not real", () => {
    expect(suggestedScheduleForm({ ...input, repeat: "monthly", from: "" })).toBeNull();
    expect(suggestedScheduleForm({ ...input, repeat: "monthly", from: "abc" })).toBeNull();
    expect(suggestedScheduleForm({ ...input, repeat: "yearly", from: "2026-02-31" })).toBeNull();
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run src/pages/more/scheduleForm.test.ts`
Expected: FAIL(`suggestedScheduleForm` 沒有 export)。

- [ ] **Step 3: 實作預填函式**

`src/pages/more/scheduleForm.ts`:最上方 import 換成

```ts
import { addDays, addYears } from "date-fns";
import { z } from "zod";
import type { NewSchedule, Schedule, ScheduleRule, Weekday } from "@/data/types";
import { dayKey, fromDayKey } from "@/domain/time";
```

在 `toFormValues` 之後加入:

```ts
/**
 * Form values for the reminder offered after a record is saved. `from` is the record's local day.
 * Returns null when `from` is not a real date (it comes from the URL).
 */
export function suggestedScheduleForm(input: { petId: string; recordType: string; title: string; repeat: "monthly" | "yearly"; from: string }): ScheduleFormValues | null {
  if (!DAY.test(input.from)) return null;
  const day = fromDayKey(input.from);
  if (dayKey(day) !== input.from) return null; // e.g. 2026-02-31 rolls over to March
  const base = { ...EMPTY_SCHEDULE_FORM, petId: input.petId, recordType: input.recordType, title: input.title };
  if (input.repeat === "monthly") return { ...base, kind: "monthly", dayOfMonth: day.getDate(), startDate: dayKey(addDays(day, 1)) };
  return { ...base, kind: "yearly", startDate: dayKey(addYears(day, 1)) };
}
```

(`addYears` 對 2/29 會落在隔年 2/28。)

- [ ] **Step 4: 跑單元測試確認通過**

Run: `npx vitest run src/pages/more/scheduleForm.test.ts`
Expected: PASS。

- [ ] **Step 5: 表單頁讀查詢參數**

`src/pages/more/ScheduleFormPage.tsx`:

- `import { useNavigate, useParams } from "react-router";` 換成 `import { useNavigate, useParams, useSearchParams } from "react-router";`
- `./scheduleForm` 的 import 加上 `suggestedScheduleForm`(放在 `scheduleFormSchema,` 之後)。
- 在 `ScheduleFormBody` 內 `const isEdit = Boolean(scheduleId);` 之後加一行 `const [params] = useSearchParams();`
- 載入用的 `useEffect` 裡,最後兩行

```ts
    loadedRef.current = true;
    form.reset({ ...EMPTY_SCHEDULE_FORM, petId: currentPet?.id ?? pets[0]?.id ?? "", startDate: dayKey(new Date()) });
  }, [isEdit, schedule, petsLoading, currentPet, pets, form]);
```

換成

```ts
    loadedRef.current = true;
    // Opened from the "建立提醒" prompt after saving a record: prefill pet, type and repeat.
    const suggestedDef = getRecordType(params.get("type") ?? "");
    const suggestedPet = pets.find((p) => p.id === params.get("petId"));
    const suggested =
      suggestedDef?.suggestSchedule && suggestedPet
        ? suggestedScheduleForm({ petId: suggestedPet.id, recordType: suggestedDef.code, title: suggestedDef.label, repeat: suggestedDef.suggestSchedule, from: params.get("from") ?? "" })
        : null;
    form.reset(suggested ?? { ...EMPTY_SCHEDULE_FORM, petId: currentPet?.id ?? pets[0]?.id ?? "", startDate: dayKey(new Date()) });
  }, [isEdit, schedule, petsLoading, currentPet, pets, form, params]);
```

- [ ] **Step 6: 紀錄表單存檔後提示**

先確認 sonner 的單一 toast 支援 `classNames.actionButton` 與 `action: { label, onClick }`:

Run: `grep -n "classNames?: ToastClassnames\|actionButton?: string\|action?: Action" node_modules/sonner/dist/index.d.ts`
Expected: 三種都有輸出(寫計畫時已確認 sonner 2.0.8 有)。

`src/components/record/RecordSheet.tsx`:

- 加入 import(照既有的字母順序插入):

```ts
import { useNavigate } from "react-router";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
```

- `import { nowIso, toLocalInputValue } from "@/domain/time";` 換成 `import { dayKey, nowIso, toLocalInputValue } from "@/domain/time";`
- 在 `TypedSheet` 內 `const [petId, setPetId] = useState(initialPetId);` 之前加一行 `const navigate = useNavigate();`
- `submit` 裡的

```ts
    } else {
      await recordRepo.add(data);
      toast.success("已記錄");
    }
```

換成

```ts
    } else {
      await recordRepo.add(data);
      // Only manual records pass through this sheet (todo ticks do not), so a ticked reminder is never asked again.
      const offerReminder = def.suggestSchedule !== undefined && !(await scheduleRepo.listActive(petId)).some((s) => s.recordType === def.code);
      if (offerReminder) {
        const to = `/more/schedules/new?petId=${encodeURIComponent(petId)}&type=${def.code}&from=${dayKey(data.occurredAt)}`;
        toast.success("已記錄。要建立下次提醒嗎?", { duration: 10_000, classNames: { actionButton: "min-h-11 px-4" }, action: { label: "建立提醒", onClick: () => navigate(to) } });
      } else {
        toast.success("已記錄");
      }
    }
```

- [ ] **Step 7: 寫 e2e**

在 `tests/e2e/record.spec.ts` 檔尾加入:

```ts
test("saving a deworming record offers a monthly reminder, once", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "驅蟲", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await page.getByRole("button", { name: "建立提醒" }).click();

  await expect(page).toHaveURL(/\/more\/schedules\/new\?/);
  await expect(page.getByLabel("標題")).toHaveValue("驅蟲");
  await expect(page.getByRole("radio", { name: "驅蟲" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "每月" })).toBeChecked();
  const day = new Date().getDate();
  await expect(page.getByLabel("每月幾日")).toHaveValue(String(day));
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);
  await expect(page.getByText(`驅蟲 · 每月 ${day} 日 09:00`)).toBeVisible();

  // The pet now has a deworming reminder: the next record is saved without the offer.
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "驅蟲", exact: true }).click();
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByText("已記錄", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "建立提醒" })).toHaveCount(0);
});

test("a vaccine record offers a yearly reminder starting one year later", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "狂犬病疫苗", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "儲存" }).click();
  await page.getByRole("button", { name: "建立提醒" }).click();

  await expect(page.getByRole("radio", { name: "每年" })).toBeChecked();
  const now = new Date();
  const next = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate());
  if (next.getMonth() !== now.getMonth()) next.setDate(0); // Feb 29 -> Feb 28
  const expected = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
  await expect(page.getByLabel("起始日")).toHaveValue(expected);
});

test("a record type without a suggested reminder saves with the plain toast", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "洗寢具", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "儲存" }).click();
  await expect(page.getByText("已記錄", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "建立提醒" })).toHaveCount(0);
});
```

- [ ] **Step 8: 跑全部檢查**

Run: `npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e`
Expected: 全過。Task 3 的「deworming records the product」測試現在存檔後會出現帶動作鈕的 toast,它只驗卡片文字,不受影響。

- [ ] **Step 9: Commit**

```bash
git add src/pages/more src/components/record/RecordSheet.tsx tests/e2e/record.spec.ts
git commit -m "feat(records): offer a reminder after saving a deworming or vaccine record"
```

---

### Task 8: 記帳頁

**Files:**
- Create: `src/hooks/useExpenses.ts`
- Create: `src/components/expense/CategoryBars.tsx`、`src/components/expense/MonthBars.tsx`、`src/components/expense/ExpenseList.tsx`
- Modify(整檔改寫): `src/pages/ExpensePage.tsx`
- Test: `tests/e2e/expense.spec.ts`

**Interfaces:**
- Consumes:
  - Task 6:`ExpenseRow`、`ExpenseSummary`、`toExpenseRows`、`monthSummary`、`yearSummary`、`formatAmount`(`@/domain/expense/expense`);`EXPENSE_CATEGORIES`、`expenseCategoryLabel`(`@/domain/expense/categories`);`monthRangeIso`、`yearRangeIso`(`@/domain/time`);型別代碼 `expense`。
  - 既有:`useCurrentPet()` 回傳 `{ pets, selection, pet, loading, select }`;`recordRepo.listBetween(petId: string | null, fromIso, toIso)`、`recordRepo.get(id)`;`useRecordSheet()` 的 `openCreate(typeCode, petId)`、`openEdit(record)`;`ALL_PETS`(`@/domain/pet`);`PetSwitcher`、`EmptyState`、`Fab`、`TopBar`、`ChoiceChips`。
- Produces: `useExpenses(selection: string, petIds: string[], range: { from: string; to: string }): ExpenseRow[] | undefined`(載入中為 `undefined`)。M4-B 的報告若要支出資料,用這個 hook 或 `toExpenseRows`。

- [ ] **Step 1: 寫失敗的 e2e**

`tests/e2e/expense.spec.ts`:

```ts
import { expect, test, type Page } from "@playwright/test";

async function createPet(page: Page, name: string, species: "狗" | "貓" = "狗") {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill(name);
  await page.getByRole("radio", { name: species }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);
}

async function addExpense(page: Page, amount: string, item?: string, petName?: string) {
  await page.getByRole("button", { name: "新增支出" }).click();
  const sheet = page.getByRole("dialog");
  if (petName) await sheet.getByRole("radio", { name: petName }).click();
  await sheet.getByLabel("金額(元)").fill(amount);
  if (item) await sheet.getByLabel("品項(可留空)").fill(item);
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(sheet).toBeHidden();
}

const total = (page: Page) => page.getByRole("region", { name: "支出總額" });
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

test("adding and editing an expense updates the month total, category and list", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/expense");
  await expect(page.getByText("這個月沒有支出")).toBeVisible();

  await page.getByRole("button", { name: "新增支出" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(sheet.getByRole("alert")).toContainText("請填整數金額");
  await sheet.getByLabel("金額(元)").fill("1200");
  await sheet.getByLabel("品項(可留空)").fill("飼料");
  await sheet.getByRole("button", { name: "儲存" }).click();

  await expect(total(page)).toContainText("$1,200");
  await expect(page.getByRole("list", { name: "分類小計" })).toContainText("食物");
  const row = page.getByRole("list", { name: "支出明細" }).getByRole("button", { name: /飼料.*\$1,200/ });
  await expect(row).toBeVisible();

  await row.click();
  await sheet.getByLabel("金額(元)").fill("1500");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(total(page)).toContainText("$1,500");

  await page.getByRole("button", { name: "上一月" }).click();
  await expect(page.getByText("這個月沒有支出")).toBeVisible();
  await expect(total(page)).toContainText("$0");
});

test("a vet visit with a cost shows up as a medical expense and follows the visit", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "就醫", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("醫院").fill("毛毛動物醫院");
  await sheet.getByLabel("原因").fill("複診");
  await sheet.getByLabel("費用(元,可留空)").fill("1500");
  await sheet.getByRole("button", { name: "儲存" }).click();

  await page.goto("/expense");
  await expect(total(page)).toContainText("$1,500");
  await expect(page.getByRole("list", { name: "分類小計" })).toContainText("醫療");
  await page.getByRole("list", { name: "支出明細" }).getByRole("button", { name: /毛毛動物醫院.*\$1,500/ }).click();
  await expect(sheet).toContainText("就醫");
  await sheet.getByLabel("費用(元,可留空)").fill("800");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(total(page)).toContainText("$800");
});

test("the year view totals the months and a month bar opens that month", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/expense");
  await addExpense(page, "1200", "飼料");
  await addExpense(page, "300");
  const now = new Date();

  await page.getByRole("radio", { name: "年", exact: true }).click();
  await expect(page.getByRole("heading", { name: `${now.getFullYear()} 年`, exact: true })).toBeVisible();
  await expect(total(page)).toContainText("$1,500");
  await expect(page.getByRole("list", { name: "支出明細" })).toHaveCount(0);

  await page.getByRole("button", { name: "上一年" }).click();
  await expect(page.getByText("這一年沒有支出")).toBeVisible();
  await page.getByRole("button", { name: "下一年" }).click();

  await page.getByRole("button", { name: `${now.getMonth() + 1} 月 $1,500`, exact: true }).click();
  await expect(page.getByRole("heading", { name: `${now.getFullYear()} 年 ${now.getMonth() + 1} 月`, exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "支出明細" }).getByRole("button")).toHaveCount(2);
});

test("all-pets mode sums every pet and tags the rows; one pet shows only its own", async ({ page }) => {
  await createPet(page, "小黑");
  await createPet(page, "咪咪", "貓");
  await page.goto("/expense");
  await page.getByRole("button", { name: "全部" }).click();
  await addExpense(page, "1200", "飼料", "小黑");
  await addExpense(page, "300", "貓砂", "咪咪");

  await expect(total(page)).toContainText("$1,500");
  const list = page.getByRole("list", { name: "支出明細" });
  await expect(list.getByRole("button", { name: /貓砂.*咪咪.*\$300/ })).toBeVisible();
  await expect(list.getByRole("button", { name: /飼料.*小黑.*\$1,200/ })).toBeVisible();

  await page.getByRole("group", { name: "切換寵物" }).getByRole("button", { name: /咪咪/ }).click();
  await expect(total(page)).toContainText("$300");
  await expect(list.getByRole("button")).toHaveCount(1);
});

test("the expense page does not scroll sideways at 375px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await createPet(page, "小黑");
  await page.goto("/expense");
  await addExpense(page, "9999999", "很長很長很長很長很長很長很長很長很長很長的品項名稱一二三四五六七八九十");
  await expect(total(page)).toContainText("$9,999,999");
  expect(await noOverflow(page)).toBe(false);
  await page.getByRole("radio", { name: "年", exact: true }).click();
  await expect(page.getByRole("group", { name: "各月支出" })).toBeVisible();
  expect(await noOverflow(page)).toBe(false);
});
```

- [ ] **Step 2: 跑 e2e 確認失敗**

Run: `npx playwright test tests/e2e/expense.spec.ts`
Expected: 5 個測試都 FAIL(記帳頁還是空殼,找不到「這個月沒有支出」或「新增支出」)。

- [ ] **Step 3: 實作 hook**

`src/hooks/useExpenses.ts`:

```ts
import { useLiveQuery } from "dexie-react-hooks";
import { recordRepo } from "@/data/repos/recordRepo";
import { type ExpenseRow, toExpenseRows } from "@/domain/expense/expense";
import { ALL_PETS } from "@/domain/pet";

/**
 * Expense rows in the ISO range. selection: a pet id, ALL_PETS, or "" (no pets yet).
 * In all-pets mode only the given (active) pets' records are kept. undefined while loading.
 */
export function useExpenses(selection: string, petIds: string[], range: { from: string; to: string }): ExpenseRow[] | undefined {
  // Arrays are compared by identity; join them so callers can pass a fresh array each render.
  const petIdsKey = petIds.join(",");
  return useLiveQuery(async () => {
    if (!selection) return [];
    const all = selection === ALL_PETS;
    const records = await recordRepo.listBetween(all ? null : selection, range.from, range.to);
    const keep = new Set(petIdsKey.split(","));
    return toExpenseRows(all ? records.filter((r) => keep.has(r.petId)) : records);
  }, [selection, petIdsKey, range.from, range.to]);
}
```

- [ ] **Step 4: 實作三個區塊元件**

`src/components/expense/CategoryBars.tsx`:

```tsx
import { EXPENSE_CATEGORIES } from "@/domain/expense/categories";
import { type ExpenseSummary, formatAmount } from "@/domain/expense/expense";

/** One row per category that has spending: label, amount and its share of the total. */
export function CategoryBars({ summary }: { summary: ExpenseSummary }) {
  const shown = EXPENSE_CATEGORIES.filter((c) => summary.byCategory[c.code] > 0);
  if (shown.length === 0) return null;
  return (
    <ul aria-label="分類小計" className="space-y-3 rounded-card bg-card p-4 shadow-card">
      {shown.map((c) => {
        const amount = summary.byCategory[c.code];
        return (
          <li key={c.code}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold">{c.label}</span>
              <span>{formatAmount(amount)}</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-pill bg-muted">
              <div className="h-full rounded-pill bg-primary" style={{ width: `${Math.round((amount / summary.total) * 100)}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
```

`src/components/expense/MonthBars.tsx`:

```tsx
import { formatAmount } from "@/domain/expense/expense";

interface MonthBarsProps {
  /** 12 totals, index 0 = January. */
  byMonth: number[];
  /** month is 1-12. */
  onPick: (month: number) => void;
}

/** Two rows of six months so every bar stays a 44px touch target at 375px. */
export function MonthBars({ byMonth, onPick }: MonthBarsProps) {
  const max = Math.max(...byMonth, 0);
  return (
    <div role="group" aria-label="各月支出" className="grid grid-cols-6 gap-x-1 gap-y-3 rounded-card bg-card p-4 shadow-card">
      {byMonth.map((amount, i) => (
        <button
          key={i}
          type="button"
          aria-label={`${i + 1} 月 ${formatAmount(amount)}`}
          onClick={() => onPick(i + 1)}
          className="flex min-h-11 min-w-11 cursor-pointer flex-col items-center gap-1 rounded-control transition-colors active:bg-muted"
        >
          <span className="flex h-20 w-full items-end justify-center">
            <span className="w-5 rounded-t-control bg-primary" style={{ height: `${max > 0 ? Math.round((amount / max) * 100) : 0}%` }} />
          </span>
          <span className="text-xs text-muted-foreground">{i + 1}月</span>
        </button>
      ))}
    </div>
  );
}
```

`src/components/expense/ExpenseList.tsx`:

```tsx
import { expenseCategoryLabel } from "@/domain/expense/categories";
import { type ExpenseRow, formatAmount } from "@/domain/expense/expense";

interface ExpenseListProps {
  rows: ExpenseRow[];
  /** Given in all-pets mode: each row is tagged with its pet's name. */
  petNameById?: Map<string, string>;
  onOpen: (row: ExpenseRow) => void;
}

export function ExpenseList({ rows, petNameById, onOpen }: ExpenseListProps) {
  return (
    <ul aria-label="支出明細" className="overflow-hidden rounded-card bg-card shadow-card">
      {rows.map((row) => {
        const d = new Date(row.occurredAt);
        const category = expenseCategoryLabel(row.category);
        const detail = [category, row.source === "vet_visit" ? "就醫" : undefined, petNameById?.get(row.petId)].filter(Boolean).join(" · ");
        return (
          <li key={row.recordId} className="border-b border-border last:border-b-0">
            <button type="button" onClick={() => onOpen(row)} className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-2 text-left transition-colors active:bg-muted">
              <span className="w-11 shrink-0 text-sm text-muted-foreground">
                {d.getMonth() + 1}/{d.getDate()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{row.label || category}</span>
                <span className="block truncate text-sm text-muted-foreground">{detail}</span>
              </span>
              <span className="shrink-0 font-heading">{formatAmount(row.amount)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
```

- [ ] **Step 5: 改寫記帳頁**

`src/pages/ExpensePage.tsx` 整檔換成:

```tsx
import { ChevronLeft, ChevronRight, PawPrint, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";
import { PetSwitcher } from "@/components/PetSwitcher";
import { CategoryBars } from "@/components/expense/CategoryBars";
import { ExpenseList } from "@/components/expense/ExpenseList";
import { MonthBars } from "@/components/expense/MonthBars";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Fab } from "@/components/record/Fab";
import { useRecordSheet } from "@/components/record/RecordSheetProvider";
import { recordRepo } from "@/data/repos/recordRepo";
import { type ExpenseRow, formatAmount, monthSummary, yearSummary } from "@/domain/expense/expense";
import { ALL_PETS } from "@/domain/pet";
import { monthRangeIso, yearRangeIso } from "@/domain/time";
import { useExpenses } from "@/hooks/useExpenses";
import { useCurrentPet } from "@/hooks/usePets";

type Mode = "month" | "year";
const MODES: { value: Mode; label: string }[] = [
  { value: "month", label: "月" },
  { value: "year", label: "年" },
];
const stepButton = "flex size-11 cursor-pointer items-center justify-center rounded-pill transition-colors active:bg-muted";

export default function ExpensePage() {
  const { pets, selection, pet, loading, select } = useCurrentPet();
  const sheet = useRecordSheet();
  const [mode, setMode] = useState<Mode>("month");
  const [period, setPeriod] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });
  const range = useMemo(() => (mode === "month" ? monthRangeIso(period.year, period.month) : yearRangeIso(period.year)), [mode, period.year, period.month]);
  const petIds = useMemo(() => pets.map((p) => p.id), [pets]);
  const rows = useExpenses(selection, petIds, range);

  if (loading) return <TopBar title="記帳" />;

  if (pets.length === 0) {
    return (
      <>
        <TopBar title="記帳" />
        <main className="px-4">
          <EmptyState
            icon={PawPrint}
            title="還沒有寵物"
            description="先新增一隻毛孩,就可以開始記帳。"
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

  function step(delta: number) {
    setPeriod((p) => {
      if (mode === "year") return { ...p, year: p.year + delta };
      const d = new Date(p.year, p.month - 1 + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() + 1 };
    });
  }

  async function open(row: ExpenseRow) {
    const record = await recordRepo.get(row.recordId);
    if (record && !record.deletedAt) sheet.openEdit(record);
  }

  const list = rows ?? [];
  const yearly = mode === "year" ? yearSummary(list, period.year) : null;
  const summary = yearly ?? monthSummary(list);
  const unit = mode === "month" ? "月" : "年";
  const petNameById = selection === ALL_PETS ? new Map(pets.map((p) => [p.id, p.name])) : undefined;

  return (
    <>
      <TopBar title="記帳" />
      <main className="space-y-5 px-4 pb-20">
        <PetSwitcher pets={pets} selection={selection} onSelect={(id) => void select(id)} />

        <ChoiceChips ariaLabel="檢視" options={MODES} value={mode} onChange={(v) => v && setMode(v)} />

        <div className="flex items-center justify-between">
          <button type="button" aria-label={`上一${unit}`} onClick={() => step(-1)} className={stepButton}>
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <h2 className="font-heading text-lg">{mode === "month" ? `${period.year} 年 ${period.month} 月` : `${period.year} 年`}</h2>
          <button type="button" aria-label={`下一${unit}`} onClick={() => step(1)} className={stepButton}>
            <ChevronRight size={22} aria-hidden="true" />
          </button>
        </div>

        <section aria-label="支出總額" className="rounded-card bg-card p-4 shadow-card">
          <p className="text-xs font-semibold text-muted-foreground">{mode === "month" ? "當月支出" : "全年支出"}</p>
          <p className="mt-1 font-heading text-3xl leading-none">{formatAmount(summary.total)}</p>
        </section>

        {rows !== undefined && list.length === 0 && (
          <EmptyState icon={Wallet} title={mode === "month" ? "這個月沒有支出" : "這一年沒有支出"} description="按右下角的 + 記一筆;有填費用的就醫紀錄也會算進來。" />
        )}
        {list.length > 0 && (
          <>
            {yearly && (
              <MonthBars
                byMonth={yearly.byMonth}
                onPick={(month) => {
                  setPeriod({ year: period.year, month });
                  setMode("month");
                }}
              />
            )}
            <CategoryBars summary={summary} />
            {mode === "month" && <ExpenseList rows={list} petNameById={petNameById} onOpen={(row) => void open(row)} />}
          </>
        )}
      </main>
      <Fab label="新增支出" onClick={() => sheet.openCreate("expense", pet?.id ?? pets[0].id)} />
    </>
  );
}
```

說明:

- 所有 hook 都在提早 `return` 之前;`useExpenses` 在 `selection` 為空字串時回傳空陣列。
- 「全部」模式按 + 時先帶第一隻寵物,`RecordSheet` 在多寵物時本來就會顯示寵物選擇。
- 切到年檢視時 `rows` 會短暫是上一個查詢的結果或 `undefined`;`yearSummary` 會略過不在該年的列,月檢視則由查詢範圍保證,畫面不會出現錯的合計。

- [ ] **Step 6: 跑 e2e 確認通過**

Run: `npx playwright test tests/e2e/expense.spec.ts`
Expected: 5 個測試 PASS。如果「全部」模式那個測試在列的名稱比對失敗,用 Playwright 的錯誤輸出看按鈕實際的可及名稱(日期、品項、分類、寵物名、金額的順序),調整正規表示式的順序,不要改元件去遷就。

- [ ] **Step 7: 跑全部檢查**

Run: `npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e`
Expected: 全過。

- [ ] **Step 8: Commit**

```bash
git add src/hooks/useExpenses.ts src/components/expense src/pages/ExpensePage.tsx tests/e2e/expense.spec.ts
git commit -m "feat(expense): expense tab with month and year views"
```

---

### Task 9: 文件同步與收尾

**Files:**
- Modify: `docs/specs/狗狗健康記錄App-規劃文件-v3.md`(§6.3 表格、§6.4 規則、§9 M4)
- Modify: `CLAUDE.md`(規則加一行、兩處小修)
- Modify: `docs/superpowers/plans/2026-10-02-m4a-record-types-expense.md`(檔尾加「執行紀錄」)

**Interfaces:**
- Consumes: 前八個任務的成果。
- Produces: 無程式介面。

- [ ] **Step 1: 改規劃文件 §6.3**

`docs/specs/狗狗健康記錄App-規劃文件-v3.md` 的型別表:

把這兩列

```
| 清潔美容 | bath | shampoo(string)? ← v2 待辦事項 |
| | nail_trim / ear_clean / brushing / bedding_wash | (無額外欄位) |
```

換成

```
| 清潔美容 | grooming | items(string[]:bath / haircut / nails / ears / brush / teeth / anal_glands / other), shop(string)?, shampoo(string)?(勾洗澡時才有) |
| | bedding_wash | (無額外欄位) |
```

把

```
| | heartworm / rabies_vaccine / combo_vaccine | product(string)?, nextDueDate(date)? |
| | vet_visit | clinic, reason, diagnosis?, cost(number)? → 儲存時同步建一筆 expense |
```

換成

```
| | deworming / rabies_vaccine / combo_vaccine | product(string)?;下次提醒交給排程,存檔後提示建立 |
| | vet_visit | clinic, reason, diagnosis?, cost(number)? → 記帳頁讀取時推導成醫療支出,不另建紀錄 |
```

把

```
| | condition | appetite(1–3), energy(1–3), vomiting(boolean), other(string)? |
```

換成

```
| | condition | appetite(1–3), energy(1–3), vomitCount(0–20), other(string)? |
```

把

```
| | expense | amount, category('food' / 'medical' / 'grooming' / 'supplies' / 'other') |
```

換成

```
| | expense | amount, category('food' / 'medical' / 'grooming' / 'supplies' / 'other'), item(string)? |
```

- [ ] **Step 2: 改規劃文件 §6.4 與 §9**

§6.4 的規則範例,把

```
{ kind: 'monthly',  dayOfMonth: 15, time: '09:00' }      // 當月無此日則順延月底
```

換成

```
{ kind: 'monthly',  dayOfMonth: 15, time: '09:00', everyMonths: 3 }  // 當月無此日則順延月底;everyMonths 選填(2–24,省略 = 每月),從起始日之後第一次提醒的月份起算;表單的「每年」存成 12
```

§9「M4 報告與記帳」那段的範圍句子,把結尾的

```
補齊其餘型別:bath(含洗劑)、nail_trim、ear_clean、brushing、bedding_wash、heartworm、rabies_vaccine、combo_vaccine、joint、condition、friend、expense。
```

換成

```
補齊其餘型別(M4-A,`docs/superpowers/specs/2026-10-02-m4a-record-types-expense-design.md`):bedding_wash、deworming、rabies_vaccine、combo_vaccine、joint、condition、friend、expense;洗澡、剪指甲、清耳朵、刷毛沿用多選的 grooming(加洗劑欄位);排程加每 N 週、每 N 月、每年。
```

- [ ] **Step 3: 改 `CLAUDE.md`**

在「規則」清單裡「待辦不落地:…」那一行之後加一行:

```
- 支出不另開資料表:`src/domain/expense/` 的 `toExpenseRows` 把 `expense` 紀錄與有費用的 `vet_visit` 轉成支出列(看診費用不另建紀錄),UI 一律經 `src/hooks/useExpenses`;分類代碼在 `src/domain/expense/categories.ts`。
```

在「紀錄型別是註冊表…」那一行的句尾加上:

```
型別的 `suggestSchedule` 會讓 `RecordSheet` 在手動存檔後提示建立提醒。排程沒有「每年」規則種類:每 N 月與每年都是 `monthly` 加 `everyMonths`。
```

- [ ] **Step 4: 跑全部檢查並貼輸出**

Run: `npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e`
Expected: 全過。把四個指令的結尾輸出(測試數、通過數)記下來,下一步要寫進執行紀錄。

- [ ] **Step 5: 在計畫檔尾加「執行紀錄」**

在本檔最後加一節 `## 執行紀錄`,內容:各任務的 commit 雜湊、四個檢查的結果數字、實作時與計畫不同的地方(每項一行,說明原因)、沒做或延後的項目。

- [ ] **Step 6: Commit**

```bash
git add docs/specs CLAUDE.md docs/superpowers/plans/2026-10-02-m4a-record-types-expense.md
git commit -m "docs: M4-A planning doc, project rules and execution log"
```

- [ ] **Step 7: 交給使用者的事項(不要自己做)**

回報時列出:

1. 部署仍未做。M4-0 的部署原本就擱置中(回滾目標 `65fc3f38`),M4-A 會跟它一起上線;何時部署由使用者決定。
2. 部署後請家裡每台裝置都更新 App,再建立每 N 月或每年的排程(舊版會把它當成每月)。
3. 手機驗收(spec §1.3 第 2–8 項):新型別新增/編輯/刪除、記帳月與年檢視、驅蟲存檔後的提示、每 3 個月與每年的排程出現在行事曆訂閱、375px 無水平捲動、備份匯出再還原。

## Self-Review 結果(寫計畫時)

- Spec 涵蓋:§3 型別 → Task 3–6;§4 提示 → Task 7;§5 排程 → Task 1–2;§6 記帳 → Task 6、8;§7 測試 → 各任務;§8 文件 → Task 9。
- Spec §1.3 第 7 項(備份來回):還原時依 `payloadSchemasByCode()` 驗 payload,新型別註冊後自動納入,由 `index.test.ts` 的「every type has a valid defaultPayload」與 Task 1 的 `scheduleRuleSchema` 測試覆蓋;沒有另寫備份 e2e。
- 與 spec 的一處差異:`suggestSchedule` 的觸發條件沒有另外檢查 `occurrenceKey`,因為待辦打勾不經過 `RecordSheet`(由 `todoRepo` 直接建紀錄),效果相同。

## 執行紀錄

執行方式:Native(executing-plans),直接做在 `main`,2026-10-02。

### Commit

| 任務 | Commit | 說明 |
|---|---|---|
| 1 | `e0def38` | `monthly` 規則加 `everyMonths`(展開、文字、ICS、備份) |
| 2 | `1079385` | 排程表單:每 N〔天/週/月〕與每年 |
| 3 | `9d0ca64` | 洗寢具、驅蟲、兩種疫苗;美容加洗劑 |
| 4 | `bf011b8` | 關節、精神食慾 |
| 5 | `2941d40` | 朋友型別與名字建議 |
| 6 | `e0742b3` | 支出型別與 `src/domain/expense/` |
| 7 | `edeb56f` | 存檔後提示建立提醒 |
| 8 | `7ff1209` | 記帳頁(月檢視、年檢視) |
| 9 | `94a129e` | 規劃文件與 `CLAUDE.md` |
| 審查修正 | `fa1d5e7` | 預填提醒改週期時重算起始日 |

### 檢查結果(審查修正後)

- `npm run typecheck`:兩個 tsc 專案無錯。
- `npm run test`:86 個檔案、486 個測試全過。
- `npm run build`:成功。
- `npm run test:e2e`:65 個測試全過。

### 與計畫不同的地方

- Task 1:計畫的 ICS 測試預期 79 字元的 `RRULE` 在同一行,但 `buildIcs` 依 RFC 5545 在 75 octets 折行。測試改成先還原折行再比對;程式沒動。
- Task 3:專案的中文標籤用的是半形括號,計畫的 e2e 正規表示式沒有跳脫。改成不含括號的寫法;之後幾個任務的 `getByLabel` 也改用不含括號的部分文字。
- Task 9:執行紀錄延到整體審查之後才寫,文件分成兩個 commit。
- e2e 都是跟實作一起寫、寫完才第一次跑(Task 8 的記帳頁除外,它先看過 5 個測試失敗);單元測試每個任務都先看過失敗。

### 整體審查(全新審查者,範圍 `43ce788..94a129e`)

沒有 Critical。Important 1 項,已修:

- **預填的驅蟲提醒改成每 3 個月時,第一次提醒落在紀錄隔天、日期也偏一天。** spec §4(起始日為隔天)與 §5(每 N 月跟著起始日)相撞。修法:新增 `suggestedStartDate`,由提示進入表單後,只要使用者沒自己改過起始日,起始日會隨週期重算成「紀錄日加一個週期」。測試:`scheduleForm.test.ts` 的 `suggestedStartDate` 兩個案例先失敗後通過,另加一個 e2e。spec §4 已補上這條規則。

Minor(審查當下未修;使用者要求全修,已於 2026-10-02 修完,見本節最後的「Minor 修正」):

1. 記帳頁切換月份或檢視時,新查詢回來前會閃一下上一個期間的數字(`useLiveQuery` 保留舊結果)。
2. 朋友名字已滿 10 個或重複時,失焦會靜默丟掉草稿,沒有訊息。
3. 朋友名字打了部分文字再點建議名字,會把那段文字也加進去。
4. `friend.tsx` 的 `commitDraft` 讀 closure 裡的草稿,依賴 React 的重繪時序。
5. 年檢視裡金額相對很小的月份,長條高度會四捨五入成 0。
6. `joint.tsx` 的 `LIMP_LABELS`、`LIMBS` 不需要 export。
7. 提示是否出現只看「啟用中的同型別排程」,已過結束日的排程也會讓提示不出現。
8. 人已經在新增提醒頁時點 toast,不會套用預填。

審查者無法判斷、需要實機確認的項目:

- iPhone 上點「儲存」是否會先讓朋友名字輸入框失焦(e2e 是桌面 Chromium)。
- 注音輸入法組字中直接點儲存會存進什麼。
- 桌面 Safari 用 Enter 確認組字時會不會被當成「加入」。

### 尚未做

- 部署(連同 M4-0;回滾目標 `65fc3f38`)。部署前跑一次 `npx wrangler deploy --dry-run`:`buildIcs.ts` 現在引用 `src/domain/schedule/occurrences.ts`,Worker 會多打包 `date-fns`,`npm run build` 不含 Worker 打包,這點沒有驗證過。
- 手機驗收(spec §1.3 第 2–8 項)。

### Minor 修正(2026-10-02,使用者要求八項全修)

| # | 修法 | 測試 |
|---|---|---|
| 1 | `useExpenses` 的查詢結果帶查詢鍵,對不上目前期間就回 `undefined`;總額在載入中顯示「…」 | `useExpenses.test.tsx`(先失敗後通過) |
| 2 | 朋友名字滿 10 個時輸入框與「加入」鈕停用,提示「最多 10 個」 | e2e |
| 3 | 點建議名字不讓輸入框失焦,並清掉打到一半的字 | e2e |
| 4 | 失焦與 Enter 直接讀輸入框的值,不依賴重繪 | 既有 e2e |
| 5 | `barPercent`:有支出的月份長條至少 4% | `expense.test.ts`(先失敗後通過) |
| 6 | `joint.tsx` 的 `LIMP_LABELS`、`LIMBS` 取消 export | typecheck |
| 7 | `scheduleEnded`:已過結束日或已過期的單次排程不再擋提示 | `occurrences.test.ts`(先失敗後通過)、e2e |
| 8 | 新增提醒頁以查詢字串當 key,已在該頁時點提示也會套用預填 | e2e(拿掉修正後確認會失敗) |

三個新的 e2e 在 UI 修正前都先看過失敗。檢查結果:typecheck 無錯、單元 489、build 成功、e2e 68。

第 8 項的 e2e 用 `history.pushState` 加 `popstate` 切到新增提醒頁:從「更多」一路點連結過去時 toast 已不在畫面上(原因沒有查),所以實際上使用者很難遇到這個情境。
