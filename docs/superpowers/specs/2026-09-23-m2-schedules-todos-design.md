# M2 排程與待辦 設計文件

日期:2026-09-23
規劃文件依據:`docs/specs/狗狗健康記錄App-規劃文件-v3.md` 第 6.4、7.1、7.2、8.3、9(M2)、13 章。
前置狀態:M0、M1、M1 polish 已完成並部署(main 分支 HEAD `6fde65e`)。

## 1. 目標與範圍

讓使用者為每隻寵物設定重複提醒(餵藥、心絲蟲、剪指甲…),每天打開 App 就看到今日待辦與逾期項目,打勾即建立紀錄;並把所有排程匯出成 `.ics` 交給 iOS 行事曆或 Google 日曆,由行事曆負責準時通知。

### 1.1 做

- `schedules` 表與 CRUD 頁面,五種規則:daily(多時段)、weekly、monthly、interval、once。
- `occurrencesOn(schedule, dayKey)` 純函式與完整單元測試。
- 待辦清單元件 `TodoList`,首頁(今天 + 逾期)與日曆頁(選取日)共用;打勾建紀錄、取消打勾刪紀錄。
- 生日、到家日、自訂紀念日以資訊列出現在當天待辦。
- 備份提醒以「去備份」列出現在待辦(30 天沒備份時)。
- App icon 角標顯示時間已到且未完成數(含逾期)。
- ICS 匯出(目前寵物或全部),經 Web Share。
- 備份格式加入 schedules,舊版備份仍可還原。
- M1 延後的 prep 項目(第 9 節)作為計畫的第一批任務。

### 1.2 不做

- 跳過單次、延後單次、負責人指派、推播(M6)、批次編輯排程。
- 生日與到家日的提醒開關:有設日期就提醒。
- 待辦落地成表:待辦一律即時計算。

### 1.3 驗收(規劃文件 S3)

設定「每日 08:00 與 18:00 餵藥」與「每 30 天心絲蟲」,匯出 `.ics` 匯入 iOS 行事曆與 Google 日曆後,手機在正確時間跳通知;App 內打勾後時間軸出現紀錄,取消打勾後紀錄消失。

## 2. 已確認的決定

| 決定 | 內容 |
|---|---|
| 待辦計算 | 即時計算,不落地成表。每次由「active 排程 × 日期窗」展開,以 `occurrenceKey` 查 records 決定打勾狀態。 |
| 逾期 | 首頁待辦 = 今天 + 前 7 天未完成的項目;逾期項目另成「逾期」群組並標日期。日曆頁顯示選取日的待辦,可補勾過去任何一天;未來日期只預覽,不可勾。 |
| 打勾 | 即刻建紀錄,不開表單。payload = 型別 `defaultPayload` 疊上排程 `payloadTemplate`;`occurredAt` = 該次排程時間(該日 + `HH:mm`,本地時區);`source: 'todo'`。 |
| 取消打勾 | 軟刪除該紀錄。若紀錄已有照片或備註,先跳 ConfirmDialog。 |
| 紀念日與備份 | 虛擬項目,由 pet 欄位與 `settings.lastBackupAt` 推導,不寫 schedules 表。 |
| ICS | 自己寫產生器(`src/domain/ics/`),不加相依。時間用浮動本地時間(不帶 TZID)。 |
| M2-prep | 併入 M2 實作計畫的第一批任務。 |

## 3. 資料模型

### 3.1 schedules(新表)

```ts
type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = 日 … 6 = 六(JS 慣例)
type TimeOfDay = string; // "HH:mm",24 小時制,零填充

type ScheduleRule =
  | { kind: "daily"; times: TimeOfDay[] }                 // 1..6 個,去重排序
  | { kind: "weekly"; weekdays: Weekday[]; time: TimeOfDay } // 1..7 個
  | { kind: "monthly"; dayOfMonth: number; time: TimeOfDay } // 1..31;當月無此日則取月底
  | { kind: "interval"; everyDays: number; time: TimeOfDay } // 1..365;從 startDate 起算
  | { kind: "once"; date: string; time: TimeOfDay };        // YYYY-MM-DD

interface Schedule {
  id: string;
  petId: string;
  recordType: string;              // 註冊表代碼
  title: string;                   // 1..40 字,預設為型別名稱
  rule: ScheduleRule;
  alertMinutesBefore: number;      // 0 | 10 | 30 | 60;0 = 不提前
  payloadTemplate?: Record<string, unknown>; // 打勾時疊在 defaultPayload 上
  active: boolean;
  startDate: string;               // YYYY-MM-DD
  endDate?: string;                // YYYY-MM-DD,含當日
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}
```

Dexie `version(4).stores({ ..., schedules: "id, petId, active, updatedAt" })`,其他表不變;`SCHEMA_VERSION = 4`。
可選欄位沒有值時省略屬性,不存 `null`。

### 3.2 records(既有欄位的使用)

- `scheduleId`:打勾建立的紀錄填入。
- `occurrenceKey`:`${scheduleId}:${dayKey}:${HH:mm}`,唯一索引已存在(v2)。軟刪除時清掉(既有行為)。
- `source: 'todo'`。

### 3.3 備份格式

- `schema.ts` 新增 `scheduleSchema`(rule 用 discriminatedUnion 驗證,時間與日期用 regex)。
- `backupDataSchema.schedules = z.array(scheduleSchema).default([])`:v3 備份沒有這個欄位仍可還原。
- `manifestSchema.counts.schedules` 為可選整數(v3 manifest 沒有)。
- `pack.ts` 匯出 schedules;`unpack.ts` 還原 schedules(同一筆交易)。

## 4. 純函式層 `src/domain/`

### 4.1 `schedule/occurrences.ts`

```ts
occurrencesOn(schedule: Schedule, dayKey: string): TimeOfDay[]
occurrenceKey(scheduleId: string, dayKey: string, time: TimeOfDay): string
occurrenceIso(dayKey: string, time: TimeOfDay): string // 本地時間 → ISO
```

規則:

- 非 `active`、`dayKey < startDate`、`dayKey > endDate` → `[]`。
- daily:回傳 `times`(排序後)。
- weekly:該日星期在 `weekdays` 內 → `[time]`。
- monthly:該日 = `min(dayOfMonth, 該月天數)` → `[time]`。
- interval:`differenceInCalendarDays(dayKey, startDate) % everyDays === 0` → `[time]`。
- once:`dayKey === date` → `[time]`。

測試矩陣:每種規則各正反例;monthly 31 日在 30 天月與 2 月(平年、閏年);interval 起算日當天、第 N 天、第 N+1 天;`endDate` 當日與隔日;`startDate` 前一日;非 active。

### 4.2 `todo/buildTodos.ts`

```ts
interface TodoItem {
  key: string;             // schedule: occurrenceKey;anniversary: `anniv:${petId}:${id}:${dayKey}`;backup: `backup:${dayKey}`
  kind: "schedule" | "anniversary" | "backup";
  petId: string | null;    // backup 為 null
  dayKey: string;
  time?: TimeOfDay;        // schedule 才有
  title: string;           // schedule.title;紀念日:「小白 3 歲生日」「到家 2 週年」「結紮日」
  recordType?: string;
  scheduleId?: string;
  done: boolean;
  recordId?: string;       // done 時的紀錄 id
  overdue: boolean;        // dayKey < today 且未完成
  editable: boolean;       // schedule 且 dayKey <= today
}

buildTodos(input: {
  schedules: Schedule[];       // 已過濾 active 與 deletedAt
  pets: Pet[];                 // 未封存
  records: PetRecord[];        // listByOccurrenceKeys 的結果
  days: string[];              // 要展開的 dayKey,遞增
  today: string;
  lastBackupAt: string | null;
}): TodoItem[]
```

- 排序:dayKey 遞增 → time 遞增 → 寵物在 `pets` 的順序 → title。
- 紀念日只在當天出現,`done` 永遠 false、`editable` false。生日的 `title` 帶歲數(用 `ageText` 的年數);到家日帶「N 週年」;自訂紀念日用名稱。
- backup 項目只在 `days` 含 `today` 且 `backupStatus(lastBackupAt, true, today).level !== 'ok'` 時出現一筆,`dayKey = today`。
- 需要查的 occurrenceKey 集合由 `expectedKeys(schedules, days)` 產生,UI 先呼叫它再查 records。

### 4.3 `ics/buildIcs.ts`

```ts
buildIcs(input: { schedules: Schedule[]; pets: Pet[]; now: Date }): string
```

- 檔頭:`BEGIN:VCALENDAR`、`VERSION:2.0`、`PRODID:-//pet-health//zh-TW`、`CALSCALE:GREGORIAN`。
- 每個 VEVENT:`UID`、`DTSTAMP`(now,UTC)、`DTSTART`(浮動本地時間 `YYYYMMDDTHHmmss`)、`DURATION:PT15M`、`SUMMARY`(「寵物名:標題」)、`DESCRIPTION`(「打開寵物健康記錄打勾完成」)、`VALARM`(`TRIGGER:-PT{n}M`;`alertMinutesBefore` 為 0 時也加,`-PT0M` 表示準時提醒。2026-09-24 手機實測後改:原本 0 不加 VALARM,iOS 就完全不通知)。
- 規則對應:
  - daily:每個時段一個 VEVENT,`UID = ${scheduleId}-${i}@pet-health`,`RRULE:FREQ=DAILY`。
  - weekly:`UID = ${scheduleId}@pet-health`,`RRULE:FREQ=WEEKLY;BYDAY=MO,TH`(0..6 → SU..SA)。DTSTART 取 startDate 起第一個符合的星期。
  - monthly:`dayOfMonth ≤ 28` → `BYMONTHDAY=n`;`29..31` → `BYMONTHDAY=n,-1;BYSETPOS=1`(列入 iPhone 實測;若 iOS 不接受,退回單一 VEVENT 加 `RDATE` 列出未來 24 個月的日期)。DTSTART 取 startDate 起第一次發生日。
  - interval:`RRULE:FREQ=DAILY;INTERVAL=N`,DTSTART = startDate。
  - once:單一 VEVENT,無 RRULE。
  - `endDate` → `UNTIL=YYYYMMDDT235959`(浮動)。
- 紀念日:全日事件(`DTSTART;VALUE=DATE`),`RRULE:FREQ=YEARLY`,UID 為 `${petId}-birthday@pet-health`、`${petId}-homecoming@pet-health`、`${petId}-anniv-${id}@pet-health`;只輸出 `remind` 為 true 的自訂紀念日。VALARM 用 `TRIGGER:PT9H`(全日事件從午夜起算,即當天 09:00)。
- 文字跳脫(`\`、`;`、`,`、換行)與 75 字元行折疊依 RFC 5545;行尾 `\r\n`。
- 非 active 的排程不輸出。

## 5. 資料層 `src/data/repos/`

### 5.1 `scheduleRepo`

`add(input: NewSchedule)`、`update(id, patch)`、`softDelete(id)`、`get(id)`、`listActive(petId: string | null)`(過濾 `active && !deletedAt`,依 `updatedAt` 反序)、`listAll(petId | null)`(含停用,不含刪除)、`listAllRaw()`(備份用)。

### 5.2 `recordRepo` 新增

`listByOccurrenceKeys(keys: string[]): Promise<PetRecord[]>`:`db.records.where("occurrenceKey").anyOf(keys)`,過濾 `deletedAt`。空陣列直接回 `[]`。

### 5.3 `todoRepo`

```ts
complete(item: TodoItem, schedule: Schedule): Promise<"created" | "exists" | "invalid-template">
uncomplete(item: TodoItem): Promise<void>
```

- `complete`:`def = getRecordType(schedule.recordType)`;`payload = def.payloadSchema.safeParse({ ...def.defaultPayload, ...schedule.payloadTemplate })`;失敗回 `"invalid-template"`(UI toast「範本已失效,請編輯排程」)。成功則 `recordRepo.add({ petId, type, occurredAt: occurrenceIso(dayKey, time), photoIds: [], payload, source: "todo", scheduleId, occurrenceKey: item.key })`。捕捉 Dexie `ConstraintError`(雙擊)回 `"exists"`。
- `uncomplete`:`recordRepo.softDelete(item.recordId)`。是否需要確認由 UI 決定(有 `photoIds.length > 0` 或 `note` 時確認)。

## 6. UI

### 6.1 `TodoList`(`src/components/todo/TodoList.tsx`)

Props:`days: string[]`、`selection: string`(pet id 或 `ALL_PETS`)、`showOverdueGroup: boolean`。

- 資料:`scheduleRepo.listActive(petQuery)`、`usePets`、`expectedKeys` → `recordRepo.listByOccurrenceKeys`、`settings.lastBackupAt`,全部 `useLiveQuery`;組成 `buildTodos` 輸入。
- 呈現:
  - `showOverdueGroup` 時分「逾期」「今天」兩組;逾期列顯示日期(「9/20」)。
  - 全部寵物模式下每組再依寵物分小標。
  - 一列 = 44px 以上:Checkbox(觸控區 44px)、標題、時間、型別類別色點;done 時標題劃線並淡化,點標題開該紀錄編輯(`sheet.openEdit`)。
  - 紀念日列:Cake 圖示 + 標題,無 checkbox。
  - 備份列:TriangleAlert + 「已 N 天沒有備份」+ 「去備份」按鈕(導向 `/more/backup`)。
  - 沒有任何項目:首頁顯示「今天沒有待辦」;日曆頁不渲染區塊。
  - 排程為 0 且無其他項目時,首頁顯示一行連結「設定提醒」到 `/more/schedules`。
- 行為:勾選 → `todoRepo.complete`;`"exists"` 靜默、`"invalid-template"` toast。取消 → 需要時 ConfirmDialog → `todoRepo.uncomplete`。`editable` 為 false 的列 checkbox `disabled`。

首頁:`days` = 今天往前 7 天到今天(共 8 個 dayKey)、`showOverdueGroup = true`,放在寵物摘要卡與統計列之間。
日曆頁:月曆模式下 `days = [selectedDay]`、`showOverdueGroup = false`,放在當日紀錄清單上方;時間軸模式不顯示。

### 6.2 角標

- `src/platform/badge.ts`:`setAppBadge(count)`、`clearAppBadge()`,`navigator.setAppBadge` 不存在或拋錯時靜默。
- iOS 只在 Web App 取得通知權限後才畫角標(WebKit「Badging for Home Screen Web Apps」),所以提醒設定頁有「App 圖示角標」區塊:`BadgePermission` 元件依 `getBadgePermission()`(unsupported / default / granted / denied)顯示說明或「允許顯示角標」按鈕,按下呼叫 `requestBadgePermission()`;`TodoBadge` 以 `useSyncExternalStore` 監聽權限變化後重設數字。App 不發推播。(2026-09-24 手機實測後補)
- `TodoBadge`(掛在 `AppShell`):計算全部寵物在同一個 8 天窗內、時間已到且未打勾的 schedule 項目數(逾期日全部,今天只算時間 ≤ 現在的;`dueScheduleCount`,不含紀念日與備份),變動時更新角標;0 時清除。今天下一個未打勾的時間點(`nextDueAt`)到時以計時器重算,App 回到前景也重算;App 關閉時不會更新,沒有推播。(2026-09-24 手機實測後改:原本整天未完成數一早就出現)

### 6.3 提醒設定頁

路由(全部 lazy):`/more/schedules`、`/more/schedules/new`、`/more/schedules/:id`。「更多」頁加一列「提醒設定」(圖示 `BellRing`,提示「排程、待辦、匯出行事曆」)。

**列表頁**:

- 頂部卡片「加入行事曆(訂閱)」:ChoiceChips 選「目前寵物 / 全部寵物」(只有一隻時不顯示 chips),按鈕呼叫 `buildIcs`(帶 `calendarName`)→ `subscriptionUrls(ics, host)` → `openWebcal(webcal://host/ics?d=<base64url>)`;Worker 的 `/ics` 路由回傳 `text/calendar`。可收合區塊「Google 日曆或電腦上使用」放 https 訂閱網址(唯讀輸入框 `aria-label="訂閱網址"`)與「複製訂閱網址」。固定文案:「修改排程後要重新加入:先在行事曆 App 取消訂閱舊的,再按一次「加入行事曆」。」網址超過 14,000 字元時顯示警告並停用按鈕;沒有 active 排程時按鈕停用。另有文案「訂閱畫面請把「移除提示」關掉,否則行事曆不會通知」:iOS 訂閱流程預設移除訂閱內的提醒(2026-09-24 實測無通知的原因)。(2026-09-24 改版:iOS 分享面板沒有行事曆目標,Web Share 方案作廢;實測 webcal 在 Safari 與主畫面模式皆可。)
- 排程列表依寵物分組,每列:標題、規則摘要(「每天 08:00、18:00」「每週一、四 20:00」「每月 15 日 09:00」「每 30 天 09:00」「2026-10-03 10:30」)、型別類別色點;停用的列淡化並標「已停用」。點列進編輯。
- 空狀態:EmptyState「還沒有提醒」+「新增提醒」。
- FAB 或頂部按鈕「新增」。

**表單頁**(`ScheduleFormPage`,值定義與轉換在 `pages/more/scheduleForm.ts`,有單元測試):

- 欄位:寵物(多於一隻時 ChoiceChips;新增時預設目前寵物)、型別(RecordTypePicker 樣式的 chips,預設列出該物種的型別,可展開全部)、標題(預設帶型別名稱)、規則種類 chips(每天 / 每週 / 每月 / 每 N 天 / 單次)與各自欄位、起始日(預設今天)、結束日(可空)、提前提醒 chips(不提前 / 10 分 / 30 分 / 1 小時)、啟用 Switch(編輯時才顯示)、範本區塊(可收合,渲染 `def.Form`,用獨立的 `RecordFormValues` 形狀 form 實例;`def.Form` 為 null 的型別不顯示)。
- zod:`title 1..40`、daily times 1..6 且格式 `HH:mm`、weekly weekdays 至少 1、monthly 1..31、interval 1..365、once date 必填、`endDate >= startDate`;範本以 `def.payloadSchema` 驗證,失敗顯示在區塊上。
- 存檔:`toNewSchedule(values)` / `toSchedulePatch(values)`;範本區塊沒有改動時省略 `payloadTemplate`。
- 刪除:編輯頁底部「刪除提醒」→ ConfirmDialog → `softDelete`;已產生的紀錄保留。

### 6.4 其他

- 首頁移除 `BackupStatusCard`(只有首頁使用,元件一併刪除);備份提示改由 `TodoList` 的備份列承擔,列的色調沿用 `backupStatus` 的 warn / danger。
- 「更多」頁列表順序:寵物、提醒設定、快速記錄設定、備份與還原。

## 7. 錯誤處理

- 打勾建紀錄失敗(非 ConstraintError):toast「無法建立紀錄」,checkbox 回復未勾。
- ICS 分享被取消:不提示;分享失敗:toast「匯出失敗」。
- `getRecordType` 找不到型別的排程:列表顯示「未知型別」,待辦列可見但 checkbox 停用。
- 備份還原含 schedules 時走同一交易;任一筆不合法整批回滾(既有規則)。

## 8. 測試

單元(vitest):
- `occurrences.test.ts`:第 4.1 節矩陣。
- `buildTodos.test.ts`:排序、逾期判定、紀念日只在當天、備份列出現條件、全部寵物排除封存寵物、done 對應 recordId、未來日不可編輯。
- `buildIcs.test.ts`:五種規則的 RRULE 字串、UID、VALARM、UNTIL、紀念日全日事件、跳脫與折疊、非 active 不輸出。
- `scheduleForm.test.ts`:各規則的驗證邊界、`toNewSchedule` 省略空欄位、範本未改動不存。
- `scheduleRepo.test.ts`、`todoRepo.test.ts`(含 ConstraintError 路徑、範本失效路徑)、`recordRepo.listByOccurrenceKeys`。
- `backup.test.ts`:v3 備份(無 schedules)還原成功;v4 含 schedules 往返一致。

e2e(Playwright):
- `schedule.spec.ts`:新增 daily 兩時段排程 → 首頁出現兩列 → 打勾 → 日曆時間軸出現 `source: todo` 紀錄 → 取消 → 紀錄消失。
- 逾期:用 fake 時間或建立 startDate 為 3 天前的 daily 排程 → 首頁「逾期」群組有項目 → 日曆點前天可補勾。
- ICS:桌面走 download 分支,攔截下載並檢查包含 `RRULE:FREQ=DAILY` 與 UID。

## 9. M2-prep(第一批任務)

來自 M1 最終審查延後清單,全部併入本計畫:

1. `photoRepo.sweepOrphans()`:刪除沒有任何 alive record 或 pet 引用的照片;App 啟動時背景執行一次。
2. `/more/*` 子頁與 `BackupPage` 改 `React.lazy` + Suspense(降低主 chunk)。
3. `recordRepo.listRecent(petId | null, limit, petIds?)`:全部寵物模式下傳入未封存 petIds 過濾,首頁不再多抓 30 筆。
4. 匯出前以 `backupDataSchema` 自檢一次,失敗不產生檔案並提示。
5. 備份 schema 的日期欄位改用 `day` regex(`birthday`、`homecomingDate`、`chip.registeredAt`、`chipHistory.date`、`anniversaries.date`)。
6. 還原前置檢查:records 的 `photoIds` 必須存在於 photos;各表 id 不重複。
7. Switch / Checkbox 觸控區補到 44px(用 `after:` 偽元素或外層 label)。
8. `RecordCard` 摘要包 error boundary,壞掉的 payload 顯示「無法顯示摘要」。

## 10. iPhone 實測(使用者執行)

1. **第一步**:匯出一次 `.ics` 匯入 iOS 行事曆,改排程標題再匯出匯入一次,觀察同 UID 是否覆蓋或重複。結果決定列表頁文案是否改成「重匯前先刪掉專用行事曆」。
2. monthly 31 日的 `BYSETPOS` 規則在 iOS 行事曆是否正確顯示 2 月 28 日;若否,改用 RDATE 方案。
3. S3 驗收:daily 08:00/18:00 與 interval 30 天各一,iOS 與 Google 日曆都收到通知;打勾與取消行為正確。
4. 角標:主畫面 icon 是否顯示數字(iOS 16.4+)。
