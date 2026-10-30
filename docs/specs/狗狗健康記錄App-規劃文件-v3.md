# 寵物健康記錄 App 規劃文件 v3(pet-health)

> 本文件取代 v2。v2 是「產品規格」,本版改為「個人可用優先」的**執行規劃**:先讓 App 在自己的 iPhone 上每天能用,再談上架。
>
> 撰寫日期:2026-09-17;同日依作者回覆定案:多寵物、貓狗通用、行事曆提醒、範例圖熱區,以及**前後端統一放 Cloudflare、Google 登入加 Passkey、邀請制家庭共用**(第 16 章)。v1 原始文件在磁碟上已找不到,v2 引用 v1 的「技術棧、資料同步策略、AI 功能」三節,本版一律視為未定案,於第三章重新決定。

---

## 目錄

1. 目標、限制與成功條件
2. v2 審視:問題與保留項
3. 技術路線比較與決定
4. iOS 主畫面 Web App 能力邊界(查證結果)
5. 系統架構
6. 資料模型
7. 提醒與通知策略
8. 備份、還原與資料安全
9. 分期範圍與驗收條件
10. 部署、安裝與更新流程
11. 長期上架路徑
12. 開發流程與工具
13. 風險清單
14. 已確認的決定(2026-09-17)
15. 附錄 A:v2 功能對照表(保留 / 延後 / 移除)

---

## 1. 目標、限制與成功條件

### 1.1 短期目標(本版聚焦)

- 在自己的 iPhone 主畫面上有一個 icon,點開就能記錄家裡每一隻寵物(狗或貓)的日常與健康狀況。
- 沒有網路也能記錄與查看(捷運、山上、獸醫院地下室)。
- 資料不會因為換手機、清快取或誤刪而消失(有雲端同步,也有離線備份與還原)。
- 家人用各自的手機記錄同一隻寵物;也能用邀請連結分享給朋友,朋友有自己的家庭與寵物。
- 回診時能把一段期間的皮膚、體重、用藥狀況整理成一張圖給獸醫看。

### 1.2 硬性限制

| 限制 | 影響 |
|---|---|
| 沒有 Apple Developer 帳號(年費 USD 99) | 不能上 TestFlight、不能 Ad Hoc 發佈、不能上架 |
| 開發機是 Windows。手邊只有一台約 15 年前的 MacBook,跑不了 Xcode 26(需 macOS 15.6 以上);iPad 無法建置 iOS App | 本版以 Windows 為主;原生 iOS 建置未來靠雲端 Mac 或另購 Mac,見第 11 章 |
| 個人專案、**家庭共用、邀請制分享給朋友**、多隻寵物(貓狗通用) | 需要登入、家庭(household)與同步,但不做角色權限;家庭內成員同權。免費額度由所有家庭共用,故只開放邀請、不開放公開註冊 |
| 個人時間有限 | 分期必須小,每一期做完都要能單獨使用 |

### 1.3 成功條件(可驗收)

- S1:在 iPhone Safari 開啟網址,「加入主畫面」後可離線啟動並記錄。
- S2:連續使用 30 天,資料未遺失;至少手動備份一次並成功在另一台裝置還原。
- S3:每日待辦(餵藥、心絲蟲、洗澡)在 App 內可看到,並有至少一種**不用開 App 也會被提醒**的方式。
- S5:兩支手機登入同一個家庭,一支記錄後另一支在下次開啟時看到;離線記錄在恢復連線後自動補上。
- S4:能產出獸醫報告長圖並透過 iOS 分享面板傳送。

### 1.4 明確不做(本版)

角色與權限(家庭內一律同權)、公開註冊、Google 行事曆雙向同步、AI 功能、走失協尋資料串接、政府開放資料。這些全部移到「上架後」階段(第 11 章),不是刪除,是排序。後端只做第 16 章定義的最小集合:登入、家庭、同步、照片、(選配)推播。

---

## 2. v2 審視:問題與保留項

### 2.1 v2 的核心問題

**P1 範圍與目標不一致。** v2 列了 13 個子系統(紀錄註冊表、提醒引擎、庫存反推、玩具箱、地圖、走失協尋、記帳、獸醫報告、皮膚熱區、出去玩 GPS、家庭共享、行事曆同步、AI)。這是一個團隊半年的產品規格,不是一個人「先在手機上用起來」的計畫。v2 第十三章的四階段切法,第一階段就含五種紀錄類型加 5-Tab 外殼,仍然太大。

**P2 技術路線在現有條件下走不通。** v2 假設正式版用 React Native 加 react-native-maps。React Native 要裝到 iPhone 上,不論走 Expo Dev Client、TestFlight 或 Xcode 直接安裝,都需要 Mac 與(或)開發者帳號。以目前條件,這條路無法產出「自己手機上可用」的東西。

**P3 提醒系統沒有考慮 iOS 的實際限制。** v2 的排程提醒設計得很完整,但完全沒討論「App 沒開的時候,提醒怎麼送到手機」。在 iOS 上,沒有伺服器就沒有推播,網頁也沒有「本機排程通知」這種 API。若不先定策略,整個提醒引擎做完只是 App 內的一張清單。

**P4 沒有備份與還原設計。** 資料存在裝置上,v2 對「資料怎麼帶走」隻字未提。對個人專案來說,這比任何功能都重要:一年的皮膚紀錄一旦遺失,App 就失去意義。

**P5 資料模型未定案。** v2 第十二章自己列出玩具、庫存、提醒的欄位「需要正式定義」,皮膚部位代碼「約 21 個」也沒有清單。沒有資料模型就不能開工。

**P6 皮膚熱區依賴尚不存在的素材。** 「實際照片加熱區疊圖」需要六個視角的狗狗照片,而且要能穩定對位。v2 沒說照片從哪來、誰標熱區、換一隻狗怎麼辦。

**P7 多處功能依賴後端卻放在前端規劃裡。** 家庭成員負責人、完成狀態同步、Google 行事曆、走失協尋、AI,v2 都以「先做 UI 佔位」帶過。佔位 UI 在個人使用時只是雜訊,還會拉高每一頁的複雜度。

**P8 v1 遺失,技術棧、同步策略、AI 規劃無從查證。** 本版重新決定,不再引用。

### 2.2 v2 值得保留的設計

以下設計方向正確,本版沿用並補完:

- **統一的紀錄類型註冊表**(v2 第五章):所有紀錄共用一個信封結構,類型只是資料。這讓時間軸、日曆、快速記錄、提醒都能用同一套程式處理。
- **通用提醒引擎取代單一用藥提醒**(v2 第九章):頻率規則(每日多時段、每週、每月、每隔 N 天、單次)設計完整,直接採用。
- **今日待辦打勾即寫入時間軸**(v2 第九章):這是「記錄成本最低」的關鍵互動,保留。
- **5-Tab 資訊架構**(v2 第一章):首頁、日曆、記帳、更多保留;「地圖」Tab 在個人短期版沒有內容,先用「報告」取代(見第 5 章)。
- **寵物基本資料的欄位清單**(v2 第二章):晶片、登記、母犬資訊,直接採用。
- **皮膚記錄改 1 到 10 分、部位跨視角同步**(v2 第三章):概念保留,實作分兩步(先部位清單,後熱區圖)。
- **庫存反推「預計哪天用完」**(v2 第八章):邏輯清楚,延到第三期。
- **醫療免責文字**(v2 第四章):保留,而且要在皮膚量表與報告兩處都出現。

### 2.3 審視結論

v2 的功能想像不用丟,但**順序要倒過來**:先把「安裝、離線、備份、提醒送達」這四個基礎做穩,再把功能一個一個掛上去。本版第 9 章的分期即依此原則重排。

---

## 3. 技術路線比較與決定

### 3.1 四條路線

| | A. PWA(主畫面 Web App) | B. Expo Go 內執行 | C. Capacitor + 雲端建置 + 免費 Apple ID 側載 | D. React Native / Swift 原生 |
|---|---|---|---|---|
| 沒有 Mac 能不能做 | **可以** | 可以 | 可以(靠 Codemagic 等雲端 Mac 產 .ipa) | 不行 |
| 沒有開發者帳號能不能裝到 iPhone | **可以**,Safari 加入主畫面 | 可以,從 App Store 裝 Expo Go 殼 | 可以,AltStore 用免費 Apple ID 簽,**每 7 天要重簽** | 不行 |
| 是獨立 icon 的 App | 是 | 否,icon 是 Expo Go | 是 | 是 |
| 離線可用 | 是 | 是 | 是 | 是 |
| App 沒開時的本機排程提醒 | **不行**(需 push server) | 可以 | 可以 | 可以 |
| 背景 GPS | 不行 | 有限 | 可以(外掛) | 可以 |
| 每週維護成本 | 零 | Expo Go 升版就要重發 | PC 每週要開機重簽,忘了 App 就打不開 | 零 |
| 通往上架的路 | 換殼成 Capacitor,程式碼沿用 | 同一份 RN 程式碼,但要 Mac + 帳號 | 同一份程式碼,補帳號即可 | 直接 |
| 資料遺失風險 | 使用者刪 icon 即刪資料;需備份 | Expo Go 沙盒內,升版有風險 | 7 天過期時資料不會刪,但重簽失敗會鎖住 | 低 |

### 3.2 決定

**採 A(PWA)為短期路線,以 Capacitor 作為長期上架的殼。** 理由:

1. 只有 A 在「Windows、無帳號、無可用 Mac」下能**零維護**地天天使用。C 的 7 天重簽對個人來說是定時炸彈;B 用起來不像自己的 App。
2. A 與 Capacitor 共用同一份 React 程式碼。上架時只是把網頁包進原生殼、把「提醒」與「GPS」換成原生外掛,不用重寫。
3. A 唯一的硬傷是「App 沒開就收不到提醒」。第 7 章用 iOS 行事曆補這個洞,對「餵藥、心絲蟲、洗澡」這類固定週期提醒已足夠;第 16 章的伺服器就位後,推播只是多一支 Cron,不必換路線。

**放棄 B 與 C 作為主線,但保留為備援:** 若日後發現「非得有本機通知不可」,C(Capacitor 加雲端建置加 AltStore)是不換程式碼就能拿到原生通知的最短路徑,代價是每週重簽。

### 3.3 技術棧

| 層 | 選擇 | 理由 |
|---|---|---|
| 語言 / 框架 | TypeScript、React 19、Vite | 與你平常的前端工作一致,上手成本最低 |
| PWA | vite-plugin-pwa(Workbox) | 產 manifest、service worker、離線快取與更新提示 |
| UI | Tailwind CSS、shadcn/ui | 同上;元件可直接拿來用,行動版排版靠 Tailwind |
| 本機資料庫 | Dexie(IndexedDB 封裝) | 支援 blob(照片)、索引、live query;比 localStorage 可靠且有容量 |
| 狀態 | Dexie 的 live query 直接驅動 UI,不另設全域 store | 單人單裝置,資料庫就是唯一真相 |
| 表單 / 驗證 | react-hook-form、zod | 紀錄類型多,schema 由 zod 定義後同時用於表單與匯入驗證 |
| 日期 | date-fns | 週期規則自行實作(規則只有 5 種),不引入 rrule 套件 |
| 圖表 | 自製 SVG(座標計算在 `src/domain/report/chart.ts`) | 體重、搔癢趨勢;只有兩張折線圖,不引入圖表套件 |
| 照片壓縮 | browser-image-compression | 存進 IndexedDB 前壓到長邊 1600px 以內 |
| 長圖輸出 | html-to-image | 獸醫報告轉 PNG 後走 Web Share |
| 備份打包 | fflate | 瀏覽器內把 JSON 與照片壓成單一 zip |
| 地圖(第四期) | Leaflet、OpenStreetMap 圖磚 | 免金鑰;PWA 與 Capacitor 內皆可用 |
| 測試 | Vitest(規則引擎、匯入匯出)、Playwright(手機視窗尺寸的關鍵流程) | 只測會壞得很痛的地方 |
| 程式碼託管 | GitHub **私有** repo `pet-health`,本機用 SourceTree | 部署改走 Cloudflare Workers Builds,不再受 GitHub Pages「公開 repo」限制 |
| 前後端部署 | **Cloudflare Workers**(Static Assets 服務前端 + 同一個 Worker 服務 `/api/*`) | 一個帳號、一次部署;免費額度每天 10 萬次請求、每次 10 ms CPU、每帳號 5 個 Cron Trigger |
| 後端框架 | Hono(跑在 Worker 上的極簡路由) | 路由、中介層、型別安全,體積小 |
| 伺服器資料庫 | Cloudflare D1(SQLite) | 免費 5 GB、每天 500 萬次讀、10 萬次寫 |
| 照片儲存 | Cloudflare R2 | 免費 10 GB、每月 100 萬次寫入、1000 萬次讀取、流量免費 |
| 登入 | Google OAuth(授權碼流程,Worker 內驗證)+ Passkey(WebAuthn,iPhone 用 Face ID) | 不寄信、不存密碼;詳見第 16.4 章 |

不採用:i18n(介面固定繁體中文)、ORM(D1 直接寫 SQL,表只有幾張)、Cloudflare Access(改為自寫登入以支援邀請朋友)、Supabase / Firebase(前端無法同放、或需綁卡)。

---

## 4. iOS 主畫面 Web App 能力邊界(查證結果)

以下為 2026-09-17 依 WebKit 官方部落格與 Apple 開發者論壇查證的結果,規劃中所有「能不能做」的判斷都以此表為準。

| 能力 | 結論 | 對本專案的意義 |
|---|---|---|
| 離線儲存(IndexedDB、Cache) | 可用。主畫面 Web App **不受** Safari「7 天未互動即清除」規則影響,配額可達裝置容量的 20% | 照片可以直接存本機;但**從主畫面刪除 icon 會連資料一起刪**,備份是必要功能 |
| 拍照 / 選相簿 | `<input type="file" accept="image/*" capture>` 可用 | 皮膚照片、玩具照片、寵物頭像都走這條 |
| Web Share(含分享檔案) | iOS 15 起可分享 File 物件,可「儲存到檔案」 | 備份匯出、報告長圖都用 Web Share,**不要用 `<a download>`**(獨立模式下有已知 bug,會卡在全螢幕預覽) |
| 匯入檔案 | `<input type="file">` 可從「檔案」App 選檔 | 還原備份 |
| 前景 GPS(螢幕亮著、App 在前景) | `watchPosition` 可用;可搭配 Screen Wake Lock 防止自動鎖屏 | 散步軌跡可以做,但要提示「記錄中請勿鎖屏」 |
| 背景 GPS | **不可能** | 「口袋裡自動記錄散步」不做,直到有原生殼 |
| Web Push 推播 | iOS 16.4 起可用,**必須有自己的推播伺服器**;iOS 18.4 的 Declarative Web Push 只省掉 service worker,伺服器仍要 | 短期不做;第 7 章列為選配 |
| 本機排程通知(無伺服器) | **不可能**。Safari 沒有 Notification Triggers,App 關閉後 JS 不執行 | 提醒送達要靠 iOS 行事曆(第 7 章) |
| 圖示角標(Badging) | iOS 16.4 起可用,需先取得通知權限;只有 App 開著時能更新 | 已到時間且未完成的待辦數可顯示在 icon 上 |
| iOS 26 變更 | 「加入主畫面」預設就以 Web App 模式開啟;無新增背景執行能力 | 安裝流程更簡單;能力邊界不變 |

一句話總結:**記錄、查看、拍照、備份、分享全部可以;「主動叫醒使用者」不行。**

參考來源:webkit.org/blog/13878(Web Push)、webkit.org/blog/16535(Declarative Web Push)、webkit.org/blog/10218(7 天規則與主畫面例外)、webkit.org/blog/14403(儲存配額)、webkit.org/blog/14112(Badging)、bugs.webkit.org/236943(獨立模式下載 bug)、developer.chrome.com/docs/web-platform/notification-triggers(僅 Chrome 曾實驗)。

---

## 5. 系統架構

### 5.1 分層

```
┌──────────────────────────────────────────────┐
│  UI 層(React 頁面與元件)                      │
│  首頁 / 日曆 / 報告 / 記帳 / 更多               │
├──────────────────────────────────────────────┤
│  應用層(純函式,可單元測試)                     │
│  排程規則引擎、今日待辦展開、庫存反推、             │
│  報告彙整、ICS 產生、備份打包與驗證                │
├──────────────────────────────────────────────┤
│  資料層(Repository 介面)                      │
│  PetRepo / RecordRepo / ScheduleRepo / PhotoRepo│
│  實作:Dexie(IndexedDB),本機永遠是主要資料庫     │
├──────────────────────────────────────────────┤
│  同步層(第 16 章)                              │
│  dirty 佇列、push / pull、照片上傳佇列、狀態指示    │
├──────────────────────────────────────────────┤
│  平台層(PWA 專屬,日後可換成 Capacitor 外掛)      │
│  分享匯出、拍照、定位、角標、安裝提示、更新提示       │
└──────────────────────────────────────────────┘
                    │ HTTPS,同源 /api/*
┌──────────────────────────────────────────────┐
│  Cloudflare Worker(Hono)                     │
│  登入(Google / Passkey)、家庭與邀請、           │
│  同步 push / pull、照片(R2)、(選配)推播 Cron    │
│  D1:users / households / members / invites /    │
│      passkeys / sessions / sync_rows             │
└──────────────────────────────────────────────┘
```

原則:UI 不直接碰 Dexie,所有讀寫經 Repository;所有「算」的邏輯(今天該做什麼、還能用幾天、報告區塊)都是純函式,輸入資料回傳結果,不碰資料庫也不碰 DOM。**離線優先**:UI 只讀寫本機,伺服器只是同步用的儲存,沒有網路時一切照常。這幾條線守住,換原生殼時 UI 與應用層一行不用改。

### 5.2 資訊架構(5 Tab)

```
[首頁]  [日曆]  [報告]  [記帳]  [更多]
```

相對 v2 的變更只有一處:**「地圖」改為「報告」**。個人短期版地圖 Tab 沒有內容可放;獸醫報告與趨勢圖才是每次回診都會用到的頁面。地圖功能在第四期回到「更多」內,若上架版需要再升回 Tab。

- **首頁**:寵物切換列(頭像橫向排列,點選切換「目前寵物」;多於一隻時多一個「全部」)、目前寵物摘要卡、今日待辦(「全部」模式下依寵物分組)、快速記錄按鈕列(可自選,依物種預設)、最近 3 筆紀錄、備份狀態提示(超過 14 天未備份顯示)
- **日曆**:月曆(格子下方色點標示紀錄類型)與時間軸切換;點日期看當天全部紀錄;今日待辦同一元件出現在頂部
- **報告**:一次一隻寵物;期間選擇(近 30 / 90 天 / 自訂)、九個可收合區塊(體重、皮膚、精神食慾、排便排尿、關節、食物、用藥、驅蟲與疫苗、看診)、體重與搔癢趨勢圖(搔癢圖標記新食物)、「輸出長圖」按鈕(只輸出展開中的區塊)
- **記帳**:本月總覽、分類金額、明細
- **更多**:寵物清單(新增 / 編輯 / 封存寵物)、家庭與成員(邀請連結、成員列表、離開家庭)、帳號(Google 綁定、Passkey 註冊、登出所有裝置)、提醒設定、快速記錄設定、備份與還原、(第五期起)庫存、玩具箱、地點、設定

「目前寵物」存在 settings,日曆、報告、記帳三個 Tab 都依它篩選;記帳另提供「全部」。報告一次只看一隻,目前寵物是「全部」時顯示第一隻。

### 5.3 專案目錄(建議)

```
src/
  app/            路由、Tab 外殼、PWA 更新提示
  pages/          五個 Tab 與子頁
  components/     共用 UI(紀錄卡、待辦列、部位選擇器…)
  domain/         純函式:schedule/, todo/, inventory/, report/, ics/, backup/
  data/           Dexie schema、Repository 實作、遷移
  platform/       share.ts, camera.ts, geolocation.ts, badge.ts(PWA 實作)
  sync/           dirty 追蹤、push/pull 客戶端、照片佇列、登入狀態
  record-types/   紀錄類型註冊表:每型一個檔,含 zod schema、表單欄位、卡片摘要、色點顏色
public/           icons、manifest 由外掛產生
server/           Worker 程式(Hono):auth/, households/, sync/, photos/, push/;migrations/ 為 D1 遷移 SQL
tests/            vitest 單元測試、playwright 流程測試
wrangler.toml     Worker、D1、R2、Cron、Static Assets 綁定
```

### 5.4 紀錄類型註冊表

每一種紀錄型別是一個模組,向註冊表登記:

- `code`:字串代碼,存進資料庫
- `label`、`icon`、`color`:UI 用
- `category`:餵養 / 清潔美容 / 醫療 / 健康觀察 / 活動與其他
- `species`:適用物種 `['dog']`、`['cat']` 或兩者;不適用的型別不出現在該寵物的快速記錄與新增選單,但時間軸仍能顯示(避免改物種後舊資料消失)
- `payloadSchema`:zod schema,定義該型別專屬欄位
- `Form`:表單元件;`Summary`:時間軸卡片摘要
- `defaultPayload`:待辦打勾時自動建立紀錄用的預設值

時間軸、日曆、快速記錄、提醒設定、報告都只讀註冊表,不寫死型別。新增一種紀錄型別等於新增一個檔案。

---

## 6. 資料模型

所有表都有 `id`(UUID 字串)、`createdAt`、`updatedAt`;涉及使用者資料的表加 `deletedAt`(軟刪除,同步時用來傳遞刪除,UI 一律過濾掉)。時間欄位一律存 ISO 8601 字串(含時區偏移)。本機另有兩個同步用欄位:`dirty`(本機改過、尚未推送)與 `rev`(伺服器指派的家庭內遞增版本號,見第 16.6 章)。以下各表都屬於一個家庭;`householdId` 只存在伺服器端,客戶端一次只登入一個家庭。

### 6.1 pets(寵物)

| 欄位 | 型別 | 說明 |
|---|---|---|
| name | string | |
| species | 'dog' / 'cat' | 決定可用紀錄型別、快速記錄預設、皮膚部位圖組 |
| photoId | string? | 指向 photos |
| birthday | date? | |
| homecomingDate | date? | 到家日 |
| sex | 'male' / 'female' / 'unknown' | |
| breed | string? | |
| neutered | boolean? | |
| chip | { number, brand, registeredAt, registeredBy }? | 晶片與登記 |
| chipHistory | { date, event, note }[] | 唯讀時間軸,手動輸入 |
| mother | { chipNumber?, breed?, birthYear?, litterNo? }? | 母犬資訊 |
| anniversaries | { id, name, icon, date, remind: boolean }[] | 自訂紀念日;生日與到家日的提醒開關也放這裡 |
| bodyViews | { [view]: { photoId, zones: { [partCode]: { x, y, r } } } }? | 第四期:使用者自行上傳的六視角照片與調整後的熱區(百分比座標);未設定的視角用內建範例圖與預設熱區 |
| archivedAt | datetime? | 封存(過世或送養)後不再出現在切換列,資料保留 |

多隻寵物從第一版就支援:每筆紀錄、排程、庫存都掛在 `petId` 下;首頁有切換列;物種只影響「哪些型別可選」與「哪組部位圖」,不改資料結構。

### 6.2 records(所有紀錄的統一信封)

| 欄位 | 型別 | 說明 |
|---|---|---|
| petId | string | |
| type | string | 註冊表代碼 |
| occurredAt | datetime | 發生時間 |
| endedAt | datetime? | 有時長的活動(散步、出去玩) |
| note | string? | |
| photoIds | string[] | |
| payload | object | 依 type 的 zod schema |
| source | 'manual' / 'todo' / 'import' | |
| scheduleId | string? | 由待辦打勾產生時填入 |
| occurrenceKey | string? | `${scheduleId}:${YYYY-MM-DD}:${timeIndex}`,**唯一索引**,防止重複打勾;取消勾選即刪除此筆 |

索引:`[petId+occurredAt]`、`[petId+type+occurredAt]`、`occurrenceKey`(unique)。

### 6.3 紀錄型別與 payload

| 分類 | code | payload 主要欄位 |
|---|---|---|
| 餵養 | feeding | food(string), amount(number)?, unit('g' / 'ml' / '份')? |
| | water | amountMl |
| 清潔美容 | grooming | items(string[]:bath / haircut / nails / ears / brush / teeth / anal_glands / other), shop(string)?, shampoo(string)?(勾洗澡時才有) |
| | bedding_wash | (無額外欄位) |
| | litter_clean | (貓專用,無額外欄位) |
| 醫療 | medication | name, dose, unit, route('口服' / '外用' / '注射')? |
| | deworming / rabies_vaccine / combo_vaccine | product(string)?;下次提醒交給排程,存檔後提示建立 |
| | vet_visit | clinic, reason, diagnosis?, cost(number)? → 記帳頁讀取時推導成醫療支出,不另建紀錄 |
| 健康觀察 | skin | itchLevel(1–10), bodyParts(string[]), symptoms(string[]) |
| | joint | limpScore(0–3), affectedLimbs(string[]) |
| | weight | kg(number) |
| | poop | consistency(1–7), color(string)?, abnormal(boolean) |
| | pee | frequency('normal' / 'more' / 'less'), color(string)? |
| | condition | appetite(1–3), energy(1–3), vomitCount(0–20), other(string)? |
| 活動與其他 | outing | activity('walk' / 'swim' / 'hike' / 'restaurant' / 'camp' / 自訂字串), distanceM?, route(LatLng[])?(預設狗適用;貓可在快速記錄設定手動開啟) |
| | friend | names(string[]) |
| | expense | amount, category('food' / 'medical' / 'grooming' / 'supplies' / 'other'), item(string)? |
| | note | (只有信封的 note 欄位) |

皮膚 `bodyParts` 代碼(第一版用清單勾選,第四期才做熱區圖):
`head, muzzle, ear_l, ear_r, neck, chest, armpit_l, armpit_r, back, flank_l, flank_r, belly, groin, tail_base` 加上 `paw_{lf|rf|lh|rh}_web_{inner|mid|outer}` 共 12 個趾縫。字串代碼可隨時擴充,不用 enum。**貓狗共用同一組代碼**,只有第四期的部位圖組依物種不同。

### 6.4 schedules(提醒排程)

| 欄位 | 型別 | 說明 |
|---|---|---|
| petId | string | |
| recordType | string | 打勾後要建立的紀錄型別 |
| title | string | 顯示名稱,例如「心絲蟲藥」 |
| rule | 見下 | |
| alertMinutesBefore | number | 匯出到行事曆時的提前提醒分鐘數 |
| payloadTemplate | object? | 打勾建紀錄時帶入的預設 payload |
| active | boolean | |
| startDate | date | 規則起算日 |
| endDate | date? | |

`rule` 五種:

```
{ kind: 'daily',    times: ['08:00', '18:00'] }
{ kind: 'weekly',   weekdays: [1, 4], time: '20:00' }
{ kind: 'monthly',  dayOfMonth: 15, time: '09:00', everyMonths: 3 }  // 當月無此日則順延月底;everyMonths 選填(2–24,省略 = 每月),從起始日之後第一次提醒的月份起算;表單的「每年」存成 12
{ kind: 'interval', everyDays: 30, time: '09:00' }        // 從 startDate 起算
{ kind: 'once',     date: '2026-10-03', time: '10:30' }
```

「今日待辦」= 對每個 active 排程呼叫 `occurrencesOn(schedule, date)`,回傳當天 0 到 N 個時段;每個時段對應一個 `occurrenceKey`,查 records 是否已有該 key 決定打勾狀態。這個函式是純函式,是整個專案最需要單元測試的地方。

### 6.5 photos

| 欄位 | 型別 |
|---|---|
| blob | Blob(壓縮後 JPEG) |
| width / height | number |
| byteSize | number |

獨立成表,避免查紀錄列表時把 blob 一起讀進記憶體。

### 6.6 第三、四期的表(現在定義,屆時實作)

**inventory(庫存,M5 已實作)**:name, unit('g' / 'ml' / '顆' / '包' / '片'), packageSize, links[{ scheduleId, qtyPerEvent }](一個以上;多隻寵物共用就連多個排程), stockQty, stockAt(推估基準日), leadDays(到貨前置), expenseCategory(入庫建支出用), lastPurchasedAt。推算:每日消耗 = Σ qtyPerEvent × 該排程每日次數;剩餘 = stockQty − 每日消耗 × 自 stockAt 經過天數;建議購買日 = 用完日 − leadDays。不扣實際紀錄。

**toys(玩具箱,M5 已實作)**:name, category('chew' / 'ball' / 'rope' / 'plush' / 'puzzle' / 'other'), petId(null = 共用), photoId?, favorite, cleaningIntervalDays?(1–365), cleanings[](清洗日,最新在前,最多 50 筆;上次清洗 = cleanings[0]), archivedAt?。清洗到期 = (cleanings[0] 或建立日)+ 週期 ≤ 今天,出現在今日待辦「該洗了」,打勾記一筆清洗日。已封存才能刪除。清洗歷史不建紀錄型別(共用玩具沒有寵物可掛)。

**places(地點)**:name, category, lat, lng, note。

**settings(鍵值)**:quickRecordTypes(string[])、lastBackupAt、backupReminderDays、reportDefaultRangeDays。

### 6.7 遷移

Dexie 的 `version(n).stores()` 管 schema 版本;每次改表都加一個版本並寫 `upgrade` 函式。備份檔內含 `schemaVersion`,匯入時若版本較舊,走同一套升級函式。

---

## 7. 提醒與通知策略

這是 PWA 路線唯一需要「繞路」的地方,分三層,前兩層在第二期完成。

### 7.1 第一層:App 內今日待辦(必做)

首頁與日曆頁頂部的 checkbox 清單,加上 icon 角標顯示已到時間的未完成數(App 開著時到點更新,關閉時下次打開才更新)。只要每天會打開 App 一次,這層就夠用。iOS 只在主畫面 Web App 取得「通知」權限後才顯示角標,所以提醒設定頁提供「允許顯示角標」按鈕(不發推播,只是權限開關)。

### 7.2 第二層:訂閱到行事曆(必做,取代本機通知;iOS 與 Google 皆可)

- 「提醒設定」頁提供**「加入行事曆」**按鈕:App 把所有 active 排程做成 iCalendar 文字,開啟 `webcal://<host>/ics?d=<base64url>`,iOS 直接跳出「訂閱行事曆」畫面(Safari 與主畫面 Web App 皆可,2026-09-24 實測);Worker 的 `/ics` 路由把網址內的內容以 `text/calendar` 回傳。分享面板不可行:iOS 的分享面板沒有「行事曆」目標(同日實測)。
- **進 Google 日曆**:同頁提供 https 版本的訂閱網址與「複製訂閱網址」,在電腦版 Google 日曆「設定 → 新增日曆 → 從網址新增」貼上。
- 五種規則對應 iCalendar:daily 多時段 → 每個時段一個 VEVENT 加 `RRULE:FREQ=DAILY`;weekly → `FREQ=WEEKLY;BYDAY=`;monthly → `FREQ=MONTHLY;BYMONTHDAY=`(29–31 日用 `BYMONTHDAY=n,-1;BYSETPOS=1` 順延月底);interval → `FREQ=DAILY;INTERVAL=N`;once → 單一 VEVENT。每個 VEVENT 帶 `VALARM`(提前 `alertMinutesBefore` 分鐘)。生日、到家日、紀念日為每年重複的全日事件。
- `UID` 固定為 `${scheduleId}@pet-health`(daily 多時段為 `${scheduleId}-${i}@pet-health`),`SUMMARY` 為「寵物名:排程標題」,`X-WR-CALNAME` 為訂閱名稱(單一寵物「寵物名 提醒」,全部「寵物健康記錄」)。
- 匯出可選「全部寵物」或單一寵物。
- **iOS 訂閱流程預設打開「移除提示」**,會拿掉訂閱內所有 VALARM;實際流程(2026-09-24 實測):按「加入行事曆」→ 行事曆打開「加入訂閱行事曆」且網址已填 → 按「尋找」→ 名稱「寵物名 提醒」下方有「訂閱詳細資訊」→ 進去關掉「移除提示」→ 完成加入。畫面上以這三步教學提醒;已訂閱的也能在 行事曆 App → 行事曆 → (i) 關掉,但要重新整理才生效(設定 App 的「已訂閱的行事曆」不一定會出現)。「不提前」也要輸出 `TRIGGER:-PT0M`,沒有 VALARM 的事件 iOS 完全不通知。
- **M2 的限制要寫在畫面上**:網址內含全部內容,修改排程後要重新加入,先在行事曆 App 取消訂閱舊的再按一次;網址有長度上限(約 14,000 字元,二三十個排程),超過時提示改用單一寵物。
- **固定訂閱網址(M3-A 已實作)**:登入且已加入家庭時,「加入行事曆(訂閱)」開 `webcal://<host>/ics/<家庭訂閱代碼>`(單一寵物加 `?pet=<petId>`),由 Worker 從 D1 的同步資料即時產生;行事曆的訂閱會自動跟著排程更新,不必再取消重訂,畫面文案改為「排程修改後行事曆會自動更新」。代碼是**家庭層級**(32 bytes 隨機值,存在 `households.ics_token`),同家庭成員共用一條網址;「提醒設定」的「重設訂閱網址」換發新代碼,舊網址立即失效,家人也要重新訂閱。未登入時維持上述 `/ics?d=` 的行為與限制文案。

### 7.3 第三層:Web Push 推播(選配,第 16 章伺服器就位之後)

若行事曆的體驗不夠好,在同一個 Worker 上加推播:

- 排程本來就會同步到伺服器(第 16.6 章),所以 Worker 不需要另收時刻表;一支 Cron Trigger 每 5 分鐘把各家庭的排程展開成「接下來 5 分鐘內到期的待辦」,對該家庭所有訂閱裝置以 VAPID 送 Web Push。
- D1 加一張 `push_subscriptions(user_id, endpoint, keys, created_at)`;VAPID 私鑰放 Worker secret。
- 免費額度每帳號 5 個 Cron Trigger、每天 10 萬次請求,一家人每天幾十則推播遠低於上限。

這層不改任何資料模型;上架換 Capacitor 後改用原生本機通知,這層即可退役。

### 7.4 各期提醒能力對照

| 期別 | 能做到 |
|---|---|
| 第二期 | App 內清單 + 角標 + 行事曆通知 |
| 第六期(選配) | 真正的推播(同一個 Worker 加 Cron) |
| 上架版 | 原生本機通知,不需伺服器 |

---

## 8. 備份、還原與資料安全

### 8.1 備份檔格式

單一 `.zip`(用 fflate 在瀏覽器內打包):

```
pet-health-backup-2026-09-17.zip
  manifest.json      { app: 'pet-health', schemaVersion, exportedAt, counts }
  data.json          pets / records / schedules / inventory / toys / places / settings
  photos/<id>.jpg
```

- 走 Web Share → 「儲存到檔案」→ iCloud Drive。不用 `<a download>`。
- `data.json` 內每張表用 zod schema 驗證後才寫入資料庫;任何一筆不合法,整個匯入回滾並列出錯誤,不做半套。

### 8.2 還原流程

「更多 → 備份與還原 → 從備份還原」→ `<input type="file" accept=".zip">` → 顯示 manifest 摘要(幾筆紀錄、幾張照片、匯出日期)→ 二段確認 → 清空後寫入。還原前 App 自動先把現有資料匯出一次到暫存,失敗可回復。

### 8.3 備份提醒

`settings.lastBackupAt` 超過 30 天,首頁出現黃色提示卡;超過 90 天變紅。備份本身也做成一個系統排程(interval 30 天),出現在今日待辦。有雲端同步後,本機備份是第二道保險(伺服器資料誤刪、帳號登不進去時用),所以週期放寬。

### 8.4 資料安全

- 資料存兩處:每支手機的 IndexedDB,以及 Cloudflare 的 D1(文字)與 R2(照片)。伺服器只認家庭:所有 API 先驗 session,再以 session 對應的 `householdId` 過濾,沒有任何跨家庭的查詢路徑。
- 傳輸一律 HTTPS;session cookie 為 `HttpOnly; Secure; SameSite=Lax`;前後端同源,不需要 CSRF token。
- 照片在 R2 的 key 以 `h/{householdId}/` 開頭,讀取走 Worker 驗證後回傳,不開公開網址。
- 刪除:成員離開家庭不刪資料;家庭最後一名成員選「刪除家庭」時,伺服器刪除 D1 列與 R2 物件,客戶端提示先做本機備份。
- 「開啟 App 時要求 Face ID」:Passkey 登入(第 16.4 章)提供了近似體驗;真正的 App 鎖列為上架版功能。
- 給朋友看的隱私說明頁(第 16.8 章)寫明以上事實。

---

## 9. 分期範圍與驗收條件

每一期做完都要能單獨使用;下一期沒開始前,上一期的東西已經天天在用。時程是個人業餘時間的粗估,僅供排序參考。

### M0 骨架與安裝(約 1 個週末)

範圍:Vite + React + TS + Tailwind + shadcn/ui + vite-plugin-pwa 專案;5-Tab 外殼;Dexie 建表;Cloudflare Workers Builds 自動部署(此期只有 Static Assets,尚無 API);manifest、icon、啟動畫面;service worker 離線;更新提示(「有新版本,重新整理」)。

驗收:iPhone Safari 開網址 → 加入主畫面 → 開飛航模式 → 能開啟並切換 Tab(S1)。

### M1 核心記錄(約 3 週)

範圍:
- 寵物清單與切換列:新增、編輯、封存;物種(狗 / 貓)欄位;首頁「全部」模式
- 寵物基本資料(第 6.1 章全部欄位,含天數計算、晶片歷程)
- 紀錄型別註冊表(含 `species` 適用性)與 11 個型別:feeding、water、weight、poop、pee、litter_clean、medication、skin(量表 + 部位清單勾選,無熱區圖)、outing(無 GPS)、vet_visit、note
- 時間軸(依日分組、依型別篩選)、月曆色點、當日清單
- 快速記錄按鈕列(可在「更多 → 快速記錄設定」勾選)
- 拍照附加(壓縮後存 photos 表)、照片檢視
- 備份匯出、還原(第 8 章)
- 醫療免責文字(皮膚量表頁)

驗收:建立兩隻寵物(一狗一貓)、連續記錄 7 天、切換寵物後時間軸與待辦正確分開;匯出備份、在 Safari 無痕視窗還原成功、資料一致(S2 起算)。

### M2 提醒與待辦(約 2 週)

範圍:排程 CRUD(五種規則)、`occurrencesOn` 純函式與單元測試、今日待辦元件(首頁與日曆共用)、打勾建紀錄 / 取消刪紀錄、角標、ICS 匯出、備份提醒排程、生日與到家日、紀念日提醒。

驗收:設定「每日 08:00 與 18:00 餵藥」與「每 30 天心絲蟲」,匯入 iOS 行事曆與 Google 日曆後手機在正確時間跳通知;App 內打勾後時間軸出現紀錄(S3)。

### M3 帳號、家庭與同步(約 3 到 4 週)

詳細設計見第 16 章。此期之前 App 是純本機;此期之後,本機仍是主要資料庫,伺服器負責同步。2026-09-24 拆成兩段:M3-A 先做可獨立上線的主線(設計文件 `docs/superpowers/specs/2026-09-24-m3a-accounts-households-sync-design.md`),M3-B 另寫 spec。

#### M3-A 帳號、家庭與同步主線

範圍:
- Worker API 骨架(Hono、D1 遷移、`requireSession` 中介層),沿用 `worker/` 目錄;部署流程先套 remote migration
- Google 登入(授權碼流程)、session cookie、登出這台裝置、`GET /api/me`
- 家庭:建立、兩種邀請連結(加入我的家庭 / 建立新家庭)、待接受邀請與撤銷、成員列表、離開家庭、刪除家庭(最後一名成員)
- 同步:`pets`、`records`、`schedules` 三張表的 dirty 追蹤、push / pull、`rev` 游標、last-writer-wins、`occurrenceKey` 伺服器端去重;既有本機資料首次整批上傳;加入既有家庭時「併入 / 先清空本機」
- 同步狀態指示(已同步 / 待上傳 N 筆 / 離線 / 同步失敗)、「立即同步」;清空本機資料
- 頁面:帳號與同步、家庭與成員、加入頁 `/join/:token`、關於與隱私
- **固定訂閱網址**:`/ics/<家庭訂閱代碼>` 由 Worker 從 D1 即時產生行事曆,訂閱自動更新;代碼可重設(第 7.2 章)
- 登入為選配:未登入時 App 與 M2 完全相同;`settings` 不同步(照片同步於 M3-B)

驗收:兩支手機(或一支手機加一個桌面瀏覽器)登入同一家庭,互相看得到對方的紀錄與待辦打勾;飛航模式下記錄 5 筆,恢復連線後 30 秒內出現在另一端;用邀請連結讓另一個 Google 帳號建立自己的家庭,兩個家庭互不可見(S5)。另加三項:iPhone 既有資料在建立家庭後整批上傳;固定訂閱網址改排程後行事曆重抓即更新,不需重訂;刪除家庭後兩端清空本機,再建新家庭可從零開始。

**第一週必做的實測**:iOS 主畫面 Web App 內 Google 重導向登入能否回到 App(結果只影響帳號頁文案)。

#### M3-B 照片同步(2026-09-30 拆分)

設計文件 `docs/superpowers/specs/2026-09-30-m3b-photo-sync-design.md`。範圍:照片 blob 上傳 / 下載(顯示時才下載並快取)、Workers KV 儲存(免綁卡;儲存後端包在 `worker/photos/store.ts`,日後可換 R2)、每家庭配額 300 MB 與家庭頁用量、每日 Cron 清理孤兒照片、push 併發 race 的樂觀鎖修法。

驗收:另一台裝置的時間軸與寵物頭像看得到照片;桌面新增帶照片的紀錄 30 秒內出現在 iPhone;刪掉紀錄後隔天用量下降;清空本機後照片在顯示時回來;兩支裝置同時打勾同一待辦只留一筆。

#### M3-C Passkey 與帳號管理(2026-10-01)

設計文件 `docs/superpowers/specs/2026-10-01-m3c-passkey-account-design.md`。範圍:Passkey / Face ID 註冊、登入與清單管理(SimpleWebAuthn,challenge 存 D1 且單次使用);登出所有裝置;刪除帳號 `DELETE /api/me`(最後一名成員時一併刪除家庭,Apple 5.1.1(v));登入與邀請路由速率限制(Workers `ratelimits` 綁定,每 IP 每 60 秒 20 次);建家庭政策(邀請 + `ADMIN_EMAILS`,設成 `*` 即開放)。

驗收:iPhone 註冊 Passkey 後能用 Face ID 登入;清單可刪除單把;登出所有裝置後另一台跳「登入已過期」;連續打登入路由會被限流。非管理者建家庭與刪除帳號兩項等第二個 Google 帳號再驗。

### M4 報告與記帳(約 2 週)

2026-10-02 拆成三段,各自有設計文件與計畫:M4-0 補強 M3-C 遺留問題(`docs/superpowers/specs/2026-10-02-m4-0-m3c-hardening-design.md`);M4-A 補齊型別與記帳;M4-B 報告頁與長圖。

範圍:報告頁九區塊(M4-B,`docs/superpowers/specs/2026-10-02-m4b-report-design.md`:體重、皮膚、精神食慾、排便排尿、關節、食物、用藥、驅蟲與疫苗、看診)、體重與搔癢趨勢圖、食物與皮膚時間點對照(搔癢圖標記新食物,附「僅為時間點比對,非因果判定」文字)、長圖輸出經 Web Share;記帳 Tab;補齊其餘型別(M4-A,`docs/superpowers/specs/2026-10-02-m4a-record-types-expense-design.md`):bedding_wash、deworming、rabies_vaccine、combo_vaccine、joint、condition、friend、expense;洗澡、剪指甲、清耳朵、刷毛沿用多選的 grooming(加洗劑欄位);排程加每 N 週、每 N 月、每年。

驗收:選近 90 天輸出長圖,用 LINE 傳給自己,圖片可讀(S4)。

### M5 進階功能(視需要,各自獨立)

以下四項互不依賴,想到哪個做哪個(都經過同步層,不需要額外後端工作):
- **皮膚熱區圖**:內建「狗」「貓」各一組六視角**範例圖**與預設熱區(百分比座標)。範例圖來源必須是可再散布的授權(CC0、公有領域,或自行繪製線稿),因為上架版會隨 App 發佈;不可直接用搜尋到的照片。使用者可在寵物資料內逐視角上傳自家寵物照片取代,上傳後顯示預設熱區讓使用者拖曳微調,結果存 `pets.bodyViews`
- **庫存與採購提醒**:第 6.6 章模型;「該買了」進今日待辦(已實作,見 `docs/superpowers/specs/2026-10-06-m5-inventory-design.md`)
- **玩具箱(已實作)**:清洗週期、封存、兩段式刪除;清洗歷史存在 toys.cleanings(第 6.6 章)
- **出去玩 GPS**:前景 `watchPosition` + Wake Lock;路線存進 outing.route;Leaflet 顯示;打包清單(子階層待辦);地點收藏(places)

### M6 選配:推播(第 7.3 章)

只有在行事曆方案用起來不順時才做;伺服器已在 M3 就位,這期只剩訂閱、Cron 與發送。

### 上架階段(長期)

見第 11 章。此階段開始前,M0 到 M4 應已穩定使用至少兩個月。

---

## 10. 部署、安裝與更新流程

### 10.1 部署(Cloudflare Workers,前後端一起)

1. GitHub 建**私有** repo `pet-health`,本機以 SourceTree 管理。金鑰(Google OAuth client secret、session 簽章金鑰、VAPID 私鑰)一律放 Worker secrets,不進 repo。
2. Cloudflare 帳號建一個 Worker 專案,`wrangler.toml` 綁定:Static Assets 指向 `dist`、D1 資料庫、R2 bucket、(M6)Cron Trigger。
3. 用 Workers Builds 連結 GitHub repo:push 到 main → `npm ci && npm run build && wrangler deploy`。D1 遷移在部署前以 `wrangler d1 migrations apply` 執行。
4. 網址為 `https://pet-health.<帳號>.workers.dev`,在網域根目錄,Vite `base` 維持 `/`。日後有自己的網域可直接綁上,網址一改使用者要重新加入主畫面。
5. M0 到 M2 尚無後端時,同一個 Worker 只服務靜態檔;M3 才加 `/api/*` 路由,部署方式不變。
6. 要在手機上試未合併的分支,用第 10.4 章的區網方式,或 `wrangler deploy --env preview` 部署到第二個 Worker 名稱。

### 10.2 安裝到 iPhone

Safari 開網址 → 分享 → 加入主畫面(iOS 26 預設就是 Web App 模式)。App 內在第一次開啟時顯示一次安裝說明(偵測非 standalone 模式時)。

### 10.3 更新

vite-plugin-pwa 的 `registerType: 'prompt'`:新版本部署後,使用者下次開啟 App 會看到「有新版本」提示,按下才更新,避免記錄到一半被重新整理。**Schema 有變動的版本**,更新提示文字加註「更新前建議先備份」。

### 10.4 開發時在手機上測

`vite --host` 開區網,手機同一 Wi-Fi 開電腦 IP。PWA 功能(service worker、Web Share)需要 HTTPS,區網測試可用 `@vitejs/plugin-basic-ssl` 自簽,或直接用預覽 Worker。後端本機開發用 `wrangler dev`(內建本機 D1 與 R2 模擬),Vite 以 proxy 把 `/api` 轉過去。Google 登入與 Passkey 的重導向與 RP ID 綁網域,這兩項只在預覽 Worker 上測。

---

## 11. 長期上架路徑

上架不是換技術,是加一層殼、補三樣東西。

### 11.1 需要取得的資源

| 項目 | 說明 |
|---|---|
| Apple Developer Program | USD 99 / 年;沒有它就沒有 TestFlight 與 App Store |
| macOS 建置環境 | 現有的 15 年前 MacBook 不可用(Xcode 26 需 macOS 15.6 以上,該機型官方最高只到 macOS 10.13);iPad 不能跑 Xcode。二選一:雲端 Mac(Codemagic、Capawesome Cloud、Ionic Appflow 皆有免費額度)或購入二手 Apple Silicon Mac mini |
| Xcode 26 以上 | Capacitor 8 要求;Apple 自 2026-04 起上架必須以 Xcode 26 建置 |

### 11.2 技術改動

1. `npm i @capacitor/core @capacitor/ios`,`npx cap add ios`,網頁原封不動包進 WKWebView。
2. 平台層換實作:
   - 提醒 → `@capacitor/local-notifications`(本機排程,不需伺服器;第 7 章的 ICS 與 Worker 退役)
   - 分享 → `@capacitor/share`、`@capacitor/filesystem`
   - 拍照 → `@capacitor/camera`
   - GPS → `@capacitor/geolocation`,背景追蹤另評估社群外掛
   - 角標 → 社群外掛或本機通知附帶
3. 資料層可留在 IndexedDB(WKWebView 內同樣可用),或換 `@capacitor-community/sqlite` 取得更大容量與更穩定的持久化。Repository 介面不變,同步層與 Worker 完全不用改。
4. Google 登入在原生殼內改走系統瀏覽器(Capacitor 的 Browser 外掛)以符合 Google 對內嵌 WebView 的限制;Passkey 在 WKWebView 內可用。

### 11.3 上架前要準備的非技術項目

隱私權政策網頁、App Store 截圖與文案、醫療免責聲明(App 內與商店頁都要)、若含「走失協尋」等第三方資料需確認授權條款、若含 AI 功能需標示。

### 11.4 上架後才有意義的功能

家庭內角色與負責人、公開註冊、Google 行事曆雙向同步、AI 四項功能、走失協尋資料串接、App 鎖(開啟即要求 Face ID)。留到有外部使用者以後再決定要不要做。

---

## 12. 開發流程與工具

- **版本控制**:main 為可部署分支;功能在短分支開發,合回 main 前在手機預覽網址試過。SourceTree 開啟即可,不需要額外設定。
- **提交訊息**:英文,慣例式前綴(feat / fix / chore)。
- **測試**:`domain/` 下每個純函式都有 Vitest;`occurrencesOn`、ICS 產生、備份匯入驗證、同步合併規則(last-writer-wins、`occurrenceKey` 去重)是四個必測點。Worker 端以 Vitest 加 Cloudflare 的 Workers 測試環境跑 API 測試。Playwright 以 iPhone 視窗尺寸跑「新增紀錄」「打勾待辦」「匯出備份」「兩個客戶端同步」四條流程。
- **檢查指令**:`npm run typecheck`、`npm run test`、`npm run build`,三者過了才 push。`server/` 與前端共用一個 repo、一份 `package.json`,型別(同步 payload、API 回應)放 `shared/` 給兩邊 import。
- **Claude Code**:專案根目錄建 `CLAUDE.md`,寫明技術棧、目錄約定、三個檢查指令、「UI 不直接碰 Dexie」原則。此專案已從工作週報排除,不需額外處理。
- **原型**:v2 提到的網頁原型若還在,可拿來對照 UI,但不建議直接沿用程式碼;本版目錄與資料層是新的。

---

## 13. 風險清單

| 風險 | 影響 | 對策 |
|---|---|---|
| 從主畫面刪除 icon 會刪光資料 | 高 | 首頁備份提醒;備份做成系統待辦;文件與 App 內都寫清楚 |
| iOS 行事曆匯入同 UID 是否覆蓋,行為未查證 | 中 | M2 第一件事先實測;若不覆蓋,改為「刪掉專用行事曆再匯入」的操作說明 |
| 照片累積撐爆配額 | 中 | 壓縮到長邊 1600px;設定頁顯示已用容量;備份後可選「清除 6 個月前照片」 |
| iOS 版本更新改變 PWA 行為 | 中 | 每次 iOS 大版本後跑一次 Playwright 三流程;不用實驗性 API |
| 獨立模式下 `<a download>` bug | 低(已規避) | 全部走 Web Share |
| HEIC 照片 | 低 | iOS 對 `<input type="file">` 會自動轉 JPEG;仍在壓縮步驟統一輸出 JPEG |
| Worker 網址被他人開啟 | 低 | 未登入只看得到登入頁;沒有邀請 token 的 Google 帳號登入後只會看到「需要邀請」 |
| 熱區範例圖授權 | 中(上架時變高) | 只用 CC0 / 公有領域圖或自繪線稿,來源與授權寫在 repo 的 `ATTRIBUTION.md` |
| 多寵物讓每個畫面多一層篩選 | 中 | 「目前寵物」集中存在 settings,所有查詢經 Repository 帶 petId;報告與記帳才提供「全部」 |
| 一人專案動力中斷 | 高 | 每期都可單獨使用;M0 到 M1 之間不要超過一個月 |
| iOS 主畫面 Web App 內 Google 重導向登入回不來 | 高 | M3 第一週實測;若失敗,改為「在登入頁提示先於 Safari 登入取得一次性連結碼再回 App 輸入」或退回 Email 驗證碼(需網域) |
| 主畫面 Web App 內 Passkey 不可用 | 中 | Passkey 只是 Google 登入之上的便利層;不可用就只有 Google 登入,功能不減 |
| 免費額度由所有家庭共用 | 中 | 邀請制;每家庭照片配額(預設 1 GB);設定頁顯示用量;Worker 記錄每日請求數 |
| 成為朋友的服務提供者 | 中 | 隱私說明頁寫清楚「個人專案、盡力維護、請自行定期匯出備份」;備份功能對每個家庭都可用 |
| Session 或 Passkey 遺失 | 低 | Google 帳號永遠是身分錨點,可重新登入並重新註冊 Passkey |

---

## 14. 已確認的決定(2026-09-17)

原本列為待確認的七項,作者已回覆,結論如下;本文件其他章節已依此更新。

| # | 問題 | 決定 | 影響章節 |
|---|---|---|---|
| 1 | Mac | 只有一台約 15 年前的 MacBook,跑不了 Xcode 26;iPad 不能建置 iOS App。**以 Windows 為主**,Mac 視為後續擴充(雲端 Mac 或另購) | 1.2、11.1 |
| 2 | 部署 | 原回覆「先用 GitHub Pages」,**同日被第 9 項取代**:前後端統一放 Cloudflare | 3.3、7.3、10.1 |
| 3 | 提醒 | 接受行事曆方案;**同時支援 iOS 行事曆與 Google 日曆**,以 `.ics` 匯出達成,不接 Google API | 7.2 |
| 4 | 寵物數 | **多寵物、貓狗通用**,第一版即支援切換與物種欄位 | 1.2、5.2、5.4、6.1、6.3、9 M1 |
| 5 | 熱區照片 | 先用可再散布授權的範例圖(狗、貓各一組),使用者可逐視角上傳自家寵物照片取代並微調熱區 | 6.1、9 M5、13 |
| 6 | 搔癢量表文字 | M1 用三段粗分並標示「非醫療建議」,待獸醫用詞再換 | 9 M1 |
| 7 | 名稱 | 專案與 repo 名稱 `pet-health`;App 顯示名稱暫定「寵物健康記錄」 | 全文 |
| 8 | 家庭共用 | 要做,家人各自手機記錄同一份資料;iCloud 幫不上 PWA,改為自有後端同步 | 1、16 |
| 9 | 前後端放哪 | **Cloudflare 全家桶**:Workers(前端靜態檔 + API)、D1、R2;Supabase 無法放前端,故不採用。GitHub Pages 方案作廢,repo 改回私有 | 3.3、10.1、16 |
| 10 | 登入 | **Google 登入**為身分錨點,加 **Passkey(Face ID)**為便利層;不寄信、不存密碼 | 16.4 |
| 11 | 分享給朋友 | **邀請制家庭**:邀請連結建立新家庭或加入既有家庭;不開放公開註冊;家庭內同權 | 16.5 |

---

## 15. 附錄 A:v2 功能對照表
16. 帳號、家庭與同步(Cloudflare 全家桶)

| v2 章節 | 功能 | v3 處置 | 期別 |
|---|---|---|---|
| 一 | 5-Tab(首頁/日曆/地圖/記帳/更多) | 保留,地圖 Tab 改為報告 Tab | M0 |
| 二 | 寵物基本資料全部欄位 | 保留 | M1 |
| 三 | 搔癢 1 到 10 分 | 保留,說明文字先粗分 | M1 |
| 三 | 部位跨視角同步、熱區圖 | 概念保留;M1 用清單勾選,熱區圖延後 | M1 / M5 |
| 四 | 獸醫報告五區塊、長圖分享、免責文字 | 保留 | M4 |
| 五 | 紀錄類型註冊表(五大類) | 保留並補完 payload 定義 | M1 / M4 |
| 五 | 快速記錄可自選 | 保留 | M1 |
| 六 | 出去玩活動類型 | 保留(無 GPS 版) | M1 |
| 六 | GPS 追蹤、路線標記玩具與朋友 | 前景 GPS 保留,標記玩具與朋友移除(改為 note) | M5 |
| 六 | 自動打包清單(子階層待辦) | 保留 | M5 |
| 七 | 玩具箱、清洗提醒、封存 | 保留 | M5 |
| 八 | 庫存與採購提醒 | 保留 | M5 |
| 九 | 通用提醒引擎、五種頻率、可編輯 | 保留 | M2 |
| 九 | 今日待辦、打勾寫入時間軸 | 保留 | M2 |
| 九 | 負責人(家庭成員) | 家庭成員本身在 M3 實作;「負責人」指派移除,上架後再議 | M3 / 上架後 |
| 九 | 出去玩三段式按鈕 | 保留 | M5 |
| 十 | 地圖類別篩選、自訂地標 | 縮減為地點收藏,放在「更多」 | M5 |
| 十 | 走失協尋政府資料 | 移除,上架後再議 | 上架後 |
| 十一 | 記帳 Tab | 保留 | M4 |
| 十二 | 洗澡洗劑欄位 | 納入 bath payload | M4 |
| 十二 | Google 行事曆同步 | 改為 ICS 匯出(iOS 與 Google 皆可),不接 API | M2 |
| 十二 | 多人完成狀態同步 | 保留:待辦打勾經同步層即為多人同步,`occurrenceKey` 去重 | M3 |
| 十三 | AI 功能四項 | 移除(內容已隨 v1 遺失) | 上架後 |
| — | 多寵物切換、物種(貓狗) | **新增** | M1 |
| — | 備份與還原 | **新增** | M1 |
| — | 登入(Google + Passkey)、邀請制家庭、雲端同步 | **新增** | M3 |
| — | 提醒送達策略(行事曆 / 推播) | **新增** | M2 / M6 |
| — | PWA 安裝與更新流程 | **新增** | M0 |

---

## 16. 帳號、家庭與同步(Cloudflare 全家桶)

### 16.1 決策摘要

- 前端靜態檔與後端 API 放在**同一個 Cloudflare Worker**;資料庫用 D1,照片用 R2。一個帳號、一次部署、免費、不綁卡、沒有閒置暫停。
- 登入只有兩種:**Google 登入**(身分錨點,每個使用者必有)與 **Passkey**(綁在已登入帳號上的便利層,iPhone 用 Face ID)。不寄信、不存密碼、沒有忘記密碼流程。
- 使用者屬於**一個家庭**;家庭是資料的邊界。家庭內成員同權,沒有角色。
- 只能經**邀請連結**進入:建立新家庭,或加入邀請者的家庭。沒有公開註冊。
- 客戶端**離線優先**:本機 Dexie 是主要資料庫,伺服器是同步儲存。

免費額度(2026-09-17 查證):Workers 每天 10 萬次請求、每次 10 ms CPU;D1 5 GB、每天 500 萬次讀、10 萬次寫;R2 10 GB、每月 100 萬次寫入、1000 萬次讀取、流量免費;Cron Trigger 每帳號 5 個。

### 16.2 伺服器端結構

```
server/
  index.ts          Hono app;/api/* 路由,其餘交給 Static Assets
  auth/             google.ts(OAuth 授權碼流程)、passkey.ts(WebAuthn)、session.ts
  households/       建立、邀請、加入、成員、離開、刪除
  sync/             push.ts、pull.ts、merge.ts(純函式,可測)
  photos/           put、get(驗 session 與家庭後讀 R2)
  push/             (M6)subscribe、cron
  migrations/       0001_init.sql …
shared/             前後端共用型別:SyncRow、PushRequest、PullResponse、ApiError
```

所有 `/api/*` 路由先經 `requireSession` 中介層,取出 `userId` 與 `householdId`;之後每一句 SQL 都帶 `household_id = ?`。沒有家庭的使用者只能呼叫「建立家庭」與「用邀請加入」兩支 API。

### 16.3 伺服器資料表(D1)

| 表 | 主要欄位 | 說明 |
|---|---|---|
| users | id, google_sub(unique), email, display_name, household_id?, created_at | `google_sub` 是 Google 給的穩定使用者識別;`household_id` 為空代表尚未加入家庭 |
| households | id, name, photo_bytes_used, photo_quota_bytes(預設 1 GB), created_at | |
| members | household_id, user_id, joined_at | 主鍵 (household_id, user_id) |
| invites | token(unique), household_id?, created_by, expires_at, used_by?, used_at | `household_id` 有值 = 邀請加入該家庭;為空 = 邀請對方建立自己的家庭。7 天有效、一次性 |
| sessions | id, user_id, expires_at, created_at, last_seen_at | 登出所有裝置時整批刪除(不做列出與個別撤銷) |
| passkeys | credential_id(unique), user_id, public_key, counter, transports, label, created_at, last_used_at | 一個使用者可有多個 Passkey(多台裝置) |
| webauthn_challenges | id, challenge, user_id, expires_at | 5 分鐘到期,驗證時即刪 |
| sync_rows | household_id, table_name, id, rev, updated_at, deleted_at?, data(JSON) | **所有客戶端資料的通用儲存**;主鍵 (household_id, table_name, id);索引 (household_id, rev) |
| sync_unique | household_id, key, table_name, id | 伺服器端唯一鍵(目前只有 records 的 `occurrenceKey`),用來去重 |
| push_subscriptions | user_id, endpoint(unique), p256dh, auth, created_at | M6 |

伺服器不解讀 `data` 的內容,所以新增紀錄型別、改 payload 都不用動後端;只有客戶端的 zod schema 要改。

**M3-A 實際建表**(`worker/migrations/0001_init.sql`)與上表的差異:

- 不建 `members` 表:一人一家庭,以 `users.household_id` + `users.joined_at` 取代。
- `households` 加 `last_rev`(家庭內 `rev` 計數)與 `ics_token`(固定訂閱網址代碼,unique,第 7.2 章);`push_subscriptions` 等到 M6 再加 migration;`passkeys`、`webauthn_challenges` 於 M3-C 的 `0004_passkeys.sql` 建立。
- `invites` 加 `revoked_at`(撤銷時間)。`household_id` 為空的邀請(建立新家庭)以 `created_by` 歸屬:列出、撤銷邀請與刪除家庭時以 `household_id = ? OR (household_id IS NULL AND created_by = ?)` 限定範圍。
- **M3-B(`0002_photos.sql`)**:`photos`(household_id, id, byte_size, width, height, created_at, uploaded_at, deleted_at?;主鍵 (household_id, id))存照片 metadata 與配額;bytes 在 Workers KV(key `photo/<household_id>/<id>`)。`households` 不加 `photo_bytes_used`,用量以 `SUM(byte_size)` 即時算。

### 16.4 登入

**Google 登入(授權碼流程)**

1. 前端導向 `/api/auth/google/start`,Worker 產生 `state`(存在短效 cookie)並重導向到 Google 授權頁。
2. Google 回呼 `/api/auth/google/callback?code=&state=`,Worker 驗 `state`,以 client secret 換 token,把 ID token 的 payload 以 UTF-8 解 base64url,驗 `aud`、`iss`、`exp`,取出 `sub`、`email`、`name`。**不驗簽章**,前提是 ID token 由 Worker 經 TLS 直接向 Google 的 token 端點取得;這個省略只適用於伺服器直取,日後原生 App 送來的 ID token 必須以 JWKS 驗簽。回呼任何一步失敗(state 不符、換 token 失敗、payload 不合格)都重導向 `/more/account?login=error`。
3. 以 `google_sub` 找或建 users 列;建 sessions 列;回一個 `HttpOnly; Secure; SameSite=Lax` 的 session cookie,30 天,有使用即延長。
4. 重導向回 `state` cookie 帶的回程路徑(預設 `/`)並加 `?login=ok`;若使用者尚無家庭,帳號頁顯示「建立我的家庭」與「我有邀請連結」。

Google Cloud 端只需建一個 OAuth Client(Web 類型),填入 Worker 網址的 callback,免費、不綁卡。Client secret 放 Worker secret。

**Passkey(WebAuthn)**

- 只能在**已登入**狀態下註冊:「更多 → 帳號 → 用 Face ID 登入這台裝置」。前端呼叫 `navigator.credentials.create`,Worker 驗證後存 passkeys 列。
- 登入頁多一顆「用 Face ID 登入」:前端 `navigator.credentials.get`(discoverable credential,不用先輸入 Email),Worker 驗簽章與 counter 後發 session。
- RP ID 綁 Worker 網域;換網域時所有 Passkey 失效,需重新註冊(Google 登入不受影響)。
- 伺服器端驗證採 `@simplewebauthn/server` 14.0.3(Worker)與 `@simplewebauthn/browser` 14.0.0(客戶端),不需要 `nodejs_compat`;實測 `register/verify` CPU 最大 10 ms、`auth/passkey/verify` 最大 7 ms(桌面 Chrome),iPhone 登入驗證一次 12 ms,outcome 全為 ok、無 `exceededCpu`(G2)。
- challenge 存 D1 `webauthn_challenges`,id 放 `wa_challenge` cookie,單次使用。
- Passkey 遺失不影響帳號:Google 登入後刪掉舊 Passkey、註冊新的。

**Session**

- session id 為 32 bytes 隨機值,cookie 只存 id;伺服器查 sessions 表。
- 每次請求更新 `last_seen_at`;超過 30 天未用即失效。
- 「登出所有裝置」刪除該使用者所有 sessions 列(M3-C,`POST /api/auth/logout-all`,包含這一台);M3-A 只有「登出這台裝置」(`POST /api/auth/logout`),登出過程中的 401 不顯示「登入已過期」提示。
- 刪除帳號 `DELETE /api/me`:刪除使用者的 Passkey、session、邀請與 `users` 列;最後一名成員時一併刪除家庭。

### 16.5 邀請制家庭

**首次登入流程**

```
Google 登入成功
  └─ users.household_id 為空?
       ├─ 否 → 進 App
       └─ 是 → 「輸入邀請連結」畫面
              ├─ 邀請 token 帶 household_id → 加入該家庭
              └─ 邀請 token 不帶 household_id → 建立自己的家庭(填家庭名稱)
```

**邀請連結**

- 家庭成員在「更多 → 家庭與成員」產生:選「邀請加入我的家庭」或「邀請對方建立新家庭」。
- 連結格式 `https://<worker 網址>/join/<token>`,token 為 32 bytes 隨機值,7 天有效、一次性、可撤銷。
- 對方開連結:未登入 → 先 Google 登入,登入後 token 仍保存在 sessionStorage 續走;已登入且已有家庭 → 提示「你已在某家庭,需先離開才能加入」。
- 邀請者可在成員列表看到「待接受的邀請」與撤銷。
- 建立家庭:只有 `ADMIN_EMAILS`(Worker secret,逗號分隔)名單內的人能直接 `POST /api/households`;其他人須經『建立新家庭』邀請。整個值為 `*` 時不限制。

**成員管理**

- 成員列表顯示名稱、Email、加入日期;任何成員可產生邀請、可離開家庭。
- 不做「移除他人」:家庭成員本來就是家人或朋友,需要移除時請對方自行離開;若日後需要,再加「建立者可移除成員」。
- 最後一名成員離開時,提示改為「刪除家庭」(第 8.4 章)。

### 16.6 同步協定

**客戶端**

- `pets`、`records`、`schedules` 的列多 `dirty: 0 | 1` 與選填的 `rev`(Dexie v5,`dirty` 有索引)。Repository 的每次寫入把該列 `dirty = 1`、`updatedAt = now`。`settings` 與 `photos` 不同步;同步用的 settings 鍵(`SYNC_SETTING_KEYS`)不進備份。
- `settings.syncCursor` 存最後拉取到的 `rev`。
- 觸發時機:App 開啟、任何寫入後 3 秒(debounce)、`online` 事件、每 5 分鐘(App 在前景時)。
- 順序固定:先 push 再 pull。push 迴圈每輪取最多 500 筆 dirty 列送出,直到沒有 dirty 列為止;若某輪沒有任何列被接受、待上傳數也沒有減少就停止(避免同一批列空轉),最多 20 輪。pull 迴圈拉到 `done` 為止。

**push:`POST /api/sync/push`**

- 請求:`{ rows: SyncRow[] }`,每列 `{ table, id, updatedAt, deletedAt, data }`,一次最多 500 列;照片的 blob 不走這裡(見下)。
- 請求以 zod 驗證,`updatedAt`、`deletedAt` 必須是 ISO 日期時間(`z.iso.datetime()`)。
- 伺服器對每列:若伺服器上沒有,或請求的 `updatedAt` 較新 → 寫入並指派新 `rev`(家庭內遞增計數,存在 households 表的 `last_rev` 欄位,以單一 D1 batch 交易更新);`updatedAt` 相同 → 視為已同步,回既有 `rev`(算進 accepted),不寫;若伺服器較新 → 回傳伺服器版本,客戶端以之覆蓋本機。這就是 last-writer-wins,以 `updatedAt` 判定。
- `records` 若帶 `occurrenceKey`:先查 `sync_unique`;已有不同 id 的列 → 回傳「已存在,請改用此 id」,客戶端刪除本機那筆、指向既有筆。這保證兩人同時打勾同一待辦只留一筆。
- 回應:`{ accepted: [{table,id,rev}], replaced: SyncRow[], deduped: [{table, localId, serverId}] }`。客戶端把 accepted 的列 `dirty = 0`、填 `rev`(只在該列 `updatedAt` 仍等於送出時的值才清,飛行中又改過的列下次再推)。
- 同一家庭兩個 push 同時進來的競態(M3-A 的已知限制)已在 M3-B 以 `push_nonce` 樂觀鎖修掉:較晚 commit 的批次整批 no-op 後重讀重跑。

**pull:`GET /api/sync/pull?since=<rev>&limit=500`**

- 回傳該家庭 `rev > since` 的列(含 `deletedAt` 有值的列),依 `rev` 排序,附 `nextCursor`;客戶端逐頁拉到沒有為止。
- 客戶端套用規則:本機該列不 dirty → 直接覆蓋;本機 dirty 且本機 `updatedAt` 較新 → 保留本機(下次 push 會贏);否則覆蓋並清 dirty。
- `deletedAt` 有值 → 本機也標記 `deletedAt`(不物理刪除),UI 即消失。

**照片(M3-B)**

- 照片列不走 `sync_rows`;`records.photoIds` / `pets.photoId` 隨文字列同步就是引用關係。blob 走 `PUT /api/photos/:id`(body 為 JPEG,伺服器上限 400 KB,客戶端壓到 300 KB;寬高與 createdAt 走 `x-photo-*` header)與 `GET /api/photos/:id`。
- 上傳:本機 `photos.dirty = 1`(Dexie v6),同步引擎在 push 文字列之前逐張上傳,只傳被寵物或 live 紀錄引用的照片(表單還開著時的照片等紀錄存檔後才傳);配額滿(413)停止照片上傳但文字照常;配額滿與 KV 每日上限(503)都退避 10 分鐘。
- 下載:縮圖或頭像出現在畫面而本機沒有 blob 時才下載(`src/sync/photoDownloader.ts`,併發 4、失敗 60 秒內不重試),下載後存進本機 `photos` 表當快取;不預先下載、只有一種尺寸。
- 清理:每日 Cron(`worker/photos/sweep.ts`)把上傳超過 24 小時且沒有任何 live 列引用的照片標 `deleted_at`;標記滿七天才刪 KV 與列(每天最多 200 張)。標記後才 push 上來、引用這張照片的紀錄會讓它復活(`deleted_at` 清回 NULL)。刪除家庭時全部標記,七天後清掉。

**首次上傳與加入家庭**

- M3 上線時本機已有 M1、M2 的資料:登入並建立家庭後,同步層把所有列標 dirty 整批 push。
- 加入既有家庭時,若本機有資料,提示「本機資料會併入這個家庭」或「先清空本機」,由使用者選;預設併入(寵物會多出來,可再封存)。
- 「清空本機資料」(帳號頁,未登入也可用)清掉 `pets`、`records`、`photos`、`schedules` 與 settings(只保留 `account`);已登入時清空後立即重新同步,資料從伺服器拉回。

**衝突的實際情境**

| 情境 | 結果 |
|---|---|
| 兩人各記一筆不同紀錄 | 兩筆都在,無衝突 |
| 兩人同時打勾同一待辦 | `occurrenceKey` 去重,只留一筆 |
| 兩人同時改同一隻寵物的體重欄 | 較晚儲存的贏,另一方下次 pull 看到 |
| 一人刪、一人改同一筆 | 以 `updatedAt` 判定;刪除也更新 `updatedAt`,所以較晚的動作贏 |
| 離線三天記錄 20 筆 | 恢復連線後 push,全部接受(伺服器上沒有這些 id) |

### 16.7 配額與濫用防護

- 邀請制是第一道門;邀請 token 7 天一次性。
- 照片存 Workers KV(免費 1 GB / 帳號,不綁卡);每家庭配額常數 300 MB(`PHOTO_QUOTA_BYTES`),家庭頁顯示用量;換 R2 後調回 1 GB。文字資料不設上限(D1 5 GB 對紀錄而言極大)。
- `/api/auth/*` 與 `/api/invites/*` 以 Workers Rate Limiting 綁定 `AUTH_LIMITER` 限制每 IP 每 60 秒 20 次(每機房各自計數,非精確;實測偏寬容,60 次同時請求仍有 54 次通過)。
- Worker 以 `console.log` 記錄每日請求數,超過免費額度 8 成時在你自己的 App 首頁顯示提示(只有建立第一個家庭的帳號看得到)。

### 16.8 隱私說明頁

App 內「更多 → 關於與隱私」一頁,邀請連結頁也連過去,內容用白話寫:

- 這是個人專案,由 [你的名字] 維護,盡力但不保證永遠可用。
- 資料存在哪(Cloudflare,亞太節點)、誰看得到(只有同一家庭的成員與維護者本人在除錯時)、用什麼登入(Google,只取 Email 與名稱)。
- 怎麼把資料帶走(備份匯出)、怎麼刪除(離開家庭 / 刪除家庭 / 刪除帳號)。
- 建議每個家庭定期匯出備份。

### 16.9 M3 第一週實測清單

結果會決定後續是否調整登入方案,所以放在最前面:

1. iOS 主畫面 Web App 內按「Google 登入」→ 跳到 Google → 登入 → 能否回到主畫面 App 且 cookie 有效。
2. 主畫面 Web App 內 Passkey 註冊(`navigator.credentials.create`)與 Face ID 登入是否可用;Safari 分頁內與主畫面內各測一次。(M3-C 實測:G4 通過,主畫面 App 內從零註冊與登入都成功;G5 通過,Safari 可用的 Passkey 在主畫面可用;G3 iPhone Safari 登入通過,Safari 分頁內從零註冊未實測。)
3. WebAuthn 驗證套件在 `wrangler dev` 與正式 Worker 上是否可用。(M3-C 實測:G2 通過,`@simplewebauthn/server` 在正式 Worker 可用,CPU 最大 10 ms,無 `exceededCpu`。)
4. R2 經 Worker 回傳 300 KB 照片的延遲是否可接受(目標 1 秒內)。
5. D1 單一 batch 寫入 500 列是否在 10 ms CPU 內完成;不行就把 push 上限降到 100 列。
