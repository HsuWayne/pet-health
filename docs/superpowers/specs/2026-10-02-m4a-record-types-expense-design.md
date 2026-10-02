# M4-A 補齊紀錄型別與記帳 設計文件

日期:2026-10-02
依據:`docs/specs/狗狗健康記錄App-規劃文件-v3.md` §6.3、§9 M4;M4 三段拆分(M4-0 補強 → M4-A 型別與記帳 → M4-B 報告)。
前置狀態:M4-0 已合併到 main(`8221757`),尚未部署(線上仍是 M3-C `65fc3f38`)。

## 1. 目標與範圍

讓「該記的都記得到」,並讓記帳 Tab 可用。**不動資料表、不加 Dexie 版本、不動同步協定、不加相依。** Worker 端沒有程式要改;它的行事曆路由引用 `src/domain/ics/`,會跟著拿到「每年」規則。

### 1.1 做

| # | 項目 |
|---|---|
| 1 | 新增 8 個紀錄型別:`bedding_wash`、`heartworm`、`rabies_vaccine`、`combo_vaccine`、`joint`、`condition`、`friend`、`expense` |
| 2 | `grooming` 加選填 `shampoo` 欄位(勾選洗澡時才顯示) |
| 3 | 排程新增規則「每年」(`yearly`) |
| 4 | 心絲蟲與兩種疫苗存檔後,若該寵物沒有同型別的啟用中排程,提示一鍵建立提醒 |
| 5 | 記帳頁:月檢視(總額、五分類小計、明細)與年檢視(12 個月長條、全年分類合計) |
| 6 | 規劃文件 v3 §6.3、§9 M4 改成與本文件一致 |

### 1.2 不做

- 報告頁、趨勢圖、長圖(M4-B)。
- 獨立的 bath / nail_trim / ear_clean / brushing 型別;不遷移既有 `grooming` 紀錄。
- 紀錄上的 `nextDueDate` 欄位;待辦與 ICS 仍只有排程一個來源。
- 存看診時另建 expense 紀錄;多寵物分攤支出;`grooming` 的費用欄位;預算、匯出、幣別設定。
- 圖表套件(M4-B 做趨勢圖時再決定)。

### 1.3 驗收

1. `npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e` 全過。
2. 8 個新型別都能從型別選擇器新增、編輯、刪除,首頁與行事曆的摘要文字正確。
3. 新增一筆支出後,記帳頁當月總額與分類小計立即變動;有費用的看診紀錄出現在「醫療」。
4. 年檢視 12 個月的合計等於各月檢視的總額;點某月長條會切到該月。
5. 存一筆心絲蟲紀錄(該寵物沒有心絲蟲排程)出現建立提醒的提示,點了之後排程表單已預填。
6. 375px 寬記帳頁沒有水平捲動,內容不被 Tab 列遮住。
7. 含新型別紀錄與每年排程的備份可以匯出再還原。
8. 建一個每年排程:到期日出現在待辦與行事曆頁;訂閱的行事曆(iOS 或 Google)每年同一天出現一次。

## 2. 已確認的決定(2026-10-02)

- 保留多選的 `grooming`(bath/haircut/nails/ears/brush/teeth/anal_glands/other + shop),只加 `shampoo`;該群只新增 `bedding_wash`。
- 看診費用**讀取時推導**:記帳頁把 `expense` 紀錄與 `cost > 0` 的 `vet_visit` 一起列出,看診歸「醫療」。不另建紀錄,所以改或刪看診紀錄,記帳自動跟著變,同步不會出現對不上的兩筆。
- 記帳頁做月檢視加年檢視。
- 心絲蟲與疫苗紀錄不存到期日;存檔後提示建立排程。
- 排程新增「每年」規則,疫苗提醒用它(不用每 365 天的間隔)。
- joint / condition / friend 照規劃文件,小幅補強:嘔吐改記次數、朋友名字帶出以前記過的。

## 3. 紀錄型別

每個型別一個檔案放 `src/record-types/`,在 `index.ts` 註冊,各有 schema 與 summary 的單元測試。可選欄位沒有值時省略屬性。

| code | 標籤 | 分類 | payload | 預設物種 | summary 範例 |
|---|---|---|---|---|---|
| `bedding_wash` | 洗寢具 | grooming | 無(`Form: null`) | dog, cat | 「洗寢具」 |
| `heartworm` | 心絲蟲預防 | medical | `product?`(≤ 40 字) | dog | 「心絲蟲預防 · 犬新寶」 |
| `rabies_vaccine` | 狂犬病疫苗 | medical | `product?` | dog, cat | 「狂犬病疫苗」 |
| `combo_vaccine` | 多合一疫苗 | medical | `product?` | dog, cat | 「多合一疫苗 · 八合一」 |
| `joint` | 關節 | health | `limpScore` 0–3、`affectedLimbs: string[]` | dog | 「跛行 輕微 · 左後、右後」 |
| `condition` | 精神食慾 | health | `appetite` 1–3、`energy` 1–3、`vomitCount`(整數 0–20)、`other?`(≤ 100 字) | dog, cat | 「食慾 正常 · 精神 差 · 嘔吐 2 次」 |
| `friend` | 朋友 | activity | `names: string[]`(1 到 10 個,每個 ≤ 20 字) | dog | 「和 麻糬、小黑 玩」 |
| `expense` | 支出 | activity | `amount`(整數 1–9,999,999)、`category`、`item?`(≤ 40 字) | dog, cat | 「食物 · 飼料 $1,200」 |

細節:

- 註冊順序(也是選擇器的顯示順序):`grooming` 後接 `bedding_wash`;`medication` 後接 `heartworm`、`rabies_vaccine`、`combo_vaccine`;`skin` 後接 `joint`、`condition`;`outing` 後接 `friend`;`vet_visit` 後接 `expense`;`note` 仍在最後。
- 三個疫苗/心絲蟲型別共用一個產生器(同檔內的 `productType(code, label, icon)`),避免三份相同的表單。
- `joint.limpScore` 標籤:0 正常、1 輕微、2 明顯、3 不敢著地;用現有 `ScalePicker` 或 `ChoiceChips`。`affectedLimbs` 代碼 `lf / rf / lh / rh`(左前/右前/左後/右後),用 `ToggleChips`;`limpScore` 為 0 時可以不選,大於 0 時至少選一個。
- `condition.appetite` / `energy` 標籤:1 差、2 普通、3 正常;預設 3、3、`vomitCount` 0。`vomitCount` 為 0 時 summary 不顯示嘔吐。
- `friend.names`:文字輸入加「加入」鈕,已加入的以可移除的 chip 顯示;輸入框下方列出以前記過的名字(最近 50 筆 friend 紀錄的不重複名字,跨寵物),點一下加入。名字來源經新的 `recordRepo.listOfType(type, limit)`(以 `[petId+type+occurredAt]` 索引逐寵物查詢後合併)與 hook `useFriendNames`;表單元件不直接碰 repo 以外的資料層。
- `expense.category` 代碼與標籤:`food` 食物、`medical` 醫療、`grooming` 美容、`supplies` 用品、`other` 其他;export `EXPENSE_CATEGORIES` 供記帳頁共用。金額欄位沿用 `vetVisit.tsx` 的 `toIntOrUndefined` 寫法,表單預設留空。
- `grooming.shampoo`:選填、≤ 40 字,只在 `items` 含 `bath` 時顯示;取消勾選洗澡後存檔時不帶 `shampoo`。summary 在洗澡後加括號,例如「洗澡(低敏洗劑)、剪指甲 · 某某店」。
- 新型別預設都不進快速記錄(`defaultQuickTypes` 不改);使用者可在快速記錄設定自己開。
- `vetVisit.tsx` 的註解改成說明費用由記帳頁讀取時推導。
- 備份:`unpackBackup` 依註冊表的 `payloadSchemasByCode()` 驗 payload,新型別註冊後自動納入;`src/domain/backup/schema.ts` 不用改。

## 4. 存檔後的排程提示

- 範圍:`heartworm`、`rabies_vaccine`、`combo_vaccine`。在 `RecordTypeDef` 加選填欄位 `suggestSchedule?: "monthly" | "yearly"`;心絲蟲為 `monthly`,兩種疫苗為 `yearly`。
- 觸發:`RecordSheet.submit` 在**新增**(不是編輯)且紀錄沒有 `occurrenceKey`(不是由待辦打勾產生)時,查 `scheduleRepo.listActive(petId)` 有沒有同 `recordType` 的排程;沒有就把「已記錄」的 toast 換成帶動作鈕的版本:「已記錄。要建立下次提醒嗎?」加「建立提醒」。
- 動作:導到 `/more/schedules/new?petId=…&type=…&from=<紀錄的 dayKey>`。`ScheduleFormPage` 新增時讀這三個查詢參數預填:寵物、型別、標題(型別標籤)、規則(`monthly` 用紀錄當天的日;`yearly` 用紀錄當天的月與日)、起始日(紀錄日的隔天,所以第一次提醒落在下個月或明年的同一天)。預填值的計算放 `src/pages/more/scheduleForm.ts` 的純函式並加單元測試。使用者仍要自己按儲存,可以先改。
- 不提示的情況:已有同型別啟用中排程、編輯既有紀錄、待辦打勾產生的紀錄。

## 5. 排程規則「每年」

- 型別(`src/data/types.ts`):`{ kind: "yearly"; month: number; day: number; time: string }`,`month` 1–12、`day` 1–31。日超過該月天數時取該月最後一天(與 `monthly` 同一個規則),所以 2/29 在平年落在 2/28。
- 展開(`occurrences.ts`):當天的月份等於 `month` 且日等於 `min(day, 該月天數)` 時回傳 `[time]`。
- 文字(`ruleText.ts`):「每年 10 月 2 日 09:00」。
- ICS(`buildIcs.ts`):`FREQ=YEARLY;BYMONTH=<month>;BYMONTHDAY=<day>`;2/29 用 `BYMONTHDAY=28,29;BYSETPOS=-1` 保持同樣的取最後一天規則。`DTSTART` 為起始日當天或之後的第一個符合日(比照 `firstMonthly` 加一個 `firstYearly`),超過結束日則不產生事件。
- 表單(`scheduleForm.ts`、`ScheduleFormPage.tsx`):`RULE_KINDS` 加 `yearly`(標籤「每年」,排在「每月」之後);新欄位 `month`,日沿用 `dayOfMonth`;選「每年」時顯示月、日與時間。月日組合不存在(例如 2/30、4/31)時在日欄位報錯;2/29 允許。
- 備份(`src/domain/backup/schema.ts`):規則的 union 加 `yearly`。`rule` 是 JSON 欄位、沒有索引變動,不需要 Dexie `version()`,`SCHEMA_VERSION` 不變。
- 同步:`rule` 整包以 JSON 同步,Worker 不解析規則種類,合併邏輯不用改。

## 6. 記帳

### 6.1 計算(`src/domain/expense/`,純函式,有單元測試)

```ts
export interface ExpenseRow {
  recordId: string;
  petId: string;
  occurredAt: string;
  amount: number;
  category: ExpenseCategory;
  label: string; // expense: item ?? 分類標籤;vet_visit: clinic 或 reason
  source: "expense" | "vet_visit";
}
toExpenseRows(records: PetRecord[]): ExpenseRow[]      // 新到舊;vet_visit 只收 cost > 0,歸 medical;payload 不合 schema 的略過
monthSummary(rows): { total: number; byCategory: Record<ExpenseCategory, number> }
yearSummary(rows, year): { total; byCategory; byMonth: number[] /* 12 格 */ }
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
- **年檢視**:全年總額;12 根月份長條(純 CSS 高度比例加顏色 token,最高月為 100%,每根是 ≥ 44px 寬的按鈕,`aria-label` 帶月份與金額),點了切到該月的月檢視;全年分類合計。
- 右下 `Fab` 新增支出:`openCreate("expense", petId)`;「全部」模式比照 `RecordSheetProvider` 既有邏輯讓使用者在表單內選寵物。
- 沒有寵物、或期間內沒有支出時顯示 `EmptyState`。
- 金額顯示 `$` 加千分位(`toLocaleString("zh-TW")`);顏色只用 token;底部留出 Tab 列與 safe area。

## 7. 測試

- 單元:8 個新型別與 `grooming` 的 schema / summary;`src/domain/expense/`(混合來源、cost 為 0 或缺、跨月跨年邊界、壞 payload);`monthRangeIso` / `yearRangeIso`;排程預填函式;`recordRepo.listOfType`;`yearly` 的展開(一般日、2/29 平年與閏年、起訖日邊界)、`ruleText`、ICS 輸出、表單往返與不存在日期的驗證。
- e2e(`tests/e2e/expense.spec.ts` 與既有 `record.spec.ts` / `schedule.spec.ts` 擴充):新增支出後月總額變動;看診費用出現在醫療;年檢視合計與點長條切月;375px 無水平捲動;心絲蟲存檔提示 → 排程表單預填;已有排程時不提示;勾洗澡才出現洗劑欄位;friend 帶出舊名字。
- 備份單元測試加一筆新型別紀錄與一個每年排程的來回。
- e2e 加:建立每年排程後,到期日出現在行事曆頁。

## 8. 文件

- 規劃文件 v3 §6.3:清潔美容列改為 `grooming`(items、shop?、shampoo?)與 `bedding_wash`;疫苗列移除 `nextDueDate`;`vet_visit` 改寫「費用由記帳頁讀取時推導」;`condition` 改 `vomitCount`;`expense` 加 `item?`。
- 規劃文件 v3 §6.4:排程規則加 `yearly`。
- 規劃文件 v3 §9 M4:M4-A 範圍改成本文件的型別清單並連到本文件。
- 專案 `CLAUDE.md` 規則加一行:支出一律經 `src/domain/expense/` 取得(含看診費用的推導),UI 經 `useExpenses`。

## 9. 風險與已接受的限制

- 看診費用只能在看診紀錄裡改;記帳明細點進去就是那筆看診紀錄。
- 年檢視讀整年紀錄後在 JS 端過濾型別;紀錄量大到有感時再加 `[type+occurredAt]` 索引(需要一個 Dexie 版本),本期不做。
- 尚未更新的裝置不認得 `yearly` 規則:`occurrencesOn` 與 `ruleText` 對未知種類沒有預設分支,同步到每年排程後待辦或排程清單可能出錯。部署後 service worker 會更新用戶端,家庭內各裝置都更新後再建每年排程;本期順手在這兩個函式與 ICS 產生器加上「未知種類視為不觸發 / 顯示『未知規則』」的預設分支,讓下一次新增規則時舊版不會壞。
- 舊版 App 還原含每年排程的備份會驗證失敗(規則種類不認得);更新 App 後即可還原。
- 舊版 App(尚未更新的裝置)同步到新型別紀錄時,會以未知型別顯示;沿用現有未知型別的處理,不另做相容。
