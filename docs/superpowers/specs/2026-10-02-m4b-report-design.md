# M4-B 報告頁與長圖 設計文件

日期:2026-10-02
依據:`docs/specs/狗狗健康記錄App-規劃文件-v3.md` §5.2、§9 M4;M4 三段拆分(M4-0 補強 → M4-A 型別與記帳 → M4-B 報告)。
前置狀態:M4-0 與 M4-A 已在 main(`dfefc9e`),尚未部署(線上仍是 M3-C `65fc3f38`)。M4-B 完成後三段一併驗收與部署。

## 1. 目標與範圍

回診時把一段期間的紀錄整理成獸醫看得懂的一頁,並能輸出成長圖用 LINE 傳出去(成功條件 S4)。**不動資料表、不加 Dexie 版本、不動同步協定、不動 Worker。新增相依只有 `html-to-image`。**

### 1.1 做

| # | 項目 |
|---|---|
| 1 | 報告頁:寵物切換(單一寵物)、期間選擇(近 30 天 / 近 90 天 / 自訂) |
| 2 | 九個可收合區塊:體重、皮膚、精神食慾、排便排尿、關節、食物、用藥、驅蟲與疫苗、看診 |
| 3 | 體重折線圖、每日最高搔癢折線圖(自製 SVG) |
| 4 | 食物與皮膚時間點對照:搔癢圖上標記新食物,附「僅為時間點比對,非因果判定」 |
| 5 | 輸出長圖(展開中的區塊)經 Web Share |
| 6 | 規劃文件 v3 §3.3、§5.2、§9 M4 與 `CLAUDE.md` 改成與本文件一致 |

### 1.2 不做

- 「全部寵物」模式的報告。
- PDF;報告歷史存檔;報告中的支出。
- 每種食物吃後的搔癢平均表(數字看起來像因果結論,紀錄少時會誤導)。
- 圖表套件(Recharts);長圖中的寵物照片。
- 皮膚熱區圖(M5)。
- 收合狀態的儲存。

### 1.3 驗收

1. `npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e` 全過。
2. 有紀錄的區塊預設展開並顯示正確摘要;沒紀錄的區塊預設收合,顯示「期間內沒有紀錄」。
3. 切換近 30 天 / 近 90 天 / 自訂,各區塊內容跟著變,過程中不出現上一個期間的數字;選 30 或 90 後重新進入頁面仍是該選項。
4. 新食物(定義見 §3.2)在搔癢圖上有標記,並列在圖下方與食物區塊。
5. 桌面瀏覽器按「輸出長圖」會下載一張 PNG,內容是展開中的區塊,不含收合的區塊。
6. 375px 寬報告頁沒有水平捲動,內容不被 Tab 列遮住。
7. 實機(S4):iPhone 選近 90 天輸出長圖,用 LINE 傳給自己,圖片文字可讀。

## 2. 頁面行為

### 2.1 寵物

- `PetSwitcher` 加選填屬性 `hideAll`;報告頁傳入後不顯示「全部」。
- 點寵物呼叫既有的 `select`(改「目前寵物」,與其他 Tab 一致)。
- 目前寵物是「全部」(`ALL_PETS`)時,報告頁顯示清單中的第一隻,切換列也標示該隻,不寫回設定。
- 沒有寵物時顯示與記帳頁相同的空狀態(「還沒有寵物」加新增連結)。

### 2.2 期間

- `ChoiceChips` 三個選項:近 30 天、近 90 天、自訂。
- 近 N 天 = 今天往前 N−1 天的 00:00 到今天 23:59:59.999(本地時間),共 N 個日曆日。
- 自訂:顯示「開始」「結束」兩個 `type="date"` 欄位,預設值是切到自訂當下的期間。開始晚於結束時不查詢,欄位下顯示「開始日不能晚於結束日」。自訂期間最長 366 天,超過顯示「最長一年」且不查詢。
- 選 30 或 90 時寫入 `settings.reportDefaultRangeDays`(新增 `SETTING_KEYS.reportDefaultRangeDays`);進入頁面時讀取,沒有值或值不是 30 / 90 時用 30。自訂不儲存。
- 過了午夜,頁面沿用既有的 `useToday`,期間跟著換日。

### 2.3 區塊外框

- 每個區塊是一個標題按鈕(區塊名、右側一行摘要、展開箭頭,高度 ≥ 44px,`aria-expanded`)加內容。
- 預設:有資料展開,沒資料收合。使用者手動切換後,該區塊在本次停留期間維持使用者的選擇;換寵物或換期間時回到預設。
- 區塊順序固定:體重、皮膚、精神食慾、排便排尿、關節、食物、用藥、驅蟲與疫苗、看診。

### 2.4 頁尾

- 區塊之後顯示既有的 `MEDICAL_DISCLAIMER`。
- 「輸出長圖」按鈕在區塊上方、期間選擇下方(整頁很長,放最下面不容易找到)。沒有任何展開且有資料的區塊時停用。

## 3. 區塊內容

日期一律顯示 `M/D`;期間跨年時顯示 `YYYY/M/D`。清單型內容最多列 10 項,其餘顯示「另有 N 項」。

| 區塊 | 來源型別 | 標題列摘要 | 展開內容 |
|---|---|---|---|
| 體重 | `weight` | 最新體重 `12.3 kg` | 期間內第一筆與最後一筆、變化量(kg 與 %,只有一筆時不顯示變化);折線圖(少於 2 筆不畫圖,只列數字) |
| 皮膚 | `skin` | `平均搔癢 4.2` | 筆數、平均(小數一位)、最高;每日最高搔癢折線圖含新食物標記;部位前 5 名與症狀前 5 名(名稱與次數) |
| 精神食慾 | `condition` | `嘔吐 3 次` 或 `N 筆` | 食慾差(appetite = 1)的天數、精神差(energy = 1)的天數、嘔吐總次數與有嘔吐的日期、「其他」備註(日期加文字) |
| 排便排尿 | `poop`、`pee` | `排便異常 2 次` 或 `N 筆` | 排便筆數、`abnormal` 次數與日期、軟硬度 1–7 各幾次(只列有出現的);排尿筆數、偏多與偏少次數 |
| 關節 | `joint` | `最高跛行 2` | 筆數、各分數(0–3)次數、各肢體次數 |
| 食物 | `feeding` | `N 種食物` | 每種食物:次數、首末日期,依次數由多到少;新食物加「新」標記 |
| 用藥 | `medication` | `N 種藥` | 依藥名分組:次數、最後一次的劑量與單位與途徑、首末日期 |
| 驅蟲與疫苗 | `deworming`、`rabies_vaccine`、`combo_vaccine` | 無 | 三種各一列:最近一次(不限期間)的日期與產品,沒有則「沒有紀錄」;期間內次數 |
| 看診 | `vet_visit` | `N 次` | 期間內每筆(新到舊):日期、診所、原因、診斷;不含費用 |

「有資料」的判定:該區塊的來源型別在期間內至少一筆;驅蟲與疫苗區塊是三種之中任一種曾有紀錄(不限期間)。

### 3.1 名稱分組

食物名與藥名分組時去頭尾空白、英文字母不分大小寫;顯示用該組最後一次紀錄的寫法。

### 3.2 新食物

- 一個食物名稱是「新食物」:這隻寵物所有餵食紀錄中,該名稱最早的一筆落在期間內。
- 期間開始之前完全沒有餵食紀錄時,不標任何新食物(沒有基準,否則剛開始用 App 時每樣都是新的)。
- 搔癢圖:每個新食物在首次日期畫一條垂直線與編號;同一天多個新食物共用一條線。圖下方列出「編號 日期 第一次吃:食物名」,最多 10 項。緊接顯示「僅為時間點比對,非因果判定」。
- 搔癢紀錄少於 2 筆不畫圖,但新食物清單與上述文字仍顯示(有新食物時)。

### 3.3 折線圖

- 自製 SVG,`viewBox` 固定,寬度 100%。X 軸是期間首日到末日,標首、中、末三個日期;Y 軸體重取資料最小最大值各留一成邊界並標 3 個刻度,搔癢固定 0–10。
- 體重每筆一個點;搔癢每天一個點(當天最高)。點之間連直線,沒有動畫。
- 顏色用 token(`currentColor` 搭配 `text-cat-health` 等 class),不寫裸 hex。
- 圖有 `role="img"` 與 `aria-label`(例如「體重趨勢,12.1 到 12.6 公斤」)。

## 4. 架構

### 4.1 domain(`src/domain/report/`,純函式,不 import record-types 與 data/db)

- `range.ts`:`lastDaysRange(today: Date, days: number): { from: string; to: string }`、`customRange(fromKey: string, toKey: string): { from: string; to: string } | { error: "order" | "tooLong" }`。
- `report.ts`:`buildReport(input: { records: PetRecord[]; feedingHistory: PetRecord[]; latestPreventive: Partial<Record<"deworming" | "rabies_vaccine" | "combo_vaccine", PetRecord>>; range: { from: string; to: string } }): ReportData`。`ReportData` 每個區塊一個欄位,各有 `hasData`。payload 欄位逐一以型別檢查讀取(與 `toExpenseRows` 相同做法),格式不對的紀錄略過。只回傳代碼與數字,中文標籤由 UI 經 `bodyPartLabel`、`symptomLabel` 等對應。
- `newFoods.ts`:`findNewFoods(feedingHistory, range): { name: string; date: string }[]`。
- `chart.ts`:`linePoints(points: { t: number; v: number }[], opts: { tMin; tMax; vMin; vMax; width; height; padding })` 回傳 SVG 座標與 polyline 字串;`valueTicks(min, max)`;`exportScale(width, height)` 回傳長圖解析度倍率(見 §5)。

### 4.2 資料讀取

- `src/hooks/useReport.ts`:`useReport(petId: string | undefined, range: { from: string; to: string } | null): ReportData | undefined`。`useLiveQuery` 內讀:
  - `recordRepo.listBetween(petId, from, to)`;
  - 餵食歷史:`recordRepo.listOfType([petId], "feeding", 5000)`;
  - 三種預防型別各一次 `recordRepo.latestOfType`。
- 沿用 `useExpenses` 的查詢鍵做法:結果帶查詢鍵,對不上目前的寵物與期間就回 `undefined`(載入中)。
- 不新增 repo 方法。

### 4.3 UI

- `src/pages/ReportPage.tsx`:寵物、期間、輸出按鈕、九個區塊、免責文字。
- `src/components/report/`:`ReportSection.tsx`(收合外框)、`LineChart.tsx`、每個區塊一個元件(只吃 `ReportData` 的對應欄位)、`ReportExport.tsx`(長圖版面)。
- UI 不 import `@/data/db`;標籤對應在元件裡做。

### 4.4 platform

- `src/platform/exportImage.ts`:`nodeToPngFile(node: HTMLElement, fileName: string, scale: number): Promise<File>`,內部動態 `import("html-to-image")`。這是唯一引用該套件的地方。
- 分享沿用 `shareOrDownload`。

## 5. 長圖

- 按下「輸出長圖」:在畫面外(`position: fixed; left: -10000px`)渲染 `ReportExport`:固定 390px 寬、白底;標題列(寵物名、物種與年齡、期間、產生日期)、展開中且有資料的區塊(內容全展開,沒有收合按鈕)、`MEDICAL_DISCLAIMER`。等字型就緒(`document.fonts.ready`)後轉成 PNG,再卸載。
- 檔名:`<寵物名>-報告-<起日>_<迄日>.png`(日期 `YYYYMMDD`)。
- 解析度倍率 `exportScale(width, height)`:預設 2;寬 × 高 × 倍率² 超過 16,000,000 像素(iOS canvas 上限約 16,777,216)時降到剛好不超過,最低 1。
- 產生中按鈕停用並顯示「產生中…」,避免重複按。
- 結果:分享成功或已下載不另外提示;使用者取消不提示;產生或分享丟出其他錯誤顯示 toast「長圖產生失敗」。
- 長圖不含照片,所以不受 iOS Safari 首次轉圖漏圖的問題影響。

## 6. 錯誤與邊界

- 期間內完全沒有紀錄:九個區塊都收合(驅蟲與疫苗若曾有紀錄仍展開),輸出按鈕依 §2.4 判定。
- payload 不符預期形狀的紀錄(舊資料或還原來的):該筆略過,不讓整頁壞掉。
- 同一天多筆體重:都畫;同一天多筆搔癢:取最高。
- 搔癢或體重只有一筆:不畫圖,列數字。
- 寵物被封存或刪除後 `petId` 失效:`useCurrentPet` 已處理選擇回退,報告頁不另做。

## 7. 測試

- 單元(domain):`range`(含跨月、順序錯、超過一年)、`buildReport` 每個區塊(含空資料、壞 payload、名稱分組、前 5 名排序、另有 N 項的邊界)、`findNewFoods`(含無基準期、同名不同大小寫、首次在期間前)、`chart`(座標、單點、最小最大相等時的刻度、`exportScale` 邊界)。
- 單元(hook):`useReport` 切換期間時先回 `undefined`,不交出上一期資料。
- e2e:
  - 建立體重、皮膚、餵食、用藥紀錄後,報告頁對應區塊展開且摘要正確,其餘收合。
  - 切到近 90 天後重新整理仍是近 90 天;自訂期間開始晚於結束顯示錯誤。
  - 收合一個區塊後按輸出,收到下載的 PNG(檢查檔名與檔案大小 > 0);長圖版面在輸出後已從 DOM 移除。
  - 375px 寬無水平捲動。
  - 寵物切換列沒有「全部」。
- 實機:§1.3 第 7 項。iOS 上 html-to-image 的結果只能實機確認,是本里程碑最大的風險;若實機失敗,退路是改用 canvas 直接繪製長圖(另開討論)。

## 8. 文件同步

- 規劃文件 §3.3:圖表列由 Recharts 改為「自製 SVG」;§5.2 報告行改為九個區塊、單一寵物;§9 M4 範圍句補上 M4-B 設計文件路徑與九個區塊。
- `CLAUDE.md` 規則加一條:報告的計算在 `src/domain/report/`,UI 經 `useReport`;`html-to-image` 只在 `src/platform/exportImage.ts`。
