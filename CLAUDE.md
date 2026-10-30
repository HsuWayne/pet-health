# pet-health

寵物健康記錄 PWA。規劃文件:`docs/specs/狗狗健康記錄App-規劃文件-v3.md`;設計規範:`design-system/pet-health/MASTER.md`;實作計畫:`docs/superpowers/plans/`。

## 指令
- `npm run dev` 開發:先套本機 D1 migration,再同時起 Vite 與 `wrangler dev`(port 8787,Vite 把 `/api`、`/ics` 轉過去;需 `.dev.vars`,範本 `.dev.vars.example`)。
- `npm run typecheck`(前端與 `tsconfig.worker.json` 兩個 tsc 專案)、`npm run test`、`npm run build` 三者過了才 commit;`npm run test:e2e` 跑 Playwright(會先 build;preview 沒有 Worker,`/api/*` 不可用)。
- `npm run deploy`:build 後先套 remote D1 migration,再部署到 Cloudflare Workers。

## 技術棧
Vite 8、React 19、TypeScript 5、Tailwind v4(`@theme` token 在 `src/styles/tokens.css` 與 `src/index.css`)、shadcn/ui、React Router 8(`react-router`,沒有 `react-router-dom`;`RouterProvider` 從 `react-router/dom` 匯入)、Dexie 4、vite-plugin-pwa、Vitest 5 + fake-indexeddb、Playwright;Worker 端 Hono + Cloudflare D1,測試用 Miniflare 當函式庫在 vitest 內跑(不用 `@cloudflare/vitest-pool-workers`)。

## 規則
- 介面文字繁體中文;程式碼、註解、commit 英文。不做 i18n。
- UI 不直接 import `@/data/db`;只經 `@/data/repos/*`。
- 所有計算邏輯放 `src/domain/`(純函式,有單元測試)。
- 平台相關(分享、拍照、定位、standalone 偵測)放 `src/platform/`。
- 圖示只用 lucide-react;顏色只用 token,不寫裸 hex。
- 觸控目標 ≥ 44px;375px 寬不可有水平捲動;底部內容要避開 Tab 列與 safe area。
- 檔案匯出走 Web Share,不用 `<a download>`。
- 紀錄型別是註冊表(`src/record-types/`),新增型別只新增檔案並在 `index.ts` 註冊。型別的 `suggestSchedule` 會讓 `RecordSheet` 在手動存檔後提示建立提醒。
- 紀錄表單文字欄位的「以前記過的」建議一律用 `src/components/form/RecentValues.tsx`(資料經 `src/hooks/useRecentValues`,去重在 `src/domain/recentValues.ts`);給 `petId` 只看一隻,不給則跨全部寵物。
- 紀錄表單一律 react-hook-form + zodResolver;表單值形狀固定 `{ occurredAt, endedAt?, note?, payload }`,`datetime-local` 字串到存檔時才轉 ISO(`src/domain/time.ts`)。
- 可選欄位沒有值時省略屬性或設 `undefined`,不存 `null`(唯一索引 `occurrenceKey` 依賴這點)。
- 備份格式與驗證在 `src/domain/backup/`,任何資料表欄位變動要同步改 `schema.ts` 並加一個 Dexie `version()`。
- 待辦不落地:排程用 `src/domain/schedule/occurrences.ts` 展開,`src/domain/todo/buildTodos.ts` 組成清單;打勾狀態只看 `records.occurrenceKey`,UI 一律經 `src/hooks/useTodos`。排程沒有「每年」規則種類:每 N 月與每年都是 `monthly` 加 `everyMonths`,表單的每 N 週存成 `interval`。
- 支出不另開資料表:`src/domain/expense/` 的 `toExpenseRows` 把 `expense` 紀錄與有費用的 `vet_visit` 轉成支出列(看診費用不另建紀錄),UI 一律經 `src/hooks/useExpenses`;分類代碼在 `src/domain/expense/categories.ts`。
- 報告:計算在 `src/domain/report/`(`buildReport` 彙整九個區塊、`chart.ts` 算圖表座標),UI 一律經 `src/hooks/useReport`;區塊的標題、摘要與內容由 `src/components/report/sections.tsx` 的 `reportSections` 產生,報告頁與長圖版面共用。圖表是自製 SVG,不加圖表套件;`html-to-image` 只在 `src/platform/exportImage.ts`,它不會帶入 SVG 子元素的樣式,由 `nodeToPngFile` 先把計算後的顏色與字級寫成 inline。
- IndexedDB 不能用 boolean 當索引(`schedules.active` 在 JS 端過濾);ICS 產生器在 `src/domain/ics/`,不加相依。
- Worker 在 `worker/`,Hono 路由;入口 `worker/index.ts`,路由在 `worker/app.ts`:`/api/*`、`/ics/<家庭代碼>`(D1 即時產生)與未登入用的 `/ics?d=` 回聲,其餘交給 Static Assets;service worker 的 `navigateFallbackDenylist` 排除 `/api/` 與 `/ics`,新增伺服器路由要一併排除。Worker 只能以相對路徑引用 `src/domain/` 的純函式。行事曆走 `webcal://` 訂閱(`src/domain/ics/subscription.ts`),不走分享面板。
- Worker API:`/api/*` 預設先過 `requireSession`(同步與家庭 API 再加 `requireHousehold`);只有 `/api/health`、`/api/auth/google/*`、`/api/auth/passkey/*`、`GET /api/invites/:token` 公開。讀寫家庭資料(`sync_rows`、`sync_unique`、成員、邀請)的 SQL 一律以 session 的 `household_id` 限定範圍;無家庭的邀請以 `household_id = ? OR (household_id IS NULL AND created_by = ?)`;D1 `IN` 查詢用 `chunkIn`。測試用 `worker/test/harness.ts` 的 Miniflare D1。`/api/auth/*` 與 `/api/invites/*` 先過 `authRateLimit`(`AUTH_LIMITER` 綁定)。
- 同步:`pets`/`records`/`schedules` 每列有 `dirty`/`rev`,repo 每次寫入設 `dirty: 1`;判定規則在 `src/domain/sync/merge.ts` 與 `worker/sync/merge.ts`;引擎在 `src/sync/engine.ts`;UI 讀狀態只經 `useAccount`/`useSyncStatus`;動作呼叫 `accountStore`(`src/sync/account.ts`)或 `syncEngine.syncNow()`;所有 API 呼叫走 `src/data/api.ts`。`syncHouseholdId` 記錄這台裝置同步過的家庭;不同時引擎停在 `householdChanged`,由帳號頁選擇併入或清空。
- 帳號:WebAuthn 瀏覽器 API 只在 `src/platform/passkey.ts`(`@simplewebauthn/browser` 動態 import);Worker 端在 `worker/auth/passkey.ts`,challenge 存 D1 且先刪再驗(單次使用),驗證失敗一律回 `passkey_failed`。公開的登入 challenge 有總量上限 `SIGN_IN_CHALLENGE_MAX`(未過期達上限回 429)。刪家庭的 SQL 只有 `householdTeardown`(`worker/households/model.ts`)一個來源,`DELETE /api/households` 與 `DELETE /api/me` 共用。誰能不經邀請建家庭由 `canCreateHousehold` 判斷(`ADMIN_EMAILS` secret,`*` 為開放);測試 harness 預設 `*`。
- 登入選配:未登入時所有功能照常;`settings` 不同步。
- 照片:blob 不走 `sync_rows`,本機 `photos.dirty` 驅動上傳(引擎 `pushPhotos`),顯示時才下載(`src/sync/photoDownloader.ts`,只由 `usePhotoUrl` 呼叫);照片只經 `photoRepo` 讀寫。Worker 端儲存後端只在 `worker/photos/store.ts` 出現,其他程式碼只用 `PhotoStore` 介面;每日 Cron `sweepPhotos` 清孤兒(每日清理由 `worker/cron.ts` 的 `runDailySweeps` 統一啟動,新增清理項目加在那裡),`DELETE /api/households` 只標記不刪 KV。push 以 `households.last_rev` 樂觀鎖 + 每批 `push_nonce` 當 guard(`readPhase` / `writePhase`),新的寫入語句都要帶同一個 nonce guard。
- 庫存不扣紀錄:剩餘量由 `src/domain/inventory/estimate.ts` 照連結排程(可多條,每日消耗加總)按日推估,UI 經 `useInventory`;入庫 = `inventoryRepo.update(id, restockPatch(...))`,支出由 `RestockDialog` 另建 `expense` 紀錄;刪排程經 `inventoryRepo.unlinkSchedule` 拿掉連結。`inventory` 是同步表(`SYNC_TABLES`)也在備份裡。
- 玩具箱:清洗歷史存在 `toys.cleanings`(不建紀錄型別),到期計算在 `src/domain/toys/cleaning.ts`,UI 經 `useToys`;打勾 / 「今天洗了」經 `toyRepo.markCleaned`。照片參照判定有四處(`src/domain/photoRefs.ts`、`photoRepo` 的 pending / sweep、Worker `worker/photos/sweep.ts` 的 `REFERENCED` SQL、備份 `exportAll`):新增任何有 `photoId` 的表都要四處一起加。
