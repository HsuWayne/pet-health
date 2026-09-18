# M0 骨架與安裝 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做出一個能在 iPhone Safari「加入主畫面」後離線開啟、有五個 Tab 外殼、部署在 Cloudflare Workers 上的 PWA 骨架,並把本機資料庫、測試、設計 token 全部就位,讓 M1 只需要填功能。

**Architecture:** Vite + React 19 + TypeScript 單頁應用,Tailwind v4 以 `@theme` 定義設計 token,shadcn/ui 提供基礎元件;React Router 做五個 Tab 的巢狀路由;Dexie 封裝 IndexedDB,UI 只透過 Repository 介面讀寫;vite-plugin-pwa 產 manifest 與 service worker(`registerType: 'prompt'`);整個 `dist` 由一個 Cloudflare Worker 以 Static Assets 服務(M0 尚無 API)。

**Tech Stack:**(2026-09-17 npm 最新版,計畫以此為準)vite 8.3、@vitejs/plugin-react 6.1、react 19.3、react-router 8.4、typescript 5.x、tailwindcss 4.3 + @tailwindcss/vite 4.3、shadcn(CLI 最新)、lucide-react 1.47、dexie 4.4 + dexie-react-hooks 4.4、vite-plugin-pwa 1.3、vitest 5.0 + fake-indexeddb 6.2、@playwright/test 1.63、wrangler 4.133、@fontsource-variable/nunito-sans 5.3、@fontsource/varela-round 5.3。Node 24.14、npm 11.11(本機已裝)。

**Spec:** `docs/specs/狗狗健康記錄App-規劃文件-v3.md`(第 3.3 技術棧、第 4 章 iOS 能力邊界、第 5 章架構、第 6 章資料模型、第 9 章 M0 驗收、第 10 章部署)。設計規範:`design-system/pet-health/MASTER.md`。

## Global Constraints

- 介面文字一律繁體中文;程式碼、識別字、註解、commit message 一律英文。不做 i18n。
- 只支援 iPhone 直向為主的行動版面;所有畫面在 375px 寬度下不得有水平捲動。
- 觸控目標最小 44×44px,相鄰目標間距至少 8px(全寬分段式 Tab 列除外:每格已遠大於 44px 寬,依 iOS HIG 連續排列)。
- 圖示只用 lucide-react,不用 emoji 當圖示。
- 色彩只用 `src/styles/tokens.css` 內以 `@theme` 定義的 token,元件內不得出現裸 hex。
- 文字對比:主要文字對背景 ≥ 4.5:1,次要文字 ≥ 3:1。
- UI 不直接 import Dexie 的 `db`;一律經 `src/data/repos/*` 的 Repository。
- 所有「算」的邏輯放 `src/domain/`,純函式,不碰 DOM 也不碰資料庫。
- 主鍵一律 `crypto.randomUUID()`;時間存 ISO 8601 字串(含時區偏移),用 `new Date().toISOString()` 以外的方式需先經 `src/domain/time.ts`。
- 檢查指令:`npm run typecheck`、`npm run test`、`npm run build`,三者過了才 commit。
- 檔案匯出一律走 Web Share(`navigator.share`),不用 `<a download>`(iOS 主畫面模式已知 bug)。
- 一律 `display: standalone`;manifest 的 `scope` 與 `start_url` 為 `/`。
- 尊重 `prefers-reduced-motion`;所有過場 150–300ms。
- 本期只做淺色主題;`color-scheme: light` 明確宣告,避免 iOS 深色模式自動反轉表單控制項。

---

## 設計方向(依 ui-ux-pro-max 設計系統與四張 Pinterest 參考圖整合)

四張參考圖(Obe 狗狗健康、Pet.me 寵物照護、Canine 遛狗社群、HomiPet 貓咪照護)的共同語言:

- **暖奶油底色 + 橘色主色**,白色大圓角卡片浮在上面,陰影極淡。
- **寵物頭像優先**:首頁頂部是寵物照片或大頭像,列表項目帶圓形頭像。
- **週曆列**:一排 7 個日期圓點,今天以實心橘圓標示。
- **待辦是帶頭像的 checkbox 列**;統計是「大數字 + 小單位 + 說明」的 stat tile。
- **膠囊式分段控制**(日 / 週 / 月、狗 / 貓)與膠囊主按鈕。
- 事件類型用**彩色小方塊 / 圓點**區分(Canine 的藍 / 紫 / 綠日期徽章)。

取 Pet.me 的沉穩奶油色為基調(不取 HomiPet 的高飽和黃),取 Obe 的數字優先 stat tile,取 Canine 的類別色徽章。

### Token 定義(寫進 `src/styles/tokens.css`,Tailwind v4 `@theme`)

| Token | 值 | 用途 |
|---|---|---|
| `--color-background` | `#FFF7ED` | 頁面底色(奶油) |
| `--color-card` | `#FFFFFF` | 卡片 |
| `--color-foreground` | `#1C1917` | 主要文字(對奶油底 15.6:1) |
| `--color-muted-foreground` | `#78716C` | 次要文字(對白 4.7:1、對奶油 4.5:1) |
| `--color-muted` | `#F5F0E8` | 分段控制底、輸入框底 |
| `--color-border` | `#FED7AA` | 卡片邊線(極淡)、分隔線 |
| `--color-primary` | `#F97316` | 主色:今天圓點、FAB、主按鈕底 |
| `--color-primary-foreground` | `#431407` | 主按鈕上的文字(對主色 8.2:1;白字只有 2.9:1,不用) |
| `--color-primary-soft` | `#FFEDD5` | 主色淡底(選中狀態、標籤) |
| `--color-destructive` | `#DC2626` | 刪除 |
| `--color-ring` | `#F97316` | focus ring |
| `--color-cat-feeding` | `#D97706` | 餵養類(amber-600) |
| `--color-cat-grooming` | `#0284C7` | 清潔美容類(sky-600) |
| `--color-cat-medical` | `#E11D48` | 醫療類(rose-600) |
| `--color-cat-health` | `#059669` | 健康觀察類(emerald-600) |
| `--color-cat-activity` | `#7C3AED` | 活動與其他類(violet-600) |
| `--font-sans` | `"Nunito Sans Variable", -apple-system, "PingFang TC", "Noto Sans TC", system-ui, sans-serif` | 內文與數字;中文由系統字型(iOS 為 PingFang TC)承接 |
| `--font-heading` | `"Varela Round", "Nunito Sans Variable", -apple-system, "PingFang TC", sans-serif` | 標題與大數字 |
| `--radius-card` | `20px` | 卡片 |
| `--radius-control` | `12px` | 輸入框、次要按鈕 |
| `--radius-pill` | `9999px` | 主按鈕、分段控制、標籤 |
| `--shadow-card` | `0 1px 2px rgb(28 25 23 / 0.04), 0 4px 12px rgb(28 25 23 / 0.06)` | 卡片 |

字型自行打包(@fontsource),不用 Google Fonts 連結:離線時外部 CSS 會失敗。中文不下載字型,靠 iOS 內建 PingFang TC。

### 版面常數

- 頁面左右內距 16px;卡片內距 16px;卡片間距 12px;區塊間距 24px。
- 底部 Tab 列高 56px + `env(safe-area-inset-bottom)`;內容區底部 padding = 56px + safe area + 16px,避免被遮住。
- 頂部固定標題列高 52px + `env(safe-area-inset-top)`。
- FAB 直徑 56px,距右 16px、距 Tab 列上緣 16px。

---

## 檔案結構(M0 完成時)

```
Pet_health_record/                    ← git repo 根目錄(規劃文件已歸檔到 docs/specs/,design-system/ 留在原位)
  package.json
  vite.config.ts
  tsconfig.json                       ← 單一 tsconfig,含 src、tests 與各設定檔
  wrangler.jsonc                      ← Cloudflare Worker + Static Assets
  playwright.config.ts
  vitest.config.ts
  components.json                     ← shadcn
  index.html
  public/
    favicon.svg                       ← 來源圖,其餘由 @vite-pwa/assets-generator 產生
    favicon.ico, pwa-64x64.png, pwa-192x192.png, pwa-512x512.png, maskable-icon-512x512.png, apple-touch-icon-180x180.png
  src/
    main.tsx                          ← 匯入字型與 index.css,掛載 RouterProvider
    index.css                         ← @import tailwind、shadcn 變數、base
    vite-env.d.ts
    app/
      router.tsx                      ← createBrowserRouter,五個 Tab 路由
      AppShell.tsx                    ← 版面:頂欄 + <Outlet/> + BottomNav + UpdatePrompt + InstallHint
      BottomNav.tsx
      TopBar.tsx
      UpdatePrompt.tsx                ← service worker 有新版時的提示
      InstallHint.tsx                 ← 非 standalone 時的「加入主畫面」說明
    pages/
      HomePage.tsx / CalendarPage.tsx / ReportPage.tsx / ExpensePage.tsx / MorePage.tsx(M0 為占位頁,只有標題與說明)
    components/ui/                    ← shadcn 產生
    components/EmptyState.tsx
    lib/utils.ts                      ← shadcn 的 cn()
    styles/
      tokens.css                      ← @theme(類別色、字型、圓角、陰影)
    data/
      db.ts                           ← Dexie 類別與 version(1)
      types.ts                        ← M0 只有 Setting;Pet / PetRecord / Photo 在 M1 加入
      repos/
        settingsRepo.ts               ← get/set 鍵值(M0 只需要這個;Pet/Record/Photo 的 repo 在 M1 建)
    domain/
      time.ts                         ← nowIso()、dayKey()、isSameLocalDay()
    platform/
      standalone.ts                   ← isStandalone()、isIos()
    test/
      setup.ts                        ← import 'fake-indexeddb/auto'
  tests/
    e2e/
      shell.spec.ts                   ← 五個 Tab 可切換、深連結、無水平捲動
      pwa.spec.ts                     ← manifest、service worker、離線可開
  CLAUDE.md
  README.md
```

---

## 任務總覽

| # | 任務 | 產出 |
|---|---|---|
| 1 | 專案初始化 | Vite + React + TS + Tailwind v4 + token + 字型;`npm run build` 通過;git 初始化 |
| 2 | 測試工具 | Vitest(jsdom + fake-indexeddb)、Playwright(iPhone 尺寸);各一個 smoke test |
| 3 | shadcn/ui | 初始化並套用 token;加入 M0/M1 會用到的元件 |
| 4 | 本機資料庫 v1 | Dexie `settings` 表、`settingsRepo`、單元測試 |
| 5 | domain/time 與 platform/standalone | 純函式與測試 |
| 6 | App 外殼 | 五個 Tab 路由、底部導覽、頂欄、占位頁;e2e 切換測試 |
| 7 | PWA | icon、manifest、service worker、更新提示、安裝提示;離線 e2e |
| 8 | 部署與文件 | wrangler、首次部署、iPhone 驗收清單、CLAUDE.md、README |

所有指令在 PowerShell 執行,工作目錄為 `C:\Users\Spingence\Desktop\Pet_health_record`。

---

### Task 1: 專案初始化

**Files:**
- Create: `package.json`, `index.html`, `vite.config.ts`, `tsconfig.json`, `.gitignore`, `src/main.tsx`, `src/App.tsx`, `src/index.css`, `src/styles/tokens.css`, `src/vite-env.d.ts`
- Create: `public/favicon.svg`

**Interfaces:**
- Produces: npm scripts `dev`、`build`、`preview`、`typecheck`;路徑別名 `@/` → `src/`;Tailwind class `bg-background`、`text-foreground`、`bg-primary`、`text-primary-foreground`、`bg-primary-soft`、`text-muted-foreground`、`border-border`、`bg-cat-feeding` 等、`rounded-card`、`rounded-control`、`rounded-pill`、`shadow-card`、`font-heading`。

- [ ] **Step 1: 建 git repo 與 .gitignore**

```powershell
git init
```

`.gitignore`:
```
node_modules
dist
.wrangler
.vitest
test-results
playwright-report
*.local
.DS_Store
```

- [ ] **Step 2: 寫 package.json**

```json
{
  "name": "pet-health",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview --port 4173 --strictPort",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@fontsource-variable/nunito-sans": "^5.3.0",
    "@fontsource/varela-round": "^5.3.0",
    "dexie": "^4.4.6",
    "dexie-react-hooks": "^4.4.0",
    "lucide-react": "^1.47.0",
    "react": "^19.3.0",
    "react-dom": "^19.3.0",
    "react-router": "^8.4.0"
  },
  "devDependencies": {
    "@tailwindcss/vite": "^4.3.3",
    "@types/node": "^22.20.3",
    "@types/react": "^19.2.0",
    "@types/react-dom": "^19.2.0",
    "@vitejs/plugin-react": "^6.1.1",
    "tailwindcss": "^4.3.3",
    "typescript": "^5.9.0",
    "vite": "^8.3.0"
  }
}
```

注意:`react-router` 8 已移除 `react-router-dom`,不要安裝它。TypeScript 固定 5.x(npm 最新是 7.0,本專案不用)。

- [ ] **Step 3: 安裝**

```powershell
npm install
```
Expected: 無 ERESOLVE 錯誤。若 `@types/react` 版本不存在,改用 `npm i -D @types/react@latest @types/react-dom@latest`。

- [ ] **Step 4: tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "allowImportingTsExtensions": true,
    "noEmit": true,
    "resolveJsonModule": true,
    "baseUrl": ".",
    "paths": { "@/*": ["./src/*"] },
    "types": ["vite/client", "node"]
  },
  "include": ["src", "tests", "vite.config.ts", "vitest.config.ts", "playwright.config.ts"]
}
```

- [ ] **Step 5: vite.config.ts**

```ts
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
});
```

- [ ] **Step 6: index.html**

```html
<!doctype html>
<html lang="zh-Hant-TW">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#FFF7ED" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="default" />
    <meta name="apple-mobile-web-app-title" content="寵物健康" />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <title>寵物健康記錄</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 7: public/favicon.svg(橘底白色肉球)**

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="#F97316"/>
  <g fill="#FFFFFF">
    <circle cx="20" cy="24" r="5.5"/>
    <circle cx="32" cy="18" r="5.5"/>
    <circle cx="44" cy="24" r="5.5"/>
    <path d="M32 30c-8 0-15 6-15 13 0 4 3 7 7 7 3 0 5-1.5 8-1.5s5 1.5 8 1.5c4 0 7-3 7-7 0-7-7-13-15-13z"/>
  </g>
</svg>
```

- [ ] **Step 8: src/styles/tokens.css**

```css
@theme {
  --color-background: #FFF7ED;
  --color-foreground: #1C1917;
  --color-card: #FFFFFF;
  --color-card-foreground: #1C1917;
  --color-muted: #F5F0E8;
  --color-muted-foreground: #78716C;
  --color-border: #FED7AA;
  --color-primary: #F97316;
  --color-primary-foreground: #431407;
  --color-primary-soft: #FFEDD5;
  --color-primary-strong: #C2410C;
  --color-destructive: #DC2626;
  --color-ring: #F97316;

  --color-cat-feeding: #D97706;
  --color-cat-grooming: #0284C7;
  --color-cat-medical: #E11D48;
  --color-cat-health: #059669;
  --color-cat-activity: #7C3AED;

  --font-sans: "Nunito Sans Variable", -apple-system, "PingFang TC", "Noto Sans TC", system-ui, sans-serif;
  --font-heading: "Varela Round", "Nunito Sans Variable", -apple-system, "PingFang TC", sans-serif;

  --radius-card: 20px;
  --radius-control: 12px;
  --radius-pill: 9999px;

  --shadow-card: 0 1px 2px rgb(28 25 23 / 0.04), 0 4px 12px rgb(28 25 23 / 0.06);
}
```

- [ ] **Step 9: src/index.css**

```css
@import "tailwindcss";
@import "./styles/tokens.css";

html {
  color-scheme: light;
  -webkit-text-size-adjust: 100%;
}

body {
  @apply bg-background text-foreground font-sans antialiased;
  overscroll-behavior-y: none;
  touch-action: manipulation;
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
```

- [ ] **Step 10: src/vite-env.d.ts、src/main.tsx、src/App.tsx**

`src/vite-env.d.ts`:
```ts
/// <reference types="vite/client" />
```

`src/main.tsx`:
```tsx
import "@fontsource-variable/nunito-sans";
import "@fontsource/varela-round";
import "./index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

`src/App.tsx`(Task 6 會換成 RouterProvider,先驗證 token 有生效):
```tsx
export default function App() {
  return (
    <main className="min-h-dvh p-4">
      <h1 className="font-heading text-2xl text-primary">寵物健康記錄</h1>
      <p className="mt-2 text-muted-foreground">M0 骨架</p>
      <button className="mt-4 h-11 rounded-pill bg-primary px-6 font-semibold text-primary-foreground">
        主按鈕
      </button>
    </main>
  );
}
```

- [ ] **Step 11: 驗證**

```powershell
npm run build
```
Expected: `tsc` 無錯誤,`dist/` 產生,輸出含 `index.html` 與 `.woff2` 字型檔。

```powershell
npm run dev
```
在瀏覽器開 `http://localhost:5173`,確認奶油底、橘色標題、按鈕上是深棕字。Ctrl+C 結束。

- [ ] **Step 12: Commit**

```powershell
git add -A
git commit -m "chore: scaffold vite react ts with tailwind v4 design tokens"
```

---

### Task 2: 測試工具

**Files:**
- Create: `vitest.config.ts`, `src/test/setup.ts`, `src/domain/smoke.test.ts`(暫時,Task 5 會刪)
- Create: `playwright.config.ts`, `tests/e2e/smoke.spec.ts`
- Modify: `package.json`(scripts 與 devDependencies)

**Interfaces:**
- Produces: `npm run test`(Vitest,單元)、`npm run test:e2e`(Playwright,iPhone 尺寸的 Chromium,對 `vite preview` 的正式建置跑)。

- [ ] **Step 1: 安裝**

```powershell
npm i -D vitest jsdom fake-indexeddb @playwright/test
npx playwright install chromium
```

- [ ] **Step 2: vitest.config.ts**

```ts
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
```

`src/test/setup.ts`:
```ts
import "fake-indexeddb/auto";
```

- [ ] **Step 3: 暫時的 smoke 單元測試**

`src/domain/smoke.test.ts`:
```ts
import { describe, expect, it } from "vitest";

describe("test runner", () => {
  it("has indexedDB from fake-indexeddb", () => {
    expect(typeof indexedDB).toBe("object");
  });
});
```

- [ ] **Step 4: playwright.config.ts**

```ts
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  retries: 0,
  use: {
    baseURL: "http://localhost:4173",
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    trace: "retain-on-failure",
  },
  projects: [{ name: "mobile-chromium", use: { browserName: "chromium" } }],
  webServer: {
    command: "npm run build && npm run preview",
    url: "http://localhost:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
```

`tests/e2e/smoke.spec.ts`:
```ts
import { expect, test } from "@playwright/test";

test("app renders title", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "寵物健康記錄" })).toBeVisible();
});
```

- [ ] **Step 5: package.json scripts 加入**

```json
"test": "vitest run",
"test:watch": "vitest",
"test:e2e": "playwright test"
```

- [ ] **Step 6: 執行**

```powershell
npm run test
npm run test:e2e
```
Expected: Vitest 1 passed;Playwright 1 passed(第一次會先 build,約 30 秒)。

- [ ] **Step 7: Commit**

```powershell
git add -A
git commit -m "chore: add vitest with fake-indexeddb and playwright mobile config"
```

---

### Task 3: shadcn/ui 初始化並套用 token

**Files:**
- Create(由 CLI):`components.json`, `src/lib/utils.ts`, `src/components/ui/*.tsx`
- Modify: `src/index.css`(CLI 會改寫,之後以本任務內容覆蓋)

**Interfaces:**
- Produces: `@/components/ui/{button,card,input,label,textarea,select,checkbox,switch,dialog,drawer,tabs,badge,sonner}`,以及 `cn()`(`@/lib/utils`)。shadcn 元件依賴的 CSS 變數(`--background`、`--primary`、`--muted`、`--input`、`--ring`、`--popover`、`--accent`、`--secondary`、`--destructive` 等)全部以本專案 token 填值。

- [ ] **Step 1: 初始化**

```powershell
npx shadcn@latest init -y -d
```
CLI 會偵測 Vite + Tailwind v4,寫入 `components.json`、`src/lib/utils.ts`,並改寫 `src/index.css`。若它詢問 CSS 檔位置,選 `src/index.css`;若詢問 base color,任選(下一步會覆蓋)。

- [ ] **Step 2: 以下列內容整個覆蓋 `src/index.css`**

保留 shadcn 需要的 `@theme inline` 映射,但顏色值改為本專案 token,並移除 `.dark` 區塊(本期只做淺色)。

```css
@import "tailwindcss";
@import "tw-animate-css";
@import "./styles/tokens.css";

/* Bind the dark: variant to a .dark class that this app never sets, so the
   vendored shadcn components' dark: utilities can't fire on OS dark mode. */
@custom-variant dark (&:is(.dark *));

:root {
  --radius: 12px;
  --background: #FFF7ED;
  --foreground: #1C1917;
  --card: #FFFFFF;
  --card-foreground: #1C1917;
  --popover: #FFFFFF;
  --popover-foreground: #1C1917;
  --primary: #F97316;
  --primary-foreground: #431407;
  --secondary: #FFEDD5;
  --secondary-foreground: #9A3412;
  --muted: #F5F0E8;
  --muted-foreground: #78716C;
  --accent: #FFEDD5;
  --accent-foreground: #9A3412;
  --destructive: #DC2626;
  --border: #FED7AA;
  --input: #E7E5E4;
  --ring: #F97316;
}

@theme inline {
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
}

@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  html {
    color-scheme: light;
    -webkit-text-size-adjust: 100%;
  }
  body {
    @apply bg-background text-foreground font-sans antialiased;
    overscroll-behavior-y: none;
    touch-action: manipulation;
  }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
```

若 CLI 沒有安裝 `tw-animate-css`,執行 `npm i -D tw-animate-css`;若 CLI 產生的檔案裡沒有 `@import "tw-animate-css"`,刪掉這行即可。`src/styles/tokens.css` 內與上面重複的 `--color-*` 保留(同值,`@theme` 與 `@theme inline` 並存不衝突);若 build 警告重複定義,從 `tokens.css` 刪掉 `--color-background` 到 `--color-ring` 那一段,只留類別色、字型、圓角、陰影。

- [ ] **Step 3: 加入元件**

```powershell
npx shadcn@latest add button card input label textarea select checkbox switch dialog drawer tabs badge sonner -y
```
Expected: `src/components/ui/` 出現對應檔案;`package.json` 多了 `radix-ui`(或 `@radix-ui/*`)、`vaul`、`sonner`、`class-variance-authority`、`clsx`、`tailwind-merge`、`next-themes`(sonner 依賴;不使用其主題功能)。

- [ ] **Step 4: 用元件替換 App.tsx 的按鈕,驗證樣式**

`src/App.tsx`:
```tsx
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default function App() {
  return (
    <main className="min-h-dvh p-4">
      <h1 className="font-heading text-2xl text-primary">寵物健康記錄</h1>
      <Card className="mt-4 rounded-card shadow-card">
        <CardContent className="p-4">
          <p className="text-muted-foreground">M0 骨架</p>
          <Button className="mt-4 h-11 rounded-pill px-6 font-semibold">主按鈕</Button>
        </CardContent>
      </Card>
    </main>
  );
}
```

- [ ] **Step 5: 驗證**

```powershell
npm run build
npm run test:e2e
```
Expected: build 通過;e2e 1 passed。瀏覽器目視:按鈕橘底深棕字、卡片白底 20px 圓角、淡陰影。

- [ ] **Step 6: Commit**

```powershell
git add -A
git commit -m "feat: init shadcn ui with project design tokens"
```

---

### Task 4: 本機資料庫 v1 與 settingsRepo

**Files:**
- Create: `src/data/db.ts`, `src/data/types.ts`, `src/data/repos/settingsRepo.ts`, `src/data/repos/settingsRepo.test.ts`

**Interfaces:**
- Produces:
  - `db: AppDB`(僅供 `src/data/**` 使用)
  - `type Setting = { key: string; value: unknown }`
  - `settingsRepo.get<T>(key: string, fallback: T): Promise<T>`
  - `settingsRepo.set(key: string, value: unknown): Promise<void>`
  - `settingsRepo.remove(key: string): Promise<void>`
  - 常數 `SETTING_KEYS = { currentPetId: 'currentPetId', quickRecordTypes: 'quickRecordTypes', lastBackupAt: 'lastBackupAt', installHintDismissed: 'installHintDismissed' } as const`

- [ ] **Step 1: 寫失敗測試**

`src/data/repos/settingsRepo.test.ts`:
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { settingsRepo } from "@/data/repos/settingsRepo";

describe("settingsRepo", () => {
  beforeEach(async () => {
    await db.settings.clear();
  });

  it("returns fallback when key is missing", async () => {
    expect(await settingsRepo.get("nope", "fallback")).toBe("fallback");
  });

  it("stores and reads a value", async () => {
    await settingsRepo.set("currentPetId", "pet-1");
    expect(await settingsRepo.get("currentPetId", null)).toBe("pet-1");
  });

  it("overwrites on repeated set", async () => {
    await settingsRepo.set("k", 1);
    await settingsRepo.set("k", 2);
    expect(await settingsRepo.get("k", 0)).toBe(2);
    expect(await db.settings.count()).toBe(1);
  });

  it("removes a key", async () => {
    await settingsRepo.set("k", 1);
    await settingsRepo.remove("k");
    expect(await settingsRepo.get("k", "gone")).toBe("gone");
  });
});
```

- [ ] **Step 2: 執行,確認失敗**

```powershell
npm run test
```
Expected: FAIL,`Cannot find module '@/data/db'`。

- [ ] **Step 3: 實作**

`src/data/types.ts`:
```ts
export interface Setting {
  key: string;
  value: unknown;
}
```

`src/data/db.ts`:
```ts
import { Dexie, type EntityTable } from "dexie";
import type { Setting } from "./types";

export class AppDB extends Dexie {
  settings!: EntityTable<Setting, "key">;

  constructor() {
    super("pet-health");
    this.version(1).stores({
      settings: "key",
    });
  }
}

export const db = new AppDB();
```

`src/data/repos/settingsRepo.ts`:
```ts
import { db } from "@/data/db";

export const SETTING_KEYS = {
  currentPetId: "currentPetId",
  quickRecordTypes: "quickRecordTypes",
  lastBackupAt: "lastBackupAt",
  installHintDismissed: "installHintDismissed",
} as const;

export const settingsRepo = {
  async get<T>(key: string, fallback: T): Promise<T> {
    const row = await db.settings.get(key);
    return row === undefined ? fallback : (row.value as T);
  },
  async set(key: string, value: unknown): Promise<void> {
    await db.settings.put({ key, value });
  },
  async remove(key: string): Promise<void> {
    await db.settings.delete(key);
  },
};
```

- [ ] **Step 4: 執行,確認通過**

```powershell
npm run test
```
Expected: 4 passed(加上 smoke 共 5)。

- [ ] **Step 5: Commit**

```powershell
git add -A
git commit -m "feat: add dexie database v1 with settings repository"
```

---

### Task 5: domain/time 與 platform/standalone

**Files:**
- Create: `src/domain/time.ts`, `src/domain/time.test.ts`, `src/platform/standalone.ts`, `src/platform/standalone.test.ts`
- Delete: `src/domain/smoke.test.ts`

**Interfaces:**
- Produces:
  - `nowIso(): string` — 目前時間的 ISO 8601 字串(UTC `Z` 結尾;顯示時再轉本地)
  - `dayKey(input: string | Date): string` — 本地時區的 `YYYY-MM-DD`
  - `isSameLocalDay(a: string | Date, b: string | Date): boolean`
  - `isStandalone(): boolean`、`isIos(): boolean`

- [ ] **Step 1: 寫失敗測試**

`src/domain/time.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { dayKey, isSameLocalDay, nowIso } from "@/domain/time";

describe("time", () => {
  it("nowIso returns ISO 8601 with Z", () => {
    expect(nowIso()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it("dayKey uses local date parts", () => {
    const d = new Date(2026, 8, 17, 23, 30); // local 2026-09-17 23:30
    expect(dayKey(d)).toBe("2026-09-17");
    expect(dayKey(d.toISOString())).toBe("2026-09-17");
  });

  it("dayKey pads month and day", () => {
    expect(dayKey(new Date(2026, 0, 5))).toBe("2026-01-05");
  });

  it("isSameLocalDay compares by local day", () => {
    const a = new Date(2026, 8, 17, 0, 10);
    const b = new Date(2026, 8, 17, 23, 50);
    const c = new Date(2026, 8, 18, 0, 1);
    expect(isSameLocalDay(a, b)).toBe(true);
    expect(isSameLocalDay(b, c)).toBe(false);
  });
});
```

`src/platform/standalone.test.ts`:
```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { isIos, isStandalone } from "@/platform/standalone";

describe("standalone detection", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is standalone when display-mode media query matches", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("standalone") }));
    expect(isStandalone()).toBe(true);
  });

  it("is not standalone in a normal tab", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    expect(isStandalone()).toBe(false);
  });

  it("detects iPhone user agent", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)", maxTouchPoints: 5, platform: "iPhone" });
    expect(isIos()).toBe(true);
  });

  it("does not flag Windows", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", maxTouchPoints: 0, platform: "Win32" });
    expect(isIos()).toBe(false);
  });
});
```

- [ ] **Step 2: 執行,確認失敗**

```powershell
npm run test
```
Expected: FAIL,找不到 `@/domain/time` 與 `@/platform/standalone`。

- [ ] **Step 3: 實作**

`src/domain/time.ts`:
```ts
export function nowIso(): string {
  return new Date().toISOString();
}

function toDate(input: string | Date): Date {
  return input instanceof Date ? input : new Date(input);
}

export function dayKey(input: string | Date): string {
  const d = toDate(input);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function isSameLocalDay(a: string | Date, b: string | Date): boolean {
  return dayKey(a) === dayKey(b);
}
```

`src/platform/standalone.ts`:
```ts
export function isStandalone(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  if (window.matchMedia("(display-mode: standalone)").matches) return true;
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true;
}

export function isIos(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent ?? "";
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  // iPadOS 13+ reports as Mac with touch support
  return navigator.platform === "MacIntel" && (navigator.maxTouchPoints ?? 0) > 1;
}
```

- [ ] **Step 4: 刪除 smoke 測試,執行**

```powershell
Remove-Item src/domain/smoke.test.ts
npm run test
```
Expected: 全部通過(settings 4 + time 4 + standalone 4)。

- [ ] **Step 5: Commit**

```powershell
git add -A
git commit -m "feat: add time helpers and standalone detection"
```

---

### Task 6: App 外殼(路由、底部導覽、頂欄、占位頁)

**Files:**
- Create: `src/app/router.tsx`, `src/app/AppShell.tsx`, `src/app/TopBar.tsx`, `src/app/BottomNav.tsx`
- Create: `src/pages/HomePage.tsx`, `src/pages/CalendarPage.tsx`, `src/pages/ReportPage.tsx`, `src/pages/ExpensePage.tsx`, `src/pages/MorePage.tsx`, `src/components/EmptyState.tsx`
- Modify: `src/main.tsx`
- Delete: `src/App.tsx`
- Create: `tests/e2e/shell.spec.ts`;Delete: `tests/e2e/smoke.spec.ts`

**Interfaces:**
- Produces:
  - 路由:`/`(首頁)、`/calendar`、`/report`、`/expense`、`/more`;M1 會在 `/more` 下加子路由,所以 `/more` 的 route 物件必須有 `children` 陣列且 `index` 為 `MorePage`。
  - `<TopBar title={string} right?={ReactNode} back?={boolean} />`
  - `<EmptyState icon={LucideIcon} title={string} description?={string} action?={ReactNode} />`
  - 每個 Tab 頁的 `<h1>` 文字固定:首頁、日曆、報告、記帳、更多(e2e 依此斷言)。

- [ ] **Step 1: 寫失敗的 e2e**

`tests/e2e/shell.spec.ts`:
```ts
import { expect, test } from "@playwright/test";

const tabs = [
  { label: "日曆", path: "/calendar" },
  { label: "報告", path: "/report" },
  { label: "記帳", path: "/expense" },
  { label: "更多", path: "/more" },
  { label: "首頁", path: "/" },
];

test("bottom nav switches between the five tabs", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "首頁" })).toBeVisible();
  for (const tab of tabs) {
    await page.getByRole("link", { name: tab.label }).click();
    await expect(page).toHaveURL(new RegExp(`${tab.path.replace("/", "\\/")}$`));
    await expect(page.getByRole("heading", { level: 1, name: tab.label })).toBeVisible();
  }
});

test("deep link opens the right tab", async ({ page }) => {
  await page.goto("/expense");
  await expect(page.getByRole("heading", { level: 1, name: "記帳" })).toBeVisible();
});

test("no horizontal overflow at 390px", async ({ page }) => {
  await page.goto("/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});
```

- [ ] **Step 2: 執行,確認失敗**

```powershell
Remove-Item tests/e2e/smoke.spec.ts
npm run test:e2e
```
Expected: FAIL(找不到 heading「首頁」)。

- [ ] **Step 3: 實作共用元件**

`src/app/TopBar.tsx`:
```tsx
import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

interface TopBarProps {
  title: string;
  right?: ReactNode;
  back?: boolean;
}

export function TopBar({ title, right, back = false }: TopBarProps) {
  const navigate = useNavigate();
  return (
    <header className="sticky top-0 z-20 bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur">
      <div className="flex h-13 items-center gap-2 px-4">
        {back && (
          <button
            type="button"
            aria-label="返回"
            onClick={() => navigate(-1)}
            className="-ml-2 flex size-11 cursor-pointer items-center justify-center rounded-pill text-foreground transition-colors active:bg-muted"
          >
            <ChevronLeft size={24} />
          </button>
        )}
        <h1 className="flex-1 truncate font-heading text-xl">{title}</h1>
        {right}
      </div>
    </header>
  );
}
```

`src/app/BottomNav.tsx`:
```tsx
import { CalendarDays, ClipboardList, Ellipsis, Home, Wallet, type LucideIcon } from "lucide-react";
import { NavLink } from "react-router";

interface Tab {
  to: string;
  label: string;
  icon: LucideIcon;
}

const TABS: Tab[] = [
  { to: "/", label: "首頁", icon: Home },
  { to: "/calendar", label: "日曆", icon: CalendarDays },
  { to: "/report", label: "報告", icon: ClipboardList },
  { to: "/expense", label: "記帳", icon: Wallet },
  { to: "/more", label: "更多", icon: Ellipsis },
];

export function BottomNav() {
  return (
    <nav
      aria-label="主要導覽"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="flex h-14 items-stretch">
        {TABS.map(({ to, label, icon: Icon }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `flex h-full min-w-11 cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                  isActive ? "text-primary-strong" : "text-muted-foreground"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon size={24} strokeWidth={isActive ? 2.5 : 2} aria-hidden="true" />
                  <span>{label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
```

`src/app/AppShell.tsx`:
```tsx
import { Outlet } from "react-router";
import { BottomNav } from "./BottomNav";

export function AppShell() {
  return (
    <div className="min-h-dvh pb-[calc(56px+env(safe-area-inset-bottom)+16px)]">
      <Outlet />
      <BottomNav />
    </div>
  );
}
```

`src/components/EmptyState.tsx`:
```tsx
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <div className="flex size-16 items-center justify-center rounded-pill bg-primary-soft text-primary">
        <Icon size={32} aria-hidden="true" />
      </div>
      <p className="mt-4 font-heading text-lg">{title}</p>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
```

- [ ] **Step 4: 五個占位頁**

`src/pages/HomePage.tsx`:
```tsx
import { PawPrint } from "lucide-react";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";

export default function HomePage() {
  return (
    <>
      <TopBar title="首頁" />
      <main className="px-4">
        <EmptyState icon={PawPrint} title="還沒有寵物" description="M1 會在這裡放寵物切換列、今日摘要與快速記錄。" />
      </main>
    </>
  );
}
```

`src/pages/CalendarPage.tsx`、`ReportPage.tsx`、`ExpensePage.tsx`、`MorePage.tsx` 結構相同,只換 `title`、icon 與文字:

| 檔案 | title | icon | description |
|---|---|---|---|
| CalendarPage | 日曆 | CalendarDays | 月曆與時間軸(M1) |
| ReportPage | 報告 | ClipboardList | 獸醫報告與趨勢圖(M4) |
| ExpensePage | 記帳 | Wallet | 本月支出總覽(M4) |
| MorePage | 更多 | Ellipsis | 寵物、提醒、備份與設定(M1) |

例如 `src/pages/CalendarPage.tsx`:
```tsx
import { CalendarDays } from "lucide-react";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";

export default function CalendarPage() {
  return (
    <>
      <TopBar title="日曆" />
      <main className="px-4">
        <EmptyState icon={CalendarDays} title="日曆" description="月曆與時間軸(M1)" />
      </main>
    </>
  );
}
```

- [ ] **Step 5: 路由與進入點**

`src/app/router.tsx`:
```tsx
import { createBrowserRouter } from "react-router";
import { AppShell } from "./AppShell";
import HomePage from "@/pages/HomePage";
import CalendarPage from "@/pages/CalendarPage";
import ReportPage from "@/pages/ReportPage";
import ExpensePage from "@/pages/ExpensePage";
import MorePage from "@/pages/MorePage";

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
        children: [{ index: true, element: <MorePage /> }],
      },
    ],
  },
]);
```

`src/main.tsx`:
```tsx
import "@fontsource-variable/nunito-sans";
import "@fontsource/varela-round";
import "./index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { router } from "./app/router";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
```

```powershell
Remove-Item src/App.tsx
```

- [ ] **Step 6: 執行**

```powershell
npm run typecheck
npm run test:e2e
```
Expected: typecheck 無錯;e2e 3 passed。`vite preview` 對深連結 `/expense` 會回 `index.html`(SPA fallback 是 preview 的預設行為)。

- [ ] **Step 7: Commit**

```powershell
git add -A
git commit -m "feat: add five-tab app shell with router, top bar and bottom nav"
```

---

### Task 7: PWA(manifest、service worker、更新與安裝提示、離線)

**Files:**
- Create: `public/pwa-64x64.png`, `public/pwa-192x192.png`, `public/pwa-512x512.png`, `public/maskable-icon-512x512.png`, `public/apple-touch-icon-180x180.png`, `public/favicon.ico`(由產生器輸出)
- Create: `src/app/UpdatePrompt.tsx`, `src/app/InstallHint.tsx`
- Modify: `vite.config.ts`, `tsconfig.json`, `index.html`, `src/app/AppShell.tsx`, `package.json`
- Create: `tests/e2e/pwa.spec.ts`

**Interfaces:**
- Produces: `registerType: 'prompt'` 的 service worker;`<UpdatePrompt />`(有新版時顯示於底部導覽上方);`<InstallHint />`(iOS 非 standalone 且未關閉過時顯示)。

- [ ] **Step 1: 安裝與產 icon**

```powershell
npm i -D vite-plugin-pwa workbox-window @vite-pwa/assets-generator
npx pwa-assets-generator --preset minimal-2023 public/favicon.svg
```
Expected:`public/` 出現 `pwa-64x64.png`、`pwa-192x192.png`、`pwa-512x512.png`、`maskable-icon-512x512.png`、`apple-touch-icon-180x180.png`、`favicon.ico`。若指令名稱不存在,改試 `npx @vite-pwa/assets-generator --preset minimal-2023 public/favicon.svg`;若產生器安裝失敗(它依賴 sharp),用任何圖片工具把 `favicon.svg` 輸出成上述六個檔名與尺寸(apple-touch-icon 需不透明底、無圓角,由 iOS 自行裁圓角)。

- [ ] **Step 2: vite.config.ts 加入 VitePWA**

```ts
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      includeAssets: ["favicon.ico", "favicon.svg", "apple-touch-icon-180x180.png"],
      manifest: {
        name: "寵物健康記錄",
        short_name: "寵物健康",
        description: "記錄家裡每一隻寵物的日常與健康狀況",
        lang: "zh-TW",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#FFF7ED",
        theme_color: "#FFF7ED",
        icons: [
          { src: "pwa-64x64.png", sizes: "64x64", type: "image/png" },
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
          { src: "maskable-icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
  ],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
});
```

`tsconfig.json` 的 `types` 改為 `["vite/client", "node", "vite-plugin-pwa/react"]`。

`index.html` 的 `<head>` 加一行:
```html
<link rel="apple-touch-icon" href="/apple-touch-icon-180x180.png" />
```

- [ ] **Step 3: UpdatePrompt**

`src/app/UpdatePrompt.tsx`:
```tsx
import { useRegisterSW } from "virtual:pwa-register/react";
import { Button } from "@/components/ui/button";

export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[calc(56px+env(safe-area-inset-bottom)+12px)] z-30 flex items-center gap-3 rounded-card bg-card p-4 shadow-card"
    >
      <p className="flex-1 text-sm">有新版本可用。建議先完成正在輸入的紀錄再更新。</p>
      <Button variant="ghost" className="h-11" onClick={() => setNeedRefresh(false)}>
        稍後
      </Button>
      <Button className="h-11 rounded-pill px-5 font-semibold" onClick={() => updateServiceWorker(true)}>
        更新
      </Button>
    </div>
  );
}
```

- [ ] **Step 4: InstallHint**

`src/app/InstallHint.tsx`:
```tsx
import { Share, SquarePlus } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { isIos, isStandalone } from "@/platform/standalone";

export function InstallHint() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!isIos() || isStandalone()) return;
    let cancelled = false;
    settingsRepo.get(SETTING_KEYS.installHintDismissed, false).then((dismissed) => {
      if (!cancelled && !dismissed) setVisible(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!visible) return null;

  async function dismiss() {
    await settingsRepo.set(SETTING_KEYS.installHintDismissed, true);
    setVisible(false);
  }

  return (
    <div className="mx-4 mt-3 rounded-card border border-border bg-primary-soft p-4">
      <p className="font-heading text-base">把 App 加到主畫面</p>
      <ol className="mt-2 space-y-1 text-sm text-foreground">
        <li className="flex items-center gap-2">
          <Share size={18} aria-hidden="true" /> 1. 點 Safari 下方的「分享」
        </li>
        <li className="flex items-center gap-2">
          <SquarePlus size={18} aria-hidden="true" /> 2. 選「加入主畫面」
        </li>
      </ol>
      <p className="mt-2 text-xs text-muted-foreground">加入後可離線使用，資料只存在這支手機。</p>
      <Button variant="ghost" className="mt-2 h-11 px-3" onClick={dismiss}>
        知道了
      </Button>
    </div>
  );
}
```

`src/app/AppShell.tsx` 改為:
```tsx
import { Outlet } from "react-router";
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
    </div>
  );
}
```

- [ ] **Step 5: 離線 e2e**

`tests/e2e/pwa.spec.ts`:
```ts
import { expect, test } from "@playwright/test";

test("manifest is served and service worker controls the page", async ({ page }) => {
  await page.goto("/");
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(manifestHref).toBeTruthy();
  const res = await page.request.get(manifestHref!);
  expect(res.ok()).toBe(true);
  expect((await res.json()).display).toBe("standalone");
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
});

test("app opens offline after first visit", async ({ page, context }) => {
  await page.goto("/");
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/calendar");
  await expect(page.getByRole("heading", { level: 1, name: "日曆" })).toBeVisible();
  await context.setOffline(false);
});
```

- [ ] **Step 6: 執行**

```powershell
npm run build
npm run test:e2e
```
Expected: build 輸出含 `sw.js`、`manifest.webmanifest`;e2e 5 passed。若離線測試失敗,先確認 `dist/sw.js` 內 `precacheAndRoute` 的清單包含 `index.html`。

- [ ] **Step 7: Commit**

```powershell
git add -A
git commit -m "feat: add PWA manifest, service worker, update prompt and iOS install hint"
```

---

### Task 8: Cloudflare 部署、iPhone 驗收、專案文件

**Files:**
- Create: `wrangler.jsonc`, `CLAUDE.md`, `README.md`
- Modify: `package.json`

**Interfaces:**
- Produces: `npm run deploy`;正式網址 `https://pet-health.<帳號>.workers.dev`。

- [ ] **Step 1: wrangler**

```powershell
npm i -D wrangler
```

`wrangler.jsonc`:
```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "pet-health",
  "compatibility_date": "2026-09-17",
  "assets": {
    "directory": "./dist",
    "not_found_handling": "single-page-application"
  }
}
```

`package.json` scripts 加入:
```json
"deploy": "npm run build && wrangler deploy"
```

- [ ] **Step 2: 登入(需使用者本人操作一次)**

在 Claude Code 提示列輸入:
```
! npx wrangler login
```
瀏覽器會開 Cloudflare 授權頁,同意後回終端機。這一步只需做一次。

- [ ] **Step 3: 部署**

```powershell
npm run deploy
```
Expected: 最後一行印出 `https://pet-health.<帳號>.workers.dev`。用電腦瀏覽器開啟,五個 Tab 可切換,`/calendar` 直接開也能載入。

- [ ] **Step 4: iPhone 驗收(S1,手動)**

在 iPhone Safari 開上述網址,逐項確認並把結果記在 commit message 或 README:

1. 首次開啟看到「把 App 加到主畫面」提示卡。
2. 分享 → 加入主畫面 → 主畫面出現橘色肉球 icon,名稱「寵物健康」。
3. 從主畫面開啟:無 Safari 網址列、頂部狀態列不壓到標題、底部 Tab 列在 Home 指示條上方。
4. 開啟飛航模式,關掉 App 再開:仍可開啟並切換 Tab。
5. 關閉飛航模式。電腦端改一個字重新 `npm run deploy`,iPhone 再開 App 兩次:第二次出現「有新版本」提示,按更新後看到新文字。

- [ ] **Step 5: CLAUDE.md(專案根)**

```markdown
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
```

- [ ] **Step 6: README.md**

```markdown
# pet-health

家用寵物健康記錄 PWA(貓狗通用、多寵物)。iPhone Safari 開啟後「加入主畫面」即可離線使用。

- 規劃:`docs/specs/狗狗健康記錄App-規劃文件-v3.md`
- 開發:`npm install` → `npm run dev`
- 檢查:`npm run typecheck && npm run test && npm run build`
- 部署:`npm run deploy`(需先 `npx wrangler login`)
```

- [ ] **Step 7: Commit**

```powershell
git add -A
git commit -m "chore: add cloudflare workers deploy config and project docs"
```

---

## M0 完成定義

- `npm run typecheck`、`npm run test`、`npm run test:e2e`、`npm run build` 全部通過。
- 正式網址可開;iPhone 驗收 5 項全部打勾(S1)。
- git log 有 8 個 commit,工作樹乾淨。
- 下一步:執行 `docs/superpowers/plans/2026-09-17-m1-core-records.md`。
