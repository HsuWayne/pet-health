# M4-A 補齊紀錄型別與記帳 設計文件

日期:2026-10-02
依據:`docs/specs/狗狗健康記錄App-規劃文件-v3.md` §6.3、§9 M4;M4 三段拆分(M4-0 補強 → M4-A 型別與記帳 → M4-B 報告)。
前置狀態:M4-0 已合併到 main(`8221757`),尚未部署(線上仍是 M3-C `65fc3f38`)。

## 1. 目標與範圍

讓「該記的都記得到」,並讓記帳 Tab 可用。**不動資料表、不加 Dexie 版本、不動同步協定、不加相依。** Worker 端沒有程式要改;它的行事曆路由引用 `src/domain/ics/`,會跟著拿到新的週期。

### 1.1 做

| # | 項目 |
|---|---|
| 1 | 新增 8 個紀錄型別:`bedding_wash`、`deworming`、`rabies_vaccine`、`combo_vaccine`、`joint`、`condition`、`friend`、`expense` |
| 2 | `grooming` 加選填 `shampoo` 欄位(勾選洗澡時才顯示) |
| 3 | 排程週期加「每 N 週」「每 N 月」「每年」 |
| 4 | 驅蟲與兩種疫苗存檔後,若該寵物沒有同型別的啟用中排程,提示一鍵建立提醒 |
| 5 | 記帳頁:月檢視(總額、五分類小計、明細)與年檢視(12 個月長條、全年分類合計) |
| 6 | 規劃文件 v3 §6.3、§9 M4 改成與本文件一致 |

### 1.2 不做

- 報告頁、趨勢圖、長圖(M4-B)。
- `heartworm` 型別(實務上用每月或每季的驅蟲藥,由 `deworming` 涵蓋)。
- 獨立的 bath / nail_trim / ear_clean / brushing 型別;不遷移既有 `grooming` 紀錄。
- 紀錄上的 `nextDueDate` 欄位;待辦與 ICS 仍只有排程一個來源。
- 存看診時另建 expense 紀錄;多寵物分攤支出;`grooming` 的費用欄位;預算、匯出、幣別設定。
- 圖表套件(M4-B 做趨勢圖時再決定)。

### 1.3 驗收

1. `npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e` 全過。
2. 8 個新型別都能從型別選擇器新增、編輯、刪除,首頁與行事曆的摘要文字正確。
3. 新增一筆支出後,記帳頁當月總額與分類小計立即變動;有費用的看診紀錄出現在「醫療」。
4. 年檢視 12 個月的合計等於各月檢視的總額;點某月長條會切到該月。
5. 存一筆驅蟲紀錄(該寵物沒有驅蟲排程)出現建立提醒的提示,點了之後排程表單已預填。
6. 375px 寬記帳頁沒有水平捲動,內容不被 Tab 列遮住。
7. 含新型別紀錄與每 3 個月排程的備份可以匯出再還原。
8. 建一個每 3 個月的排程與一個每年的排程:到期日出現在待辦與行事曆頁,中間的月份不出現;訂閱的行事曆(iOS 或 Google)也是同樣的日期。

## 2. 已確認的決定(2026-10-02)

- 保留多選的 `grooming`(bath/haircut/nails/ears/brush/teeth/anal_glands/other + shop),只加 `shampoo`;該群只新增 `bedding_wash`。
- 看診費用**讀取時推導**:記帳頁把 `expense` 紀錄與 `cost > 0` 的 `vet_visit` 一起列出,看診歸「醫療」。不另建紀錄,所以改或刪看診紀錄,記帳自動跟著變,同步不會出現對不上的兩筆。
- 記帳頁做月檢視加年檢視。
- 不做 `heartworm`,改做通用的 `deworming`(驅蟲);驅蟲不再記在用藥裡。
- 驅蟲與疫苗紀錄不存到期日;存檔後提示建立排程。
- 排程週期加「每 N 週」「每 N 月」;「每年」存成每 12 個月,不另做 yearly 規則。
- joint / condition / friend 照規劃文件,小幅補強:嘔吐改記次數、朋友名字帶出以前記過的。

## 3. 紀錄型別

每個型別一個檔案放 `src/record-types/`,在 `index.ts` 註冊,各有 schema 與 summary 的單元測試。可選欄位沒有值時省略屬性。

| code | 標籤 | 分類 | payload | 預設物種 | summary 範例(卡片上接在標籤後面) |
|---|---|---|---|---|---|
| `bedding_wash` | 洗寢具 | grooming | 無(`Form: null`) | dog, cat | 「已清洗」 |
| `deworming` | 驅蟲 | medical | `product?`(≤ 40 字) | dog, cat | 「一錠除」;沒填產品時「已完成」 |
| `rabies_vaccine` | 狂犬病疫苗 | medical | `product?` | dog, cat | 「已完成」 |
| `combo_vaccine` | 多合一疫苗 | medical | `product?` | dog, cat | 「八合一」 |
| `joint` | 關節 | health | `limpScore` 0–3、`affectedLimbs: string[]` | dog | 「跛行 輕微 · 左後、右後」;0 分時「正常」 |
| `condition` | 精神食慾 | health | `appetite` 1–3、`energy` 1–3、`vomitCount`(整數 0–20)、`other?`(≤ 100 字) | dog, cat | 「食慾 正常 · 精神 差 · 嘔吐 2 次」 |
| `friend` | 朋友 | activity | `names: string[]`(1 到 10 個,每個 ≤ 20 字) | dog | 「和 麻糬、小黑 玩」 |
| `expense` | 支出 | activity | `amount`(整數 1–9,999,999)、`category`、`item?`(≤ 40 字) | dog, cat | 「食物 · 飼料 $1,200」 |

細節:

- 註冊順序(也是選擇器的顯示順序):`grooming` 後接 `bedding_wash`;`medication` 後接 `deworming`、`rabies_vaccine`、`combo_vaccine`;`skin` 後接 `joint`、`condition`;`outing` 後接 `friend`;`vet_visit` 後接 `expense`;`note` 仍在最後。
- 驅蟲與兩個疫苗型別共用一個產生器(同檔內的 `productType(code, label, icon)`),避免三份相同的表單。
- `joint.limpScore` 標籤:0 正常、1 輕微、2 明顯、3 不敢著地;用現有 `ScalePicker` 或 `ChoiceChips`。`affectedLimbs` 代碼 `lf / rf / lh / rh`(左前/右前/左後/右後),用 `ToggleChips`;`limpScore` 為 0 時可以不選,大於 0 時至少選一個。
- `condition.appetite` / `energy` 標籤:1 差、2 普通、3 正常;預設 3、3、`vomitCount` 0。`vomitCount` 為 0 時 summary 不顯示嘔吐。
- `friend.names`:文字輸入加「加入」鈕,已加入的以可移除的 chip 顯示;輸入框下方列出以前記過的名字(最近 50 筆 friend 紀錄的不重複名字,跨寵物),點一下加入。名字來源經新的 `recordRepo.listOfType(petIds, type, limit)`(以 `[petId+type+occurredAt]` 索引逐寵物查詢後合併)與 hook `useFriendNames`。輸入框失焦時把還沒按「加入」的名字自動加入,避免打了字直接按儲存而漏記。
- `expense.category` 代碼與標籤:`food` 食物、`medical` 醫療、`grooming` 美容、`supplies` 用品、`other` 其他;定義在 `src/domain/expense/categories.ts`(`EXPENSE_CATEGORIES`),型別檔與記帳頁共用。金額欄位沿用 `vetVisit.tsx` 的 `toIntOrUndefined` 寫法,表單預設留空。
- `grooming.shampoo`:選填、≤ 40 字,只在 `items` 含 `bath` 時顯示;取消勾選洗澡後存檔時不帶 `shampoo`。summary 在洗澡後加括號,例如「洗澡(低敏洗劑)、剪指甲 · 某某店」。
- 新型別預設都不進快速記錄(`defaultQuickTypes` 不改);使用者可在快速記錄設定自己開。
- `vetVisit.tsx` 的註解改成說明費用由記帳頁讀取時推導。
- 備份:`unpackBackup` 依註冊表的 `payloadSchemasByCode()` 驗 payload,新型別註冊後自動納入;`src/domain/backup/schema.ts` 不用改。

## 4. 存檔後的排程提示

- 範圍:`deworming`、`rabies_vaccine`、`combo_vaccine`。在 `RecordTypeDef` 加選填欄位 `suggestSchedule?: "monthly" | "yearly"`;驅蟲為 `monthly`(每季用藥的人在表單改成每 3 個月),兩種疫苗為 `yearly`。
- 觸發:`RecordSheet.submit` 在**新增**(不是編輯)且紀錄沒有 `occurrenceKey`(不是由待辦打勾產生)時,查 `scheduleRepo.listActive(petId)` 有沒有同 `recordType` 的排程;沒有就把「已記錄」的 toast 換成帶動作鈕的版本:「已記錄。要建立下次提醒嗎?」加「建立提醒」。
- 動作:導到 `/more/schedules/new?petId=…&type=…&from=<紀錄的 dayKey>`。`ScheduleFormPage` 新增時讀這三個查詢參數預填:寵物、型別、標題(型別標籤)、週期與起始日:`monthly` 預填「每月」、日為紀錄當天的日、起始日為紀錄日的隔天(第一次提醒落在下個月同一天);`yearly` 預填「每年」、起始日為紀錄日的一年後(那天就是第一次提醒)。預填值的計算放 `src/pages/more/scheduleForm.ts` 的純函式並加單元測試。使用者仍要自己按儲存,可以先改。
- 預填後改週期(2026-10-02 審查後補):只要使用者還沒自己改過起始日,起始日會跟著週期重算成「紀錄日加一個週期」(每 3 個月 → 紀錄日的三個月後,每 2 週 → 14 天後,每年 → 一年後;每天、每週、每月、單次 → 紀錄日隔天)。計算在 `suggestedStartDate`。
- 不提示的情況:已有同型別啟用中排程、編輯既有紀錄、待辦打勾產生的紀錄。

## 5. 排程週期:每 N 週、每 N 月、每年

不新增規則種類,只擴充「每月」規則,其餘是表單的呈現。

- 型別(`src/data/types.ts`):`{ kind: "monthly"; dayOfMonth: number; time: string; everyMonths?: number }`。`everyMonths` 為 2–24;每月時省略屬性(不存 1,也不存 `null`),既有排程不用遷移。
- 起算:第一次提醒是起始日當天或之後第一個符合 `dayOfMonth` 的日子(現有 `buildIcs.ts` 的 `firstMonthly`,搬到 `src/domain/schedule/` 共用);之後每隔 `everyMonths` 個月一次。日超過該月天數時取該月最後一天(現有規則不變)。
- 展開(`occurrences.ts`):日符合,且「當月與第一次提醒那個月相差的月數」能被 `everyMonths` 整除。
- 文字(`ruleText.ts`):「每 3 個月 15 日 09:00」;12 個月時顯示「每年 10 月 2 日 09:00」,月份取自第一次提醒,所以 `ruleText` 加第二個選填參數 `startDate`(呼叫端都拿得到排程),沒給時顯示「每 12 個月 2 日 09:00」。
- ICS(`buildIcs.ts`):`FREQ=MONTHLY;INTERVAL=<everyMonths>` 加上現有的 `BYMONTHDAY` 寫法(29–31 日的取月底規則不變);`everyMonths` 省略時輸出與現在完全相同。
- 表單(`scheduleForm.ts`、`ScheduleFormPage.tsx`):
  - 週期選項:每天、每週、每月、每 N〔天/週/月〕、每年、單次。「每 N 天」原本的欄位改成數字加單位。
  - 存檔對應:N 天 → `interval`(`everyDays = N`);N 週 → `interval`(`everyDays = 7N`);N 月 → `monthly` 加 `everyMonths = N`;每年 → `monthly` 加 `everyMonths = 12`。N 月填 1 時存成一般的每月。
  - 上限:天 1–365、週 1–52、月 1–24。
  - 「每 N 月」與「每年」不顯示「每月幾日」欄位:第一次提醒就是起始日,`dayOfMonth` 取起始日的日。表單在起始日旁註明「第一次提醒日」。
  - 讀回既有排程:`interval` 的天數是 7 的倍數時顯示成週,否則顯示成天;`monthly` 有 `everyMonths` 時,12 顯示成「每年」,其餘顯示成「每 N 月」。
- 備份(`src/domain/backup/schema.ts`):`monthly` 的 schema 加選填 `everyMonths`(2–24)。`rule` 是 JSON 欄位、沒有索引變動,不需要 Dexie `version()`,`SCHEMA_VERSION` 不變。
- 同步:`rule` 整包以 JSON 同步,Worker 不解析規則,合併邏輯不用改。

## 6. 記帳

### 6.1 計算(`src/domain/expense/`,純函式,有單元測試)

```ts
export interface ExpenseRow {
  recordId: string;
  petId: string;
  occurredAt: string;
  amount: number;
  category: ExpenseCategory;
  label: string; // expense: item(沒填為空字串);vet_visit: clinic
  source: "expense" | "vet_visit";
}
toExpenseRows(records: PetRecord[]): ExpenseRow[]      // 新到舊;vet_visit 只收 cost > 0,歸 medical;payload 不合 schema 的略過
monthSummary(rows): { total: number; byCategory: Record<ExpenseCategory, number> }
yearSummary(rows, year): { total; byCategory; byMonth: number[] /* 12 格 */ }   // 不在該年的列略過
```

- 月與年的界線用本機時區;在 `src/domain/time.ts` 加 `monthRangeIso(year, month)` 與 `yearRangeIso(year)`,與現有 `dayRangeIso` 同一寫法。
- 這是唯一知道「看診費用算支出」的地方;M4-B 的報告若要用支出也從這裡取。

### 6.2 讀取(`src/hooks/useExpenses.ts`)

- `useExpenses(selection, range)`:經 `recordRepo.listBetween(petId | null, from, to)` 讀取,交給 `toExpenseRows`;`useLiveQuery` 讓新增或同步進來的紀錄即時反映。
- 「全部」模式比照首頁:只保留現存寵物的紀錄。
- 年檢視一次讀整年再分月;個人使用的資料量不需要另加索引。

### 6.3 頁面(`src/pages/ExpensePage.tsx`,子元件放 `src/components/expense/`)

- 頂部沿用 `useCurrentPet` 與 `PetSwitcher`(與首頁、行事曆同一個選擇狀態,含「全部」)。
- 「月 / 年」切換;期間切換列(‹ 2026 年 10 月 ›),預設本月/今年。狀態放頁面內,不進網址。
- **月檢視**:當月總額;五個分類各一列(金額加比例橫條,金額為 0 的分類不顯示);明細清單(日期、分類、label、金額;「全部」模式加寵物名)。點明細以 `useRecordSheet().openEdit` 開該筆紀錄(看診支出開的就是看診紀錄)。
- **年檢視**:全年總額;12 個月份長條排成兩列各 6 個月(375px 寬放不下 12 個 44px 的按鈕;純 CSS 高度比例加顏色 token,最高月為 100%,每格是 ≥ 44px 的按鈕,`aria-label` 帶月份與金額),點了切到該月的月檢視;全年分類合計。
- 右下 `Fab` 新增支出:`openCreate("expense", petId)`;「全部」模式比照 `RecordSheetProvider` 既有邏輯讓使用者在表單內選寵物。
- 沒有寵物、或期間內沒有支出時顯示 `EmptyState`。
- 金額顯示 `$` 加千分位(`toLocaleString("zh-TW")`);顏色只用 token;底部留出 Tab 列與 safe area。

## 7. 測試

- 單元:8 個新型別與 `grooming` 的 schema / summary;`src/domain/expense/`(混合來源、cost 為 0 或缺、跨月跨年邊界、壞 payload);`monthRangeIso` / `yearRangeIso`;排程預填函式;`recordRepo.listOfType`;`everyMonths` 的展開(每 3 個月、每 12 個月、月底日、起始日不在該日、結束日邊界、省略時與現在相同)、`ruleText`、ICS 輸出、表單往返(天/週/月/每年四種存檔對應與讀回)。
- e2e(`tests/e2e/expense.spec.ts` 與既有 `record.spec.ts` / `schedule.spec.ts` 擴充):新增支出後月總額變動;看診費用出現在醫療;年檢視合計與點長條切月;375px 無水平捲動;驅蟲存檔提示 → 排程表單預填;已有排程時不提示;勾洗澡才出現洗劑欄位;friend 帶出舊名字。
- 備份單元測試加一筆新型別紀錄與一個每 3 個月排程的來回。
- e2e 加:建立每 3 個月的排程後,到期日出現在行事曆頁、隔月不出現。

## 8. 文件

- 規劃文件 v3 §6.3:清潔美容列改為 `grooming`(items、shop?、shampoo?)與 `bedding_wash`;疫苗列移除 `nextDueDate`;`vet_visit` 改寫「費用由記帳頁讀取時推導」;`condition` 改 `vomitCount`;`expense` 加 `item?`。
- 規劃文件 v3 §6.4:`monthly` 規則加 `everyMonths?`;§6.3 醫療列的 `heartworm` 改 `deworming`。
- 規劃文件 v3 §9 M4:M4-A 範圍改成本文件的型別清單並連到本文件。
- 專案 `CLAUDE.md` 規則加一行:支出一律經 `src/domain/expense/` 取得(含看診費用的推導),UI 經 `useExpenses`。

## 9. 風險與已接受的限制

- 看診費用只能在看診紀錄裡改;記帳明細點進去就是那筆看診紀錄。
- 年檢視讀整年紀錄後在 JS 端過濾型別;紀錄量大到有感時再加 `[type+occurredAt]` 索引(需要一個 Dexie 版本),本期不做。
- 尚未更新的裝置不認得 `everyMonths`,會把每 3 個月或每年的排程當成每月,多出待辦(不會出錯)。部署後 service worker 會更新用戶端;各裝置更新後即正確。
- 舊版 App 還原含 `everyMonths` 的備份:該欄位會被舊的驗證去掉或拒絕,更新 App 後再還原。
- 「每 N 月」的日期固定跟著起始日;要換日子就改起始日。
- 已經記在「用藥」裡的驅蟲紀錄不遷移;要歸到驅蟲可以手動重記。
- 舊版 App(尚未更新的裝置)同步到新型別紀錄時,會以未知型別顯示;沿用現有未知型別的處理,不另做相容。
