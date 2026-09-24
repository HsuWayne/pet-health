# pet-health

寵物健康記錄 PWA。規劃文件:`docs/specs/狗狗健康記錄App-規劃文件-v3.md`;設計規範:`design-system/pet-health/MASTER.md`;實作計畫:`docs/superpowers/plans/`。

## 指令
- `npm run dev` 開發;`npm run typecheck`、`npm run test`、`npm run build` 三者過了才 commit;`npm run test:e2e` 跑 Playwright(會先 build);`npm run deploy` 部署到 Cloudflare Workers。

## 技術棧
Vite 8、React 19、TypeScript 5、Tailwind v4(`@theme` token 在 `src/styles/tokens.css` 與 `src/index.css`)、shadcn/ui、React Router 8(`react-router`,沒有 `react-router-dom`;`RouterProvider` 從 `react-router/dom` 匯入)、Dexie 4、vite-plugin-pwa、Vitest 5 + fake-indexeddb、Playwright。

## 規則
- 介面文字繁體中文;程式碼、註解、commit 英文。不做 i18n。
- UI 不直接 import `@/data/db`;只經 `@/data/repos/*`。
- 所有計算邏輯放 `src/domain/`(純函式,有單元測試)。
- 平台相關(分享、拍照、定位、standalone 偵測)放 `src/platform/`。
- 圖示只用 lucide-react;顏色只用 token,不寫裸 hex。
- 觸控目標 ≥ 44px;375px 寬不可有水平捲動;底部內容要避開 Tab 列與 safe area。
- 檔案匯出走 Web Share,不用 `<a download>`。
- 紀錄型別是註冊表(`src/record-types/`),新增型別只新增檔案並在 `index.ts` 註冊。
- 紀錄表單一律 react-hook-form + zodResolver;表單值形狀固定 `{ occurredAt, endedAt?, note?, payload }`,`datetime-local` 字串到存檔時才轉 ISO(`src/domain/time.ts`)。
- 可選欄位沒有值時省略屬性或設 `undefined`,不存 `null`(唯一索引 `occurrenceKey` 依賴這點)。
- 備份格式與驗證在 `src/domain/backup/`,任何資料表欄位變動要同步改 `schema.ts` 並加一個 Dexie `version()`。
- 待辦不落地:排程用 `src/domain/schedule/occurrences.ts` 展開,`src/domain/todo/buildTodos.ts` 組成清單;打勾狀態只看 `records.occurrenceKey`,UI 一律經 `src/hooks/useTodos`。
- IndexedDB 不能用 boolean 當索引(`schedules.active` 在 JS 端過濾);ICS 產生器在 `src/domain/ics/`,不加相依。
- Worker 程式在 `worker/index.ts`(目前只有 `/ics` 回聲路由,其餘交給 Static Assets);Worker 只能以相對路徑引用 `src/domain/` 的純函式。行事曆走 `webcal://` 訂閱(`src/domain/ics/subscription.ts`),不走分享面板。
