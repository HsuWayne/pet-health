# M3-A 帳號、家庭與同步 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在同一個 Cloudflare Worker 上加 Hono API 與 D1,讓使用者以 Google 登入、建立或加入一個家庭,三張本機表(pets、records、schedules)在家庭成員間自動同步,並提供固定的行事曆訂閱網址;未登入時 App 與現在完全相同。

**Architecture:** Worker(`worker/`)用 Hono 處理 `/api/*` 與 `/ics/:token`,其餘交給 Static Assets;D1 六張表,`sync_rows` 以 JSON 通用儲存客戶端列,伺服器不解讀內容。客戶端 Dexie v5 每列加 `dirty`/`rev`,`src/sync/engine.ts` 以 `liveQuery` 觀察 dirty 數並「先 push 再 pull」;判定規則是純函式(`src/domain/sync/merge.ts`、`worker/sync/merge.ts`)。登入狀態由 `useAccount` store 管理,所有 API 呼叫走 `src/data/api.ts`。Worker 測試在 vitest 內用 Miniflare 提供真的本機 D1。

**Tech Stack:** 既有(Vite 8、React 19、TS 5、Tailwind v4、shadcn Base UI、React Router 8、Dexie 4、react-hook-form + zod 4、Vitest 5 + fake-indexeddb、Playwright、wrangler 4)加:`hono` 4(runtime)、`@cloudflare/workers-types`、`miniflare`(與 wrangler 同版)、`concurrently`(dev)。

**Spec:** `docs/superpowers/specs/2026-09-24-m3a-accounts-households-sync-design.md`(本計畫依它論證;執行者兩份都要讀)。上層規劃文件:`docs/specs/狗狗健康記錄App-規劃文件-v3.md` 第 7.2、8.4、9(M3)、16 章。設計規範:`design-system/pet-health/MASTER.md`。

## Global Constraints

- 承接 M0–M2 計畫的 Global Constraints 全部條目,重點如下。
- 介面文字一律繁體中文;程式碼、識別字、註解、commit message 一律英文。不做 i18n。
- 所有畫面在 375px 寬度下不得有水平捲動;觸控目標最小 44×44px;底部內容避開 Tab 列與 safe area。
- 圖示只用 lucide-react;色彩只用 token,不寫裸 hex。
- UI 不直接 import `@/data/db`;一律經 `src/data/repos/*`。`src/domain/` 只有純函式與型別,不碰 DOM、資料庫、fetch。平台相關放 `src/platform/`。
- `worker/` 只以**相對路徑**引用 `src/domain/` 的純函式與型別,不得引用 `src/data`、`src/platform`、React。
- 主鍵 `crypto.randomUUID()`;時間存 ISO 8601 字串;可選欄位沒有值時省略屬性或設 `undefined`,不存 `null`(客戶端);D1 欄位才用 NULL。
- 伺服器每一句 SQL 都帶 `household_id = ?`;沒有任何跨家庭的查詢路徑。D1 每句查詢最多 100 個綁定參數,`IN (...)` 一律經 `chunkIn` 分批。
- 表單一律 react-hook-form + zodResolver。
- 任何資料表欄位變動要同步改 `src/domain/backup/schema.ts` 並加一個 Dexie `version()`;`SCHEMA_VERSION` 只從 `@/data/repos/backupRepo` 讀。
- 檢查指令:`npm run typecheck`(含 `tsc -p tsconfig.worker.json`)、`npm run test`(src 與 worker 兩個 project)、`npm run build`,三者過了才 commit。e2e:`npm run test:e2e`。
- 每個 task 的 commit 結尾加 `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`。
- 審查包排除 `package-lock.json` 與規劃文件:`git diff -U10 BASE..HEAD -- . ':!package-lock.json' ':!docs/specs'`。
- 需要使用者本人的步驟(Google Cloud、`wrangler d1 create`、`wrangler secret put`、部署、手機實測)**不由執行者做**;照 Task 4 與 Task 19 的清單回報給使用者,不停下來等。

## Review Focus

Spec 沒有明說、但使用者一定會遇到的情況;每條都已在所屬 task 加了測試:

1. 使用者在 push 飛行中又改了同一筆:`markClean` 只在 `updatedAt` 未變時清 dirty,否則保持 dirty 再推一次(Task 11 測試「markClean clears dirty … keeps a row edited in flight dirty」)。
2. 伺服器接受了 0 列(全部 replaced/deduped)但本機仍有 dirty 列,引擎不能無限迴圈:push 迴圈以「這輪 accepted 為 0 且 dirty 數沒下降」為終止條件,且最多 20 輪(Task 13 測試「push loop stops when nothing is accepted」)。
3. 邀請連結被同一人開兩次、或被兩個人同時接受:`accept` 在單一 batch 內以 `used_at IS NULL` 條件更新,第二次回 410(Task 6 測試「join mode … a second accept is 410」)。
4. `/join/:token` 在 API 不可用(e2e 的 preview、離線)時不能白畫面:`api.ts` 對非 JSON 回應丟 `NetworkError`,加入頁顯示「目前無法連線」(Task 4 測試「non-JSON responses … are NetworkError」、Task 18 e2e)。
5. 舊版備份(schema 4,沒有 `dirty`)還原到 v5 之後必須能上傳:`replaceAll` 對三張表全部補 `dirty: 1`(Task 10 測試「restore marks every row dirty」)。

---

## 檔案結構

```
worker/
  index.ts                         改:export default createApp()(保留 /ics?d= 行為)
  app.ts                           新:createApp():Hono 路由組裝、ASSETS fallback
  env.ts                           新:Env、Vars 型別
  lib/ids.ts                       新:randomToken()(32 bytes base64url)、nowIso()
  lib/d1.ts                        新:chunkIn()(IN 查詢分批,每批 90 個參數)
  auth/session.ts                  新:createSession、deleteSession、requireSession、requireHousehold、cookie
  auth/google.ts                   新:start、callback
  households/routes.ts             新:建立、成員、離開、刪除、ics-token reset
  households/invites.ts            新:邀請 CRUD 與 accept
  sync/merge.ts                    新:decidePush 純函式
  sync/routes.ts                   新:push、pull
  ics/routes.ts                    新:GET /ics/:token
  migrations/0001_init.sql         新:六張表
  test/harness.ts                  新:Miniflare D1 + migration + seed helpers
  test/*.test.ts                   新:各路由測試
tsconfig.worker.json               新:worker 的 tsc 設定(workers-types,無 DOM)
vitest.config.ts                   改:test.projects(src / worker)
wrangler.jsonc                     改:d1_databases、vars
.dev.vars.example                  新
package.json                       改:相依、scripts(dev、dev:api、typecheck、deploy)
vite.config.ts                     改:server.proxy /api、/ics → 8787

src/domain/sync/types.ts           新:SyncTable、SyncRow、Push/Pull 型別、AccountInfo、常數
src/domain/sync/merge.ts           新:decideApply 純函式
src/data/types.ts                  改:Pet/PetRecord/Schedule 加 dirty、rev
src/data/db.ts                     改:version(5)、SCHEMA_VERSION 5
src/data/repos/{pet,record,schedule}Repo.ts  改:每次寫入 dirty: 1
src/data/repos/settingsRepo.ts     改:SETTING_KEYS 加 syncCursor、account、lastSyncedAt;SYNC_SETTING_KEYS
src/data/repos/backupRepo.ts       改:匯出剝 dirty/rev 與同步設定;還原全 dirty、保留 account
src/domain/backup/schema.ts        改:SCHEMA_VERSION 相關(manifest 不變)
src/data/repos/syncRepo.ts         新:countDirty、collectDirty、markClean、applyPulled、deleteLocal、markAllDirty、wipeLocal、getCursor
src/data/api.ts                    新:fetch 包裝、ApiError、NetworkError、setBearerToken、setUnauthorizedHandler
src/sync/account.ts                新:accountStore(狀態機、/api/me、快取、signIn/signOut)
src/sync/engine.ts                 新:syncEngine(觸發、push/pull 迴圈、狀態)
src/hooks/useAccount.ts            新:useSyncExternalStore 包 accountStore
src/hooks/useSyncStatus.ts         新:useSyncExternalStore 包 syncEngine
src/platform/navigate.ts           新:assignLocation()(整頁導向,可 mock)
src/app/config.ts                  新:MAINTAINER_NAME
src/app/AppShell.tsx               改:accountStore.init()
src/app/router.tsx                 改:/more/account、/more/household、/more/privacy、/join/:token(AppShell 之外)
src/pages/MorePage.tsx             改:三列(帳號與同步含狀態副標)
src/pages/more/AccountPage.tsx     新
src/pages/more/HouseholdPage.tsx   新
src/pages/more/PrivacyPage.tsx     新
src/pages/JoinPage.tsx             新
src/components/account/SyncStatusCard.tsx   新
src/components/account/WipeLocalDialog.tsx  新
src/components/account/HouseholdNameForm.tsx 新(建立家庭 / 新家庭邀請共用)
src/components/PhotoThumb.tsx      改:找不到照片時 title「照片在另一台裝置」
src/pages/more/SchedulesPage.tsx   改:ready 時用固定網址、重設按鈕
src/domain/ics/subscription.ts     改:fixedSubscriptionUrls(host, token, petId?)
tests/e2e/account.spec.ts          新
docs/specs/…v3.md、CLAUDE.md        改:對齊
```

---

### Task 1: Worker 骨架、D1 migration、測試環境

**Files:**
- Create: `worker/app.ts`, `worker/env.ts`, `worker/lib/ids.ts`, `worker/lib/d1.ts`, `worker/migrations/0001_init.sql`, `worker/test/harness.ts`, `worker/test/app.test.ts`, `tsconfig.worker.json`, `.dev.vars.example`
- Modify: `worker/index.ts`, `wrangler.jsonc`, `vitest.config.ts`, `package.json`, `.gitignore`

**Interfaces:**
- Produces: `createApp(): App`(`worker/app.ts`);`type App = Hono<{ Bindings: Env; Variables: Vars }>`;`Env { DB: D1Database; ASSETS; APP_ORIGIN; GOOGLE_CLIENT_ID; GOOGLE_CLIENT_SECRET }`;`Vars { user: SessionUser }`(SessionUser 在 Task 2 定義,這裡先 `import type` 佔位);`randomToken(): string`;`nowIso(): string`;`chunkIn<T>(items: T[], size = 90): T[][]`;測試用 `createTestEnv(): Promise<{ env: Env; db: D1Database; dispose(): Promise<void> }>`。

- [ ] **Step 1: 安裝相依**

```
npm i hono
npm i -D @cloudflare/workers-types miniflare@5.20260917.0-alpha concurrently
```

`miniflare` 版本要與 `node_modules/wrangler` 內附的相同(`node -p "require('miniflare/package.json').version"` 看得到現在是 `5.20260917.0-alpha`);wrangler 之後升級時同步改。

**與 spec 11.1 的差異(已依 spec 的備案條款決定)**:`@cloudflare/vitest-pool-workers` 0.22 的 peer 是 vitest `^4.1`,專案是 vitest 5,所以不裝它;改在一般 vitest(node 環境)內用 Miniflare 當函式庫取得真的 D1(`mf.getD1Database("DB")`),Hono app 以 `app.request(path, init, env)` 直接呼叫。行為等價(同一個 workerd SQLite),只是 Hono 程式跑在 Node 而非 workerd。

- [ ] **Step 2: 寫 migration**

`worker/migrations/0001_init.sql`:

```sql
-- M3-A: users, households, invites, sessions, sync storage. Timestamps are ISO strings.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  household_id TEXT,
  joined_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX users_household ON users (household_id);

CREATE TABLE households (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  last_rev INTEGER NOT NULL DEFAULT 0,
  ics_token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE invites (
  token TEXT PRIMARY KEY,
  household_id TEXT,
  created_by TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_by TEXT,
  used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX invites_creator ON invites (created_by);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE sync_rows (
  household_id TEXT NOT NULL,
  table_name TEXT NOT NULL,
  id TEXT NOT NULL,
  rev INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  data TEXT NOT NULL,
  PRIMARY KEY (household_id, table_name, id)
);
CREATE INDEX sync_rows_rev ON sync_rows (household_id, rev);

CREATE TABLE sync_unique (
  household_id TEXT NOT NULL,
  key TEXT NOT NULL,
  table_name TEXT NOT NULL,
  id TEXT NOT NULL,
  PRIMARY KEY (household_id, key)
);
CREATE INDEX sync_unique_row ON sync_unique (household_id, table_name, id);
```

- [ ] **Step 3: wrangler 設定、dev vars、gitignore**

`wrangler.jsonc`:

```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "pet-health",
  "compatibility_date": "2026-09-17",
  "main": "worker/index.ts",
  "assets": {
    "directory": "./dist",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    // API and feed routes must reach the Worker even when a static file could match.
    "run_worker_first": ["/api/*", "/ics", "/ics/*"]
  },
  "d1_databases": [
    { "binding": "DB", "database_name": "pet-health", "database_id": "00000000-0000-0000-0000-000000000000", "migrations_dir": "worker/migrations" }
  ],
  "vars": {
    "APP_ORIGIN": "https://pet-health.pet-health.workers.dev",
    "GOOGLE_CLIENT_ID": "REPLACE_WITH_GOOGLE_CLIENT_ID"
  }
}
```

`database_id` 與 `GOOGLE_CLIENT_ID` 由使用者填(Task 4 清單)。

`.dev.vars.example`:

```
APP_ORIGIN=http://localhost:5173
GOOGLE_CLIENT_ID=REPLACE_WITH_GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET=REPLACE_WITH_GOOGLE_CLIENT_SECRET
```

`.gitignore` 加一行 `.dev.vars`。

- [ ] **Step 4: Env、ids、d1 helpers**

`worker/env.ts`:

```ts
import type { SessionUser } from "./auth/session";

export interface Env {
  DB: D1Database;
  ASSETS: { fetch(request: Request): Promise<Response> };
  APP_ORIGIN: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
}

export interface Vars {
  user: SessionUser;
}

export type AppEnv = { Bindings: Env; Variables: Vars };
```

(Task 2 才建立 `auth/session.ts`;本 task 先建一個只含 `export interface SessionUser { id: string; email: string; displayName: string; householdId: string | null; joinedAt: string | null; sessionId: string }` 的檔案,Task 2 補實作。)

`worker/lib/ids.ts`:

```ts
/** 32 random bytes as base64url (43 chars): session ids, invite tokens, ics tokens. */
export function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function nowIso(): string {
  return new Date().toISOString();
}
```

`worker/lib/d1.ts`:

```ts
/** D1 allows 100 bound parameters per statement; IN (...) lists are split into chunks. */
export function chunkIn<T>(items: T[], size = 90): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function placeholders(n: number): string {
  return Array.from({ length: n }, () => "?").join(",");
}
```

- [ ] **Step 5: Hono app 與 index**

`worker/app.ts`:

```ts
import { Hono } from "hono";
import { decodeBase64Url } from "../src/domain/ics/base64url";
import type { AppEnv } from "./env";

export type App = Hono<AppEnv>;

const ICS_HEADERS = {
  "Content-Type": "text/calendar; charset=utf-8",
  "Content-Disposition": 'inline; filename="pet-health.ics"',
  "Cache-Control": "no-store",
};

export function icsResponse(ics: string): Response {
  return new Response(ics, { headers: ICS_HEADERS });
}

export function createApp(): App {
  const app = new Hono<AppEnv>();

  app.get("/api/health", (c) => c.json({ ok: true }));

  // M2: stateless echo for guests; the whole calendar travels in the query string.
  app.get("/ics", (c) => {
    const d = c.req.query("d");
    if (!d) return c.text("missing d", 400);
    try {
      return icsResponse(decodeBase64Url(d));
    } catch {
      return c.text("bad d", 400);
    }
  });

  app.notFound((c) => (c.req.path.startsWith("/api/") ? c.json({ error: "not_found" }, 404) : c.env.ASSETS.fetch(c.req.raw)));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "internal", message: err.message }, 500);
  });
  return app;
}
```

`worker/index.ts`:

```ts
// Cloudflare Worker: Hono handles /api/* and the calendar feeds, everything else is a static asset.
import { createApp } from "./app";

export default createApp();
```

- [ ] **Step 6: tsconfig.worker.json 與 scripts**

`tsconfig.worker.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "allowImportingTsExtensions": true,
    "noEmit": true,
    "baseUrl": ".",
    "paths": { "@/*": ["./src/*"] },
    "types": ["@cloudflare/workers-types", "node"]
  },
  "include": ["worker"]
}
```

`src/domain/ics/buildIcs.ts` 用 `@/` 別名,所以 `paths` 要在;`node` 型別給 `worker/test/harness.ts` 的 `node:fs`。若 `@cloudflare/workers-types` 與 `node` 型別衝突,把 `worker/test` 從 include 拿掉並在測試檔頂端加 `/// <reference types="node" />`,其餘不變。

`package.json` scripts:

```json
"dev": "concurrently -k -n web,api \"vite\" \"npm:dev:api\"",
"dev:api": "node -e \"require('fs').mkdirSync('dist',{recursive:true})\" && wrangler d1 migrations apply pet-health --local && wrangler dev --port 8787",
"build": "tsc --noEmit && vite build",
"typecheck": "tsc --noEmit && tsc -p tsconfig.worker.json",
"test": "vitest run",
"deploy": "npm run build && wrangler d1 migrations apply pet-health --remote && wrangler deploy"
```

`vite.config.ts` 加:

```ts
server: { proxy: { "/api": "http://localhost:8787", "/ics": "http://localhost:8787" } },
```

- [ ] **Step 7: vitest projects**

`vitest.config.ts`:

```ts
import path from "node:path";
import { defineConfig } from "vitest/config";

const alias = { "@": path.resolve(import.meta.dirname, "./src") };

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: { name: "src", environment: "jsdom", setupFiles: ["./src/test/setup.ts"], include: ["src/**/*.test.{ts,tsx}"] },
      },
      {
        resolve: { alias },
        test: { name: "worker", environment: "node", include: ["worker/**/*.test.ts"], testTimeout: 20_000 },
      },
    ],
  },
});
```

- [ ] **Step 8: 測試 harness**

`worker/test/harness.ts`:

```ts
import { readFileSync } from "node:fs";
import { Miniflare } from "miniflare";
import { createApp } from "../app";
import type { Env } from "../env";

const MIGRATION = new URL("../migrations/0001_init.sql", import.meta.url);

export interface TestEnv {
  env: Env;
  db: D1Database;
  app: ReturnType<typeof createApp>;
  dispose(): Promise<void>;
}

/** A real D1 (workerd SQLite) per test file; the migration is split on ';' and applied as a batch. */
export async function createTestEnv(): Promise<TestEnv> {
  const mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response(null, { status: 404 }); } }",
    d1Databases: { DB: "pet-health-test" },
  });
  const db = (await mf.getD1Database("DB")) as unknown as D1Database;
  const sql = readFileSync(MIGRATION, "utf8")
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  const statements = sql.split(";").map((s) => s.trim()).filter(Boolean);
  await db.batch(statements.map((s) => db.prepare(s)));
  const env: Env = {
    DB: db,
    ASSETS: { fetch: async () => new Response("asset", { status: 200 }) },
    APP_ORIGIN: "http://localhost:5173",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-secret",
  };
  return { env, db, app: createApp(), dispose: () => mf.dispose() };
}

/** Reads the `session=` value out of a Set-Cookie header. */
export function sessionCookieFrom(res: Response): string {
  const header = res.headers.get("set-cookie") ?? "";
  const m = /(?:^|,\s*)session=([^;]+)/.exec(header);
  if (!m) throw new Error(`no session cookie in: ${header}`);
  return m[1];
}
```

- [ ] **Step 9: 冒煙測試**

`worker/test/app.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, type TestEnv } from "./harness";

describe("app skeleton", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv();
  });
  afterAll(() => t.dispose());

  it("answers /api/health and can query D1", async () => {
    const res = await t.app.request("/api/health", {}, t.env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const row = await t.db.prepare("SELECT count(*) AS n FROM users").first<{ n: number }>();
    expect(row?.n).toBe(0);
  });

  it("keeps the stateless /ics?d= echo", async () => {
    const d = Buffer.from("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n").toString("base64url");
    const res = await t.app.request(`/ics?d=${d}`, {}, t.env);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/calendar");
    expect(await res.text()).toContain("BEGIN:VCALENDAR");
  });

  it("returns JSON 404 under /api and falls through to assets elsewhere", async () => {
    expect((await t.app.request("/api/nope", {}, t.env)).status).toBe(404);
    expect(await (await t.app.request("/anything", {}, t.env)).text()).toBe("asset");
  });
});
```

- [ ] **Step 10: 跑測試、typecheck、dry-run 部署**

Run: `npm run test -- --project worker` → 3 passed。
Run: `npm run typecheck` → 兩個 tsc 都無錯誤。
Run: `npm run test` → src 既有 189 + worker 3 全綠。
Run: `npx wrangler deploy --dry-run --outdir .wrangler/dry-run` → 成功打包(確認 hono 與 `@/` 別名都能 bundle)。若別名解析失敗,在 `wrangler.jsonc` 加 `"tsconfig": "tsconfig.worker.json"` 再試。
Run: `npm run build` → 通過(前端不受影響)。

- [ ] **Step 11: Commit**

```
git add -A
git commit -m "feat: worker API skeleton with D1 migration and a Miniflare test harness"
```

---

### Task 2: Session 層與 `/api/me`、登出

**Files:**
- Create: `worker/auth/session.ts`(取代 Task 1 的佔位), `worker/test/session.test.ts`, `src/domain/sync/types.ts`
- Modify: `worker/app.ts`

**Interfaces:**
- Produces:
  - `SessionUser { id; email; displayName; householdId: string | null; joinedAt: string | null; sessionId: string }`
  - `createSession(db: D1Database, userId: string): Promise<string>`(回 session id)
  - `deleteSession(db, id): Promise<void>`
  - `setSessionCookie(c, id)`、`clearSessionCookie(c)`(依 `c.env.APP_ORIGIN` 是否 https 決定 `Secure`)
  - `requireSession: MiddlewareHandler<AppEnv>`(cookie 或 Bearer;401 `{ error: "unauthorized" }`)
  - `requireHousehold: MiddlewareHandler<AppEnv>`(403 `{ error: "no_household" }`)
  - `loadAccount(db, user): Promise<AccountInfo>`(`GET /api/me` 的回應,Task 4 加 `icsToken`)
  - `src/domain/sync/types.ts`:`AccountInfo`、`ApiErrorBody`
  - 測試 helper:`seedUser(db, { id?, sub?, email?, name? })`、`signedInHeaders(db, userId)` 在 harness 加

- [ ] **Step 1: 共用型別**

`src/domain/sync/types.ts`(Task 6 再加同步型別):

```ts
export interface AccountUser {
  id: string;
  email: string;
  displayName: string;
}

export interface AccountHousehold {
  id: string;
  name: string;
  joinedAt: string;
  icsToken: string;
}

/** GET /api/me */
export interface AccountInfo {
  user: AccountUser;
  household: AccountHousehold | null;
}

/** Every non-2xx API response body. */
export interface ApiErrorBody {
  error: string;
  message?: string;
}
```

- [ ] **Step 2: 失敗測試**

`worker/test/session.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, seedUser, sessionCookieFrom, type TestEnv } from "./harness";
import { createSession } from "../auth/session";

describe("sessions", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "u1", email: "a@example.com", name: "Amy" });
  });
  afterAll(() => t.dispose());

  it("rejects a missing or unknown session", async () => {
    expect((await t.app.request("/api/me", {}, t.env)).status).toBe(401);
    const res = await t.app.request("/api/me", { headers: { Cookie: "session=nope" } }, t.env);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });

  it("accepts the cookie and the Bearer header alike", async () => {
    const id = await createSession(t.db, "u1");
    const viaCookie = await t.app.request("/api/me", { headers: { Cookie: `session=${id}` } }, t.env);
    expect(viaCookie.status).toBe(200);
    expect(await viaCookie.json()).toEqual({ user: { id: "u1", email: "a@example.com", displayName: "Amy" }, household: null });
    const viaBearer = await t.app.request("/api/me", { headers: { Authorization: `Bearer ${id}` } }, t.env);
    expect(viaBearer.status).toBe(200);
  });

  it("expires after 30 days and slides while used", async () => {
    const id = await createSession(t.db, "u1");
    await t.db.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?").bind("2000-01-01T00:00:00.000Z", id).run();
    expect((await t.app.request("/api/me", { headers: { Cookie: `session=${id}` } }, t.env)).status).toBe(401);
    expect(await t.db.prepare("SELECT count(*) AS n FROM sessions WHERE id = ?").bind(id).first<{ n: number }>()).toEqual({ n: 0 });

    const fresh = await createSession(t.db, "u1");
    const before = await t.db.prepare("SELECT last_seen_at FROM sessions WHERE id = ?").bind(fresh).first<{ last_seen_at: string }>();
    await new Promise((r) => setTimeout(r, 5));
    await t.app.request("/api/me", { headers: { Cookie: `session=${fresh}` } }, t.env);
    const after = await t.db.prepare("SELECT last_seen_at FROM sessions WHERE id = ?").bind(fresh).first<{ last_seen_at: string }>();
    expect(after!.last_seen_at > before!.last_seen_at).toBe(true);
  });

  it("logout deletes only this session and clears the cookie", async () => {
    const a = await createSession(t.db, "u1");
    const b = await createSession(t.db, "u1");
    const res = await t.app.request("/api/auth/logout", { method: "POST", headers: { Cookie: `session=${a}` } }, t.env);
    expect(res.status).toBe(204);
    expect(res.headers.get("set-cookie")).toMatch(/session=;.*Max-Age=0/);
    expect((await t.app.request("/api/me", { headers: { Cookie: `session=${a}` } }, t.env)).status).toBe(401);
    expect((await t.app.request("/api/me", { headers: { Cookie: `session=${b}` } }, t.env)).status).toBe(200);
  });

  it("sessionCookieFrom reads what setSessionCookie writes", () => {
    const res = new Response(null, { headers: { "set-cookie": "session=abc; Path=/; HttpOnly" } });
    expect(sessionCookieFrom(res)).toBe("abc");
  });
});
```

harness 加:

```ts
export async function seedUser(db: D1Database, u: { id: string; sub?: string; email?: string; name?: string; householdId?: string }): Promise<void> {
  await db
    .prepare("INSERT INTO users (id, google_sub, email, display_name, household_id, joined_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(u.id, u.sub ?? `sub-${u.id}`, u.email ?? `${u.id}@example.com`, u.name ?? u.id, u.householdId ?? null, u.householdId ? "2026-09-01T00:00:00.000Z" : null, "2026-09-01T00:00:00.000Z")
    .run();
}

export async function signedInHeaders(db: D1Database, userId: string): Promise<{ Cookie: string }> {
  return { Cookie: `session=${await createSession(db, userId)}` };
}
```

(harness 頂端 `import { createSession } from "../auth/session";`。)

- [ ] **Step 3: 跑測試確認失敗**

Run: `npm run test -- --project worker session` → 失敗(`createSession` 不存在 / 404)。

- [ ] **Step 4: 實作 session.ts**

`worker/auth/session.ts`:

```ts
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AccountInfo } from "../../src/domain/sync/types";
import type { AppEnv } from "../env";
import { nowIso, randomToken } from "../lib/ids";

export const SESSION_COOKIE = "session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  householdId: string | null;
  joinedAt: string | null;
  sessionId: string;
}

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  household_id: string | null;
  joined_at: string | null;
}

export async function createSession(db: D1Database, userId: string): Promise<string> {
  const id = randomToken();
  const now = new Date();
  await db
    .prepare("INSERT INTO sessions (id, user_id, expires_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)")
    .bind(id, userId, new Date(now.getTime() + SESSION_TTL_MS).toISOString(), now.toISOString(), now.toISOString())
    .run();
  return id;
}

export async function deleteSession(db: D1Database, id: string): Promise<void> {
  await db.prepare("DELETE FROM sessions WHERE id = ?").bind(id).run();
}

function secure(c: Context<AppEnv>): boolean {
  return c.env.APP_ORIGIN.startsWith("https://");
}

export function setSessionCookie(c: Context<AppEnv>, id: string): void {
  setCookie(c, SESSION_COOKIE, id, { httpOnly: true, secure: secure(c), sameSite: "Lax", path: "/", maxAge: SESSION_TTL_MS / 1000 });
}

export function clearSessionCookie(c: Context<AppEnv>): void {
  deleteCookie(c, SESSION_COOKIE, { path: "/", secure: secure(c) });
}

/** Cookie first (PWA), then Authorization: Bearer (reserved for the native wrapper). */
function sessionIdFrom(c: Context<AppEnv>): string | undefined {
  const cookie = getCookie(c, SESSION_COOKIE);
  if (cookie) return cookie;
  const auth = c.req.header("Authorization");
  return auth?.startsWith("Bearer ") ? auth.slice(7).trim() : undefined;
}

export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const id = sessionIdFrom(c);
  if (!id) return c.json({ error: "unauthorized" }, 401);
  const row = await c.env.DB.prepare(
    "SELECT s.expires_at, u.id, u.email, u.display_name, u.household_id, u.joined_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?",
  )
    .bind(id)
    .first<UserRow & { expires_at: string }>();
  if (!row) return c.json({ error: "unauthorized" }, 401);
  const now = nowIso();
  if (row.expires_at < now) {
    await deleteSession(c.env.DB, id);
    return c.json({ error: "unauthorized" }, 401);
  }
  await c.env.DB.prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?")
    .bind(now, new Date(Date.now() + SESSION_TTL_MS).toISOString(), id)
    .run();
  c.set("user", { id: row.id, email: row.email, displayName: row.display_name, householdId: row.household_id, joinedAt: row.joined_at, sessionId: id });
  await next();
};

export const requireHousehold: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get("user").householdId) return c.json({ error: "no_household" }, 403);
  await next();
};

export async function loadAccount(db: D1Database, user: SessionUser): Promise<AccountInfo> {
  const base = { user: { id: user.id, email: user.email, displayName: user.displayName } };
  if (!user.householdId || !user.joinedAt) return { ...base, household: null };
  const h = await db.prepare("SELECT id, name, ics_token FROM households WHERE id = ?").bind(user.householdId).first<{ id: string; name: string; ics_token: string }>();
  if (!h) return { ...base, household: null };
  return { ...base, household: { id: h.id, name: h.name, joinedAt: user.joinedAt, icsToken: h.ics_token } };
}
```

`worker/app.ts` 在 `/api/health` 之後加:

```ts
app.get("/api/me", requireSession, async (c) => c.json(await loadAccount(c.env.DB, c.get("user"))));
app.post("/api/auth/logout", requireSession, async (c) => {
  await deleteSession(c.env.DB, c.get("user").sessionId);
  clearSessionCookie(c);
  return c.body(null, 204);
});
```

(`import { clearSessionCookie, deleteSession, loadAccount, requireSession } from "./auth/session";`)

- [ ] **Step 5: 跑測試通過**

Run: `npm run test -- --project worker session` → 5 passed。`npm run typecheck` 無錯。

- [ ] **Step 6: Commit**

```
git add -A
git commit -m "feat: session middleware with cookie or bearer, /api/me and logout"
```

---

### Task 3: Google 登入(授權碼流程)

**Files:**
- Create: `worker/auth/google.ts`, `worker/test/google.test.ts`
- Modify: `worker/app.ts`

**Interfaces:**
- Produces: `googleStart(c)`、`googleCallback(c)` handlers;`safeReturnPath(raw: string | undefined): string`(只接受 `/` 開頭、非 `//` 開頭、只含 `[A-Za-z0-9_\-./?=&%]` 的路徑,否則 `/`);`STATE_COOKIE = "oauth_state"`。
- Consumes: `createSession`、`setSessionCookie`(Task 2)、`randomToken`。

- [ ] **Step 1: 失敗測試**

`worker/test/google.test.ts`:

```ts
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestEnv, sessionCookieFrom, type TestEnv } from "./harness";
import { safeReturnPath } from "../auth/google";

function idToken(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "RS256" })}.${b64(payload)}.sig`;
}

function googleOk(payload: Record<string, unknown>) {
  return vi.fn(async () => new Response(JSON.stringify({ id_token: idToken(payload) }), { status: 200, headers: { "content-type": "application/json" } }));
}

const validPayload = { iss: "https://accounts.google.com", aud: "test-client-id", exp: Math.floor(Date.now() / 1000) + 3600, sub: "g-123", email: "amy@gmail.com", name: "Amy" };

describe("google login", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv();
  });
  afterAll(() => t.dispose());
  afterEach(() => vi.unstubAllGlobals());

  it("start redirects to Google with a state cookie and a validated return path", async () => {
    const res = await t.app.request("/api/auth/google/start?return=/join/abc", {}, t.env);
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.origin).toBe("https://accounts.google.com");
    expect(loc.searchParams.get("client_id")).toBe("test-client-id");
    expect(loc.searchParams.get("redirect_uri")).toBe("http://localhost:5173/api/auth/google/callback");
    expect(loc.searchParams.get("scope")).toBe("openid email profile");
    const state = loc.searchParams.get("state")!;
    expect(res.headers.get("set-cookie")).toContain(`oauth_state=${state}|/join/abc`);
  });

  it("safeReturnPath falls back to / for anything not a same-origin path", () => {
    expect(safeReturnPath("/more/account")).toBe("/more/account");
    expect(safeReturnPath("//evil.com")).toBe("/");
    expect(safeReturnPath("https://evil.com")).toBe("/");
    expect(safeReturnPath(undefined)).toBe("/");
    expect(safeReturnPath("/x?a=1&b=2")).toBe("/x?a=1&b=2");
    expect(safeReturnPath("/x<script>")).toBe("/");
  });

  it("callback with a wrong state redirects to the account page with login=error", async () => {
    const res = await t.app.request("/api/auth/google/callback?code=c&state=other", { headers: { Cookie: "oauth_state=right|/" } }, t.env);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("http://localhost:5173/more/account?login=error");
  });

  it("callback creates the user, a session cookie, and returns to the requested path", async () => {
    vi.stubGlobal("fetch", googleOk(validPayload));
    const res = await t.app.request("/api/auth/google/callback?code=c&state=s1", { headers: { Cookie: "oauth_state=s1|/join/abc" } }, t.env);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("http://localhost:5173/join/abc?login=ok");
    const cookie = sessionCookieFrom(res);
    expect(res.headers.get("set-cookie")).toMatch(/oauth_state=;.*Max-Age=0/);
    const me = await t.app.request("/api/me", { headers: { Cookie: `session=${cookie}` } }, t.env);
    expect(await me.json()).toMatchObject({ user: { email: "amy@gmail.com", displayName: "Amy" }, household: null });
  });

  it("the same google sub logs into the same user and refreshes name/email", async () => {
    vi.stubGlobal("fetch", googleOk({ ...validPayload, name: "Amy L", email: "amy2@gmail.com" }));
    const res = await t.app.request("/api/auth/google/callback?code=c&state=s2", { headers: { Cookie: "oauth_state=s2|/" } }, t.env);
    const me = await t.app.request("/api/me", { headers: { Cookie: `session=${sessionCookieFrom(res)}` } }, t.env);
    const body = (await me.json()) as { user: { id: string; displayName: string; email: string } };
    expect(body.user).toMatchObject({ displayName: "Amy L", email: "amy2@gmail.com" });
    const n = await t.db.prepare("SELECT count(*) AS n FROM users").first<{ n: number }>();
    expect(n?.n).toBe(1);
  });

  it("rejects an id token with the wrong audience or an expired one", async () => {
    for (const bad of [{ ...validPayload, aud: "other" }, { ...validPayload, exp: 1 }, { ...validPayload, iss: "https://evil" }]) {
      vi.stubGlobal("fetch", googleOk(bad));
      const res = await t.app.request("/api/auth/google/callback?code=c&state=s3", { headers: { Cookie: "oauth_state=s3|/" } }, t.env);
      expect(res.headers.get("location")).toBe("http://localhost:5173/more/account?login=error");
    }
  });

  it("a failed token exchange also lands on login=error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 400 })));
    const res = await t.app.request("/api/auth/google/callback?code=c&state=s4", { headers: { Cookie: "oauth_state=s4|/" } }, t.env);
    expect(res.headers.get("location")).toBe("http://localhost:5173/more/account?login=error");
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npm run test -- --project worker google` → 失敗。

- [ ] **Step 3: 實作 google.ts**

`worker/auth/google.ts`:

```ts
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../env";
import { nowIso, randomToken } from "../lib/ids";
import { createSession, setSessionCookie } from "./session";

export const STATE_COOKIE = "oauth_state";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CALLBACK_PATH = "/api/auth/google/callback";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

/** Only a same-origin path may be a post-login destination. */
export function safeReturnPath(raw: string | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  return /^[A-Za-z0-9_\-./?=&%]+$/.test(raw) ? raw : "/";
}

function secure(c: Context<AppEnv>): boolean {
  return c.env.APP_ORIGIN.startsWith("https://");
}

function errorRedirect(c: Context<AppEnv>): Response {
  deleteCookie(c, STATE_COOKIE, { path: "/" });
  return c.redirect(`${c.env.APP_ORIGIN}/more/account?login=error`, 302);
}

export async function googleStart(c: Context<AppEnv>): Promise<Response> {
  const state = randomToken();
  const ret = safeReturnPath(c.req.query("return"));
  setCookie(c, STATE_COOKIE, `${state}|${ret}`, { httpOnly: true, secure: secure(c), sameSite: "Lax", path: "/", maxAge: 600 });
  const url = new URL(AUTH_URL);
  url.searchParams.set("client_id", c.env.GOOGLE_CLIENT_ID);
  url.searchParams.set("redirect_uri", `${c.env.APP_ORIGIN}${CALLBACK_PATH}`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  return c.redirect(url.toString(), 302);
}

interface IdTokenPayload {
  iss?: string;
  aud?: string;
  exp?: number;
  sub?: string;
  email?: string;
  name?: string;
}

/**
 * The id_token comes straight from Google's token endpoint over TLS, so its signature is not
 * re-verified here (OIDC Core 3.1.3.7 allows this). A token handed in by a client must be verified
 * against Google's JWKS instead; that endpoint does not exist yet.
 */
function parseIdToken(token: string, clientId: string): IdTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  let payload: IdTokenPayload;
  try {
    payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))) as IdTokenPayload;
  } catch {
    return null;
  }
  if (!payload.iss || !ISSUERS.has(payload.iss)) return null;
  if (payload.aud !== clientId) return null;
  if (typeof payload.exp !== "number" || payload.exp * 1000 < Date.now()) return null;
  if (!payload.sub || !payload.email) return null;
  return payload;
}

export async function googleCallback(c: Context<AppEnv>): Promise<Response> {
  const code = c.req.query("code");
  const state = c.req.query("state");
  const cookie = getCookie(c, STATE_COOKIE);
  if (!code || !state || !cookie) return errorRedirect(c);
  const sep = cookie.indexOf("|");
  if (sep < 0 || cookie.slice(0, sep) !== state) return errorRedirect(c);
  const ret = safeReturnPath(cookie.slice(sep + 1));

  const tokenRes = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: c.env.GOOGLE_CLIENT_ID,
      client_secret: c.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${c.env.APP_ORIGIN}${CALLBACK_PATH}`,
      grant_type: "authorization_code",
    }),
  });
  if (!tokenRes.ok) return errorRedirect(c);
  const tokens = (await tokenRes.json().catch(() => null)) as { id_token?: string } | null;
  const payload = tokens?.id_token ? parseIdToken(tokens.id_token, c.env.GOOGLE_CLIENT_ID) : null;
  if (!payload) return errorRedirect(c);

  const now = nowIso();
  const name = payload.name?.trim() || payload.email!.split("@")[0];
  await c.env.DB.prepare(
    "INSERT INTO users (id, google_sub, email, display_name, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(google_sub) DO UPDATE SET email = excluded.email, display_name = excluded.display_name",
  )
    .bind(crypto.randomUUID(), payload.sub, payload.email, name, now)
    .run();
  const user = await c.env.DB.prepare("SELECT id FROM users WHERE google_sub = ?").bind(payload.sub).first<{ id: string }>();
  if (!user) return errorRedirect(c);

  const sessionId = await createSession(c.env.DB, user.id);
  deleteCookie(c, STATE_COOKIE, { path: "/" });
  setSessionCookie(c, sessionId);
  return c.redirect(`${c.env.APP_ORIGIN}${ret}${ret.includes("?") ? "&" : "?"}login=ok`, 302);
}
```

`worker/app.ts` 加:

```ts
app.get("/api/auth/google/start", googleStart);
app.get("/api/auth/google/callback", googleCallback);
```

- [ ] **Step 4: 跑測試通過**

Run: `npm run test -- --project worker google` → 7 passed。`npm run typecheck` 無錯。

- [ ] **Step 5: Commit**

```
git add -A
git commit -m "feat: google sign-in with the authorization code flow"
```

---
### Task 4: `api.ts`、最小帳號頁,部署與實測 1(規劃文件 16.9)

**Files:**
- Create: `src/data/api.ts`, `src/data/api.test.ts`, `src/pages/more/AccountPage.tsx`(最小版,Task 15 擴充)
- Modify: `src/app/router.tsx`, `src/pages/MorePage.tsx`

**Interfaces:**
- Produces:
  - `class ApiError extends Error { status: number; code: string }`、`class NetworkError extends Error`
  - `api.get<T>(path): Promise<T>`、`api.post<T>(path, body?): Promise<T>`、`api.delete<T>(path): Promise<T>`(204 回 `undefined`)
  - `setBearerToken(token: string | undefined)`(PWA 期間不呼叫)
  - `setUnauthorizedHandler(fn: (() => void) | undefined)`(401 時呼叫,仍會丟 `ApiError`)
  - `isOffline(err: unknown): boolean`(`NetworkError` 或 `navigator.onLine === false`)

- [ ] **Step 1: 失敗測試**

`src/data/api.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, NetworkError, setBearerToken, setUnauthorizedHandler } from "@/data/api";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("api", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setBearerToken(undefined);
    setUnauthorizedHandler(undefined);
  });

  it("gets JSON with same-origin credentials", async () => {
    const fetchMock = vi.fn(async () => json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await api.get<{ ok: boolean }>("/api/health")).toEqual({ ok: true });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.credentials).toBe("same-origin");
    expect(init.method).toBe("GET");
  });

  it("posts a JSON body and returns undefined on 204", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await api.post("/api/auth/logout")).toBeUndefined();
    const fetchMock2 = vi.fn(async () => json({ id: "h1" }));
    vi.stubGlobal("fetch", fetchMock2);
    await api.post("/api/households", { name: "家" });
    const [, init] = fetchMock2.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.body).toBe(JSON.stringify({ name: "家" }));
    expect((init.headers as Record<string, string>)["content-type"]).toBe("application/json");
  });

  it("throws ApiError with the server code and calls the 401 handler", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "unauthorized" }, 401)));
    await expect(api.get("/api/me")).rejects.toMatchObject({ status: 401, code: "unauthorized" });
    expect(handler).toHaveBeenCalledOnce();
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "no_household", message: "x" }, 403)));
    const err = await api.get("/api/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("no_household");
  });

  it("non-JSON responses (SPA fallback, proxies) and fetch failures are NetworkError", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } })));
    await expect(api.get("/api/me")).rejects.toBeInstanceOf(NetworkError);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(api.get("/api/me")).rejects.toBeInstanceOf(NetworkError);
  });

  it("sends the bearer token when one is set", async () => {
    const fetchMock = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", fetchMock);
    setBearerToken("tok");
    await api.get("/api/me");
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npm run test -- --project src api.test` → 失敗(模組不存在)。

- [ ] **Step 3: 實作 api.ts**

`src/data/api.ts`:

```ts
import type { ApiErrorBody } from "@/domain/sync/types";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "ApiError";
  }
}

/** fetch itself failed, or the response was not the API (offline, SPA fallback, captive portal). */
export class NetworkError extends Error {
  constructor(message = "network") {
    super(message);
    this.name = "NetworkError";
  }
}

let bearer: string | undefined;
let onUnauthorized: (() => void) | undefined;

/** Reserved for the native wrapper: the session id travels in a header instead of the cookie. */
export function setBearerToken(token: string | undefined): void {
  bearer = token;
}

export function setUnauthorizedHandler(fn: (() => void) | undefined): void {
  onUnauthorized = fn;
}

export function isOffline(err: unknown): boolean {
  return err instanceof NetworkError || (typeof navigator !== "undefined" && navigator.onLine === false);
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  let res: Response;
  try {
    res = await fetch(path, { method, headers, credentials: "same-origin", body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (err) {
    throw new NetworkError(err instanceof Error ? err.message : "network");
  }
  if (res.status === 204) return undefined as T;
  const isJson = (res.headers.get("content-type") ?? "").includes("application/json");
  if (!isJson) throw new NetworkError(`non-json ${res.status}`);
  if (!res.ok) {
    const b = (await res.json().catch(() => ({}))) as Partial<ApiErrorBody>;
    if (res.status === 401) onUnauthorized?.();
    throw new ApiError(res.status, b.error ?? "unknown", b.message);
  }
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  delete: <T>(path: string) => request<T>("DELETE", path),
};
```

- [ ] **Step 4: 跑測試通過**

Run: `npm run test -- --project src api.test` → 5 passed。

- [ ] **Step 5: 最小帳號頁**

`src/pages/more/AccountPage.tsx`(暫時版:只為實測 1 服務,Task 15 整個換掉):

```tsx
import { LogIn } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { TopBar } from "@/app/TopBar";
import { Button } from "@/components/ui/button";
import { api, ApiError, NetworkError } from "@/data/api";
import type { AccountInfo } from "@/domain/sync/types";

type State = { kind: "loading" } | { kind: "signedOut" } | { kind: "offline" } | { kind: "signedIn"; info: AccountInfo };

export default function AccountPage() {
  const [params] = useSearchParams();
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    api
      .get<AccountInfo>("/api/me")
      .then((info) => setState({ kind: "signedIn", info }))
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) setState({ kind: "signedOut" });
        else if (err instanceof NetworkError) setState({ kind: "offline" });
        else throw err;
      });
  }, []);

  function signIn() {
    window.location.assign(`/api/auth/google/start?return=${encodeURIComponent("/more/account")}`);
  }

  return (
    <>
      <TopBar title="帳號與同步" back />
      <main className="space-y-4 px-4">
        {params.get("login") === "error" && (
          <p role="alert" className="rounded-control bg-destructive/10 p-3 text-sm text-destructive">
            登入失敗,請再試一次。
          </p>
        )}
        <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
          {state.kind === "loading" && <p className="text-sm text-muted-foreground">讀取中…</p>}
          {state.kind === "offline" && <p className="text-sm text-muted-foreground">目前無法連線,資料仍在這台手機上。</p>}
          {state.kind === "signedOut" && (
            <>
              <p className="text-sm text-muted-foreground">資料仍在這台手機上。登入後可以與家人共用;只取 Google 帳號的名稱與 Email。</p>
              <Button className="h-12 w-full rounded-pill text-base font-semibold" onClick={signIn}>
                <LogIn size={18} aria-hidden="true" />
                用 Google 登入
              </Button>
            </>
          )}
          {state.kind === "signedIn" && (
            <p className="text-sm">
              已登入:{state.info.user.displayName}({state.info.user.email})
            </p>
          )}
        </section>
      </main>
    </>
  );
}
```

`src/app/router.tsx`:加 `const AccountPage = lazy(() => import("@/pages/more/AccountPage"));` 與 `{ path: "account", element: <AccountPage /> }`。
`src/pages/MorePage.tsx`:`ROWS` 最前面加 `{ to: "/more/account", label: "帳號與同步", icon: UserRound, hint: "登入後與家人共用資料" }`(lucide `UserRound`)。Task 15 會把副標改成動態。

- [ ] **Step 6: 驗證並 commit**

Run: `npm run typecheck && npm run test && npm run build` → 全綠。

```
git add -A
git commit -m "feat: api client and a minimal account page for the sign-in spike"
```

- [ ] **Step 7: 使用者步驟清單(不由執行者做,原文回報)**

回報以下清單給使用者;執行者繼續 Task 5,不等結果:

1. Google Cloud 主控台 → 建專案「pet-health」→「API 和服務 → OAuth 同意畫面」:使用者類型「外部」、狀態「測試中」,測試使用者加入自己與家人的 Gmail。
2. 「憑證 → 建立憑證 → OAuth 用戶端 ID」:類型「網頁應用程式」,已授權的重新導向 URI 填兩個:`http://localhost:8787/api/auth/google/callback`、`https://pet-health.pet-health.workers.dev/api/auth/google/callback`。
3. 把用戶端 ID 填進 `wrangler.jsonc` 的 `vars.GOOGLE_CLIENT_ID`;複製 `.dev.vars.example` 為 `.dev.vars` 填入 ID 與密鑰;`npx wrangler secret put GOOGLE_CLIENT_SECRET` 貼上密鑰。
4. `npx wrangler d1 create pet-health` → 把輸出的 `database_id` 填進 `wrangler.jsonc`。
5. `npm run deploy`(會先套 remote migration)。
6. **實測 1**:iPhone 主畫面 App → 更多 → 帳號與同步 → 用 Google 登入 → 完成後是否回到主畫面 App 且畫面顯示「已登入:名稱」。若回到 Safari 而非 App,或回到 App 後仍顯示登入按鈕(cookie 沒帶回),告知結果;Task 15 的文案會依此調整為「請在 Safari 開啟本頁登入」。

---

### Task 5: 家庭 API(建立、成員、離開、刪除、重設訂閱代碼)

**Files:**
- Create: `worker/households/routes.ts`, `worker/test/households.test.ts`
- Modify: `worker/app.ts`

**Interfaces:**
- Produces: `householdRoutes: Hono<AppEnv>`(掛在 `/api/households`);`createHousehold(db, userId, name): Promise<AccountHousehold>`(供 invites 的 `new` 模式共用)。
- 錯誤碼:`already_in_household`(409)、`last_member`(409)、`not_last_member`(409)、`bad_request`(400)。

- [ ] **Step 1: 失敗測試**

`worker/test/households.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

async function json(res: Response) {
  return res.json() as Promise<Record<string, unknown>>;
}

describe("households", () => {
  let t: TestEnv;
  let amy: { Cookie: string };
  let bob: { Cookie: string };
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "amy", name: "Amy" });
    await seedUser(t.db, { id: "bob", name: "Bob" });
    amy = await signedInHeaders(t.db, "amy");
    bob = await signedInHeaders(t.db, "bob");
  });
  afterAll(() => t.dispose());

  it("requires a household for member routes", async () => {
    const res = await t.app.request("/api/households/members", { headers: amy }, t.env);
    expect(res.status).toBe(403);
    expect(await json(res)).toEqual({ error: "no_household" });
  });

  it("creates a household once per user and shows it in /api/me", async () => {
    const res = await t.app.request("/api/households", { method: "POST", headers: { ...amy, "content-type": "application/json" }, body: JSON.stringify({ name: "我們家" }) }, t.env);
    expect(res.status).toBe(201);
    const body = (await json(res)) as { household: { id: string; name: string; icsToken: string; joinedAt: string } };
    expect(body.household.name).toBe("我們家");
    expect(body.household.icsToken).toHaveLength(43);
    const me = (await json(await t.app.request("/api/me", { headers: amy }, t.env))) as { household: { id: string } };
    expect(me.household.id).toBe(body.household.id);
    const again = await t.app.request("/api/households", { method: "POST", headers: { ...amy, "content-type": "application/json" }, body: JSON.stringify({ name: "x" }) }, t.env);
    expect(again.status).toBe(409);
    expect(await json(again)).toEqual({ error: "already_in_household" });
  });

  it("rejects an empty or too long name", async () => {
    for (const name of ["", "   ", "x".repeat(21)]) {
      const res = await t.app.request("/api/households", { method: "POST", headers: { ...bob, "content-type": "application/json" }, body: JSON.stringify({ name }) }, t.env);
      expect(res.status).toBe(400);
    }
  });

  it("lists members with name, email and joinedAt", async () => {
    const res = await t.app.request("/api/households/members", { headers: amy }, t.env);
    expect(res.status).toBe(200);
    const members = (await res.json()) as { id: string; displayName: string; email: string; joinedAt: string }[];
    expect(members).toHaveLength(1);
    expect(members[0]).toMatchObject({ id: "amy", displayName: "Amy", email: "amy@example.com" });
    expect(members[0].joinedAt).toMatch(/^\d{4}-/);
  });

  it("the last member cannot leave, but can delete the household with all its rows", async () => {
    const leave = await t.app.request("/api/households/leave", { method: "POST", headers: amy }, t.env);
    expect(leave.status).toBe(409);
    expect(await json(leave)).toEqual({ error: "last_member" });

    const me = (await json(await t.app.request("/api/me", { headers: amy }, t.env))) as { household: { id: string } };
    const hid = me.household.id;
    await t.db.batch([
      t.db.prepare("INSERT INTO sync_rows (household_id, table_name, id, rev, updated_at, data) VALUES (?, 'pets', 'p1', 1, '2026-09-01T00:00:00.000Z', '{}')").bind(hid),
      t.db.prepare("INSERT INTO sync_unique (household_id, key, table_name, id) VALUES (?, 'k', 'records', 'r1')").bind(hid),
      t.db.prepare("INSERT INTO invites (token, household_id, created_by, expires_at) VALUES ('tok', ?, 'amy', '2099-01-01T00:00:00.000Z')").bind(hid),
    ]);
    const del = await t.app.request("/api/households", { method: "DELETE", headers: amy }, t.env);
    expect(del.status).toBe(204);
    for (const table of ["sync_rows", "sync_unique", "invites", "households"]) {
      const n = await t.db.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>();
      expect(n?.n, table).toBe(0);
    }
    const after = (await json(await t.app.request("/api/me", { headers: amy }, t.env))) as { household: unknown };
    expect(after.household).toBeNull();
  });

  it("a member of a two-person household can leave; delete is refused while others remain", async () => {
    const created = (await json(await t.app.request("/api/households", { method: "POST", headers: { ...amy, "content-type": "application/json" }, body: JSON.stringify({ name: "二人" }) }, t.env))) as { household: { id: string } };
    await t.db.prepare("UPDATE users SET household_id = ?, joined_at = ? WHERE id = 'bob'").bind(created.household.id, "2026-09-02T00:00:00.000Z").run();
    const del = await t.app.request("/api/households", { method: "DELETE", headers: amy }, t.env);
    expect(del.status).toBe(409);
    expect(await json(del)).toEqual({ error: "not_last_member" });
    const leave = await t.app.request("/api/households/leave", { method: "POST", headers: bob }, t.env);
    expect(leave.status).toBe(204);
    const bobMe = (await json(await t.app.request("/api/me", { headers: bob }, t.env))) as { household: unknown };
    expect(bobMe.household).toBeNull();
    const members = (await (await t.app.request("/api/households/members", { headers: amy }, t.env)).json()) as unknown[];
    expect(members).toHaveLength(1);
  });

  it("resets the ics token and reports the new one", async () => {
    const before = (await json(await t.app.request("/api/me", { headers: amy }, t.env))) as { household: { icsToken: string } };
    const res = await t.app.request("/api/households/ics-token/reset", { method: "POST", headers: amy }, t.env);
    expect(res.status).toBe(200);
    const body = (await json(res)) as { icsToken: string };
    expect(body.icsToken).toHaveLength(43);
    expect(body.icsToken).not.toBe(before.household.icsToken);
    const after = (await json(await t.app.request("/api/me", { headers: amy }, t.env))) as { household: { icsToken: string } };
    expect(after.household.icsToken).toBe(body.icsToken);
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npm run test -- --project worker households` → 失敗。

- [ ] **Step 3: 實作 routes.ts**

`worker/households/routes.ts`:

```ts
import { Hono } from "hono";
import type { AccountHousehold } from "../../src/domain/sync/types";
import { requireHousehold, requireSession } from "../auth/session";
import type { AppEnv } from "../env";
import { nowIso, randomToken } from "../lib/ids";

export const HOUSEHOLD_NAME_MAX = 20;

export function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim();
  return name.length === 0 || name.length > HOUSEHOLD_NAME_MAX ? null : name;
}

/** Creates the household and moves the user into it; the caller has checked the user has none. */
export async function createHousehold(db: D1Database, userId: string, name: string): Promise<AccountHousehold> {
  const id = crypto.randomUUID();
  const icsToken = randomToken();
  const now = nowIso();
  await db.batch([
    db.prepare("INSERT INTO households (id, name, last_rev, ics_token, created_at) VALUES (?, ?, 0, ?, ?)").bind(id, name, icsToken, now),
    db.prepare("UPDATE users SET household_id = ?, joined_at = ? WHERE id = ?").bind(id, now, userId),
  ]);
  return { id, name, joinedAt: now, icsToken };
}

async function memberCount(db: D1Database, householdId: string): Promise<number> {
  const row = await db.prepare("SELECT count(*) AS n FROM users WHERE household_id = ?").bind(householdId).first<{ n: number }>();
  return row?.n ?? 0;
}

export const householdRoutes = new Hono<AppEnv>();
householdRoutes.use("*", requireSession);

householdRoutes.post("/", async (c) => {
  const user = c.get("user");
  if (user.householdId) return c.json({ error: "already_in_household" }, 409);
  const body = (await c.req.json().catch(() => ({}))) as { name?: unknown };
  const name = cleanName(body.name);
  if (!name) return c.json({ error: "bad_request", message: "name" }, 400);
  const household = await createHousehold(c.env.DB, user.id, name);
  return c.json({ household }, 201);
});

householdRoutes.get("/members", requireHousehold, async (c) => {
  const { results } = await c.env.DB.prepare("SELECT id, display_name, email, joined_at FROM users WHERE household_id = ? ORDER BY joined_at")
    .bind(c.get("user").householdId)
    .all<{ id: string; display_name: string; email: string; joined_at: string }>();
  return c.json(results.map((r) => ({ id: r.id, displayName: r.display_name, email: r.email, joinedAt: r.joined_at })));
});

householdRoutes.post("/leave", requireHousehold, async (c) => {
  const user = c.get("user");
  if ((await memberCount(c.env.DB, user.householdId!)) <= 1) return c.json({ error: "last_member" }, 409);
  await c.env.DB.prepare("UPDATE users SET household_id = NULL, joined_at = NULL WHERE id = ?").bind(user.id).run();
  return c.body(null, 204);
});

householdRoutes.delete("/", requireHousehold, async (c) => {
  const user = c.get("user");
  const hid = user.householdId!;
  if ((await memberCount(c.env.DB, hid)) > 1) return c.json({ error: "not_last_member" }, 409);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sync_rows WHERE household_id = ?").bind(hid),
    c.env.DB.prepare("DELETE FROM sync_unique WHERE household_id = ?").bind(hid),
    c.env.DB.prepare("DELETE FROM invites WHERE household_id = ? OR created_by = ?").bind(hid, user.id),
    c.env.DB.prepare("UPDATE users SET household_id = NULL, joined_at = NULL WHERE household_id = ?").bind(hid),
    c.env.DB.prepare("DELETE FROM households WHERE id = ?").bind(hid),
  ]);
  return c.body(null, 204);
});

householdRoutes.post("/ics-token/reset", requireHousehold, async (c) => {
  const icsToken = randomToken();
  await c.env.DB.prepare("UPDATE households SET ics_token = ? WHERE id = ?").bind(icsToken, c.get("user").householdId).run();
  return c.json({ icsToken });
});
```

`worker/app.ts`:`app.route("/api/households", householdRoutes);`(放在 `/api/me` 之後;Task 6 的 invites 路由也掛在同一個 Hono 下,所以 `householdRoutes` 的 `use("*", requireSession)` 對它們一樣生效)。

- [ ] **Step 4: 跑測試通過**

Run: `npm run test -- --project worker households` → 7 passed。`npm run typecheck` 無錯。

- [ ] **Step 5: Commit**

```
git add -A
git commit -m "feat: household create, members, leave, delete and ics token reset"
```

---

### Task 6: 邀請 API

**Files:**
- Create: `worker/households/invites.ts`, `worker/test/invites.test.ts`
- Modify: `worker/households/routes.ts`(掛 `/invites`), `worker/app.ts`(公開的 `/api/invites/:token`)

**Interfaces:**
- Produces:
  - `POST /api/households/invites { mode }` → 201 `{ token, url, expiresAt }`
  - `GET /api/households/invites` → `InvitePending[]`:`{ token, mode, createdAt?, expiresAt }`(migration 沒有 created_at,回 `expiresAt` 即可;UI 顯示到期時間)
  - `DELETE /api/households/invites/:token` → 204 / 404
  - `GET /api/invites/:token`(公開)→ `InviteInfo { mode: "join" | "new"; inviterName: string; householdName?: string; status: "valid" | "expired" | "used" | "revoked" | "not_found" }`
  - `POST /api/invites/:token/accept { name? }` → 200 `{ household }` / 410 `invite_unusable` / 409 `already_in_household` / 400
  - 型別 `InviteInfo`、`InvitePending`、`InviteCreated` 加進 `src/domain/sync/types.ts`
  - `INVITE_TTL_MS = 7 天`

- [ ] **Step 1: 型別**

`src/domain/sync/types.ts` 加:

```ts
export type InviteMode = "join" | "new";
export type InviteStatus = "valid" | "expired" | "used" | "revoked" | "not_found";

export interface InviteCreated {
  token: string;
  url: string;
  expiresAt: string;
}

export interface InvitePending {
  token: string;
  mode: InviteMode;
  expiresAt: string;
}

/** GET /api/invites/:token (public). */
export interface InviteInfo {
  mode: InviteMode;
  inviterName: string;
  householdName?: string;
  status: InviteStatus;
}
```

- [ ] **Step 2: 失敗測試**

`worker/test/invites.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const JSON_H = { "content-type": "application/json" };

describe("invites", () => {
  let t: TestEnv;
  let amy: { Cookie: string };
  let bob: { Cookie: string };
  let cal: { Cookie: string };
  let householdId: string;
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "amy", name: "Amy" });
    await seedUser(t.db, { id: "bob", name: "Bob" });
    await seedUser(t.db, { id: "cal", name: "Cal" });
    amy = await signedInHeaders(t.db, "amy");
    bob = await signedInHeaders(t.db, "bob");
    cal = await signedInHeaders(t.db, "cal");
    const res = await t.app.request("/api/households", { method: "POST", headers: { ...amy, ...JSON_H }, body: JSON.stringify({ name: "我們家" }) }, t.env);
    householdId = ((await res.json()) as { household: { id: string } }).household.id;
  });
  afterAll(() => t.dispose());

  async function invite(mode: string, headers = amy) {
    const res = await t.app.request("/api/households/invites", { method: "POST", headers: { ...headers, ...JSON_H }, body: JSON.stringify({ mode }) }, t.env);
    return { res, body: (await res.json()) as { token: string; url: string; expiresAt: string; error?: string } };
  }

  it("creates a join invite with a 7-day expiry and a public info view", async () => {
    const { res, body } = await invite("join");
    expect(res.status).toBe(201);
    expect(body.url).toBe(`http://localhost:5173/join/${body.token}`);
    expect(Date.parse(body.expiresAt) - Date.now()).toBeGreaterThan(6.9 * 24 * 3600 * 1000);
    const info = await t.app.request(`/api/invites/${body.token}`, {}, t.env);
    expect(info.status).toBe(200);
    expect(await info.json()).toEqual({ mode: "join", inviterName: "Amy", householdName: "我們家", status: "valid" });
  });

  it("rejects an unknown mode and needs a household", async () => {
    expect((await invite("x")).res.status).toBe(400);
    expect((await invite("join", bob)).res.status).toBe(403);
  });

  it("lists pending invites and revokes one", async () => {
    const { body } = await invite("new");
    const list = (await (await t.app.request("/api/households/invites", { headers: amy }, t.env)).json()) as { token: string; mode: string }[];
    expect(list.some((i) => i.token === body.token && i.mode === "new")).toBe(true);
    expect((await t.app.request(`/api/households/invites/${body.token}`, { method: "DELETE", headers: amy }, t.env)).status).toBe(204);
    const after = (await (await t.app.request("/api/households/invites", { headers: amy }, t.env)).json()) as { token: string }[];
    expect(after.some((i) => i.token === body.token)).toBe(false);
    expect(((await (await t.app.request(`/api/invites/${body.token}`, {}, t.env)).json()) as { status: string }).status).toBe("revoked");
    expect((await t.app.request(`/api/households/invites/${body.token}`, { method: "DELETE", headers: amy }, t.env)).status).toBe(404);
  });

  it("unknown and expired tokens report their status; accept then fails with 410", async () => {
    expect(((await (await t.app.request("/api/invites/nope", {}, t.env)).json()) as { status: string }).status).toBe("not_found");
    const { body } = await invite("join");
    await t.db.prepare("UPDATE invites SET expires_at = '2000-01-01T00:00:00.000Z' WHERE token = ?").bind(body.token).run();
    expect(((await (await t.app.request(`/api/invites/${body.token}`, {}, t.env)).json()) as { status: string }).status).toBe("expired");
    const acc = await t.app.request(`/api/invites/${body.token}/accept`, { method: "POST", headers: { ...bob, ...JSON_H }, body: "{}" }, t.env);
    expect(acc.status).toBe(410);
    expect(await acc.json()).toEqual({ error: "invite_unusable", status: "expired" });
  });

  it("join mode moves the acceptor into the household; a second accept is 410", async () => {
    const { body } = await invite("join");
    const acc = await t.app.request(`/api/invites/${body.token}/accept`, { method: "POST", headers: { ...bob, ...JSON_H }, body: "{}" }, t.env);
    expect(acc.status).toBe(200);
    expect(((await acc.json()) as { household: { id: string } }).household.id).toBe(householdId);
    const me = (await (await t.app.request("/api/me", { headers: bob }, t.env)).json()) as { household: { id: string } };
    expect(me.household.id).toBe(householdId);
    const twice = await t.app.request(`/api/invites/${body.token}/accept`, { method: "POST", headers: { ...cal, ...JSON_H }, body: "{}" }, t.env);
    expect(twice.status).toBe(410);
    expect(((await (await t.app.request(`/api/invites/${body.token}`, {}, t.env)).json()) as { status: string }).status).toBe("used");
  });

  it("someone already in a household gets 409", async () => {
    const { body } = await invite("join");
    const acc = await t.app.request(`/api/invites/${body.token}/accept`, { method: "POST", headers: { ...bob, ...JSON_H }, body: "{}" }, t.env);
    expect(acc.status).toBe(409);
    expect(await acc.json()).toEqual({ error: "already_in_household" });
  });

  it("new mode needs a name and creates a separate household", async () => {
    const { body } = await invite("new");
    const noName = await t.app.request(`/api/invites/${body.token}/accept`, { method: "POST", headers: { ...cal, ...JSON_H }, body: "{}" }, t.env);
    expect(noName.status).toBe(400);
    const acc = await t.app.request(`/api/invites/${body.token}/accept`, { method: "POST", headers: { ...cal, ...JSON_H }, body: JSON.stringify({ name: "Cal 家" }) }, t.env);
    expect(acc.status).toBe(200);
    const created = ((await acc.json()) as { household: { id: string; name: string } }).household;
    expect(created.name).toBe("Cal 家");
    expect(created.id).not.toBe(householdId);
    const members = (await (await t.app.request("/api/households/members", { headers: cal }, t.env)).json()) as unknown[];
    expect(members).toHaveLength(1);
  });

  it("accept requires a session", async () => {
    expect((await t.app.request("/api/invites/x/accept", { method: "POST" }, t.env)).status).toBe(401);
  });
});
```

- [ ] **Step 3: 跑測試確認失敗**

Run: `npm run test -- --project worker invites` → 失敗。

- [ ] **Step 4: 實作 invites.ts**

`worker/households/invites.ts`:

```ts
import { Hono } from "hono";
import type { AccountHousehold, InviteInfo, InviteMode, InvitePending, InviteStatus } from "../../src/domain/sync/types";
import { requireHousehold, requireSession } from "../auth/session";
import type { AppEnv } from "../env";
import { nowIso, randomToken } from "../lib/ids";
import { cleanName, createHousehold } from "./routes";

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface InviteRow {
  token: string;
  household_id: string | null;
  created_by: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
  inviter_name: string;
  household_name: string | null;
}

function statusOf(row: InviteRow | null, now: string): InviteStatus {
  if (!row) return "not_found";
  if (row.revoked_at) return "revoked";
  if (row.used_at) return "used";
  if (row.expires_at < now) return "expired";
  return "valid";
}

async function loadInvite(db: D1Database, token: string): Promise<InviteRow | null> {
  return db
    .prepare(
      "SELECT i.token, i.household_id, i.created_by, i.expires_at, i.used_at, i.revoked_at, u.display_name AS inviter_name, h.name AS household_name FROM invites i JOIN users u ON u.id = i.created_by LEFT JOIN households h ON h.id = i.household_id WHERE i.token = ?",
    )
    .bind(token)
    .first<InviteRow>();
}

/** Mounted under /api/households (session already required there). */
export const inviteManageRoutes = new Hono<AppEnv>();
inviteManageRoutes.use("*", requireHousehold);

inviteManageRoutes.post("/", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { mode?: unknown };
  const mode = body.mode as InviteMode;
  if (mode !== "join" && mode !== "new") return c.json({ error: "bad_request", message: "mode" }, 400);
  const user = c.get("user");
  const token = randomToken();
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS).toISOString();
  await c.env.DB.prepare("INSERT INTO invites (token, household_id, created_by, expires_at) VALUES (?, ?, ?, ?)")
    .bind(token, mode === "join" ? user.householdId : null, user.id, expiresAt)
    .run();
  return c.json({ token, url: `${c.env.APP_ORIGIN}/join/${token}`, expiresAt }, 201);
});

inviteManageRoutes.get("/", async (c) => {
  const user = c.get("user");
  const now = nowIso();
  const { results } = await c.env.DB.prepare(
    "SELECT i.token, i.household_id, i.expires_at FROM invites i JOIN users u ON u.id = i.created_by WHERE u.household_id = ? AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > ? ORDER BY i.expires_at",
  )
    .bind(user.householdId, now)
    .all<{ token: string; household_id: string | null; expires_at: string }>();
  const list: InvitePending[] = results.map((r) => ({ token: r.token, mode: r.household_id ? "join" : "new", expiresAt: r.expires_at }));
  return c.json(list);
});

inviteManageRoutes.delete("/:token", async (c) => {
  const user = c.get("user");
  const res = await c.env.DB.prepare(
    "UPDATE invites SET revoked_at = ? WHERE token = ? AND revoked_at IS NULL AND used_at IS NULL AND created_by IN (SELECT id FROM users WHERE household_id = ?)",
  )
    .bind(nowIso(), c.req.param("token"), user.householdId)
    .run();
  return res.meta.changes === 0 ? c.json({ error: "not_found" }, 404) : c.body(null, 204);
});

/** Mounted at /api/invites: the public info view and accept. */
export const invitePublicRoutes = new Hono<AppEnv>();

invitePublicRoutes.get("/:token", async (c) => {
  const row = await loadInvite(c.env.DB, c.req.param("token"));
  const status = statusOf(row, nowIso());
  const info: InviteInfo = row
    ? { mode: row.household_id ? "join" : "new", inviterName: row.inviter_name, householdName: row.household_name ?? undefined, status }
    : { mode: "join", inviterName: "", status };
  return c.json(info);
});

invitePublicRoutes.post("/:token/accept", requireSession, async (c) => {
  const user = c.get("user");
  const now = nowIso();
  const row = await loadInvite(c.env.DB, c.req.param("token"));
  const status = statusOf(row, now);
  if (!row || status !== "valid") return c.json({ error: "invite_unusable", status }, 410);
  if (user.householdId) return c.json({ error: "already_in_household" }, 409);

  let household: AccountHousehold;
  if (row.household_id) {
    // The `used_at IS NULL` guard makes two racing accepts of the same token leave exactly one winner.
    const claim = await c.env.DB.prepare("UPDATE invites SET used_by = ?, used_at = ? WHERE token = ? AND used_at IS NULL").bind(user.id, now, row.token).run();
    if (claim.meta.changes === 0) return c.json({ error: "invite_unusable", status: "used" }, 410);
    await c.env.DB.prepare("UPDATE users SET household_id = ?, joined_at = ? WHERE id = ?").bind(row.household_id, now, user.id).run();
    household = { id: row.household_id, name: row.household_name ?? "", joinedAt: now, icsToken: "" };
    const h = await c.env.DB.prepare("SELECT ics_token FROM households WHERE id = ?").bind(row.household_id).first<{ ics_token: string }>();
    household.icsToken = h?.ics_token ?? "";
  } else {
    const body = (await c.req.json().catch(() => ({}))) as { name?: unknown };
    const name = cleanName(body.name);
    if (!name) return c.json({ error: "bad_request", message: "name" }, 400);
    const claim = await c.env.DB.prepare("UPDATE invites SET used_by = ?, used_at = ? WHERE token = ? AND used_at IS NULL").bind(user.id, now, row.token).run();
    if (claim.meta.changes === 0) return c.json({ error: "invite_unusable", status: "used" }, 410);
    household = await createHousehold(c.env.DB, user.id, name);
  }
  return c.json({ household });
});
```

`worker/households/routes.ts` 底部加 `householdRoutes.route("/invites", inviteManageRoutes);`(注意循環引用:`invites.ts` import `cleanName`/`createHousehold` 自 `routes.ts`,`routes.ts` import `inviteManageRoutes` 自 `invites.ts`。ESM 對函式宣告的循環引用在執行期沒問題,但為了清楚,把 `cleanName`、`createHousehold` 移到新檔 `worker/households/model.ts`,兩邊都從它 import;測試不變)。

`worker/app.ts`:`app.route("/api/invites", invitePublicRoutes);`。

- [ ] **Step 5: 跑測試通過**

Run: `npm run test -- --project worker invites` → 8 passed;`households` 仍 7 passed。`npm run typecheck` 無錯。

- [ ] **Step 6: Commit**

```
git add -A
git commit -m "feat: invite links to join a household or start a new one"
```

---
### Task 7: 同步型別、`decidePush` 與 push 路由

**Files:**
- Create: `worker/sync/merge.ts`, `worker/sync/merge.test.ts`, `worker/sync/routes.ts`, `worker/test/sync-push.test.ts`
- Modify: `src/domain/sync/types.ts`, `worker/app.ts`

**Interfaces:**
- Produces(`src/domain/sync/types.ts`):
  - `SYNC_TABLES = ["pets", "records", "schedules"] as const`、`type SyncTable`
  - `SyncRow { table; id; updatedAt; deletedAt?; data: Record<string, unknown> }`、`ServerRow = SyncRow & { rev: number }`
  - `PushRequest { rows: SyncRow[] }`、`PushAccepted { table; id; rev }`、`PushDeduped { table; localId; serverId }`、`PushResponse { accepted; replaced: ServerRow[]; deduped }`
  - `PullResponse { rows: ServerRow[]; nextCursor: number; done: boolean }`
  - `PUSH_LIMIT = 500`、`PULL_LIMIT = 500`
- Produces(worker):`decidePush(existing: { updatedAt } | undefined, incoming: { id; updatedAt }, uniqueOwnerId: string | undefined): "write" | "accepted" | "replaced" | "deduped"`;`syncRoutes: Hono<AppEnv>` 掛在 `/api/sync`;`toServerRow(row: StoredRow): ServerRow` 供 Task 8、9 共用。

- [ ] **Step 1: 型別**

`src/domain/sync/types.ts` 加:

```ts
export const SYNC_TABLES = ["pets", "records", "schedules"] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

/** One client row in transit; `data` is the whole row minus the client-only `dirty` and `rev`. */
export interface SyncRow {
  table: SyncTable;
  id: string;
  updatedAt: string;
  deletedAt?: string;
  data: Record<string, unknown>;
}

export type ServerRow = SyncRow & { rev: number };

export interface PushRequest {
  rows: SyncRow[];
}

export interface PushAccepted {
  table: SyncTable;
  id: string;
  rev: number;
}

export interface PushDeduped {
  table: SyncTable;
  localId: string;
  serverId: string;
}

export interface PushResponse {
  accepted: PushAccepted[];
  replaced: ServerRow[];
  deduped: PushDeduped[];
}

export interface PullResponse {
  rows: ServerRow[];
  nextCursor: number;
  done: boolean;
}

export const PUSH_LIMIT = 500;
export const PULL_LIMIT = 500;
```

- [ ] **Step 2: `decidePush` 失敗測試**

`worker/sync/merge.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { decidePush } from "./merge";

const t1 = "2026-09-24T10:00:00.000Z";
const t2 = "2026-09-24T11:00:00.000Z";

describe("decidePush", () => {
  it("writes a row the server has never seen", () => {
    expect(decidePush(undefined, { id: "a", updatedAt: t1 }, undefined)).toBe("write");
  });
  it("writes when the client is newer, accepts when equal, replaces when the server is newer", () => {
    expect(decidePush({ updatedAt: t1 }, { id: "a", updatedAt: t2 }, undefined)).toBe("write");
    expect(decidePush({ updatedAt: t1 }, { id: "a", updatedAt: t1 }, undefined)).toBe("accepted");
    expect(decidePush({ updatedAt: t2 }, { id: "a", updatedAt: t1 }, undefined)).toBe("replaced");
  });
  it("dedupes when another id owns the unique key, even if the client is newer", () => {
    expect(decidePush(undefined, { id: "a", updatedAt: t2 }, "b")).toBe("deduped");
    expect(decidePush({ updatedAt: t1 }, { id: "a", updatedAt: t2 }, "a")).toBe("write");
  });
  it("treats an unparsable client timestamp as older (server wins)", () => {
    expect(decidePush({ updatedAt: t1 }, { id: "a", updatedAt: "garbage" }, undefined)).toBe("replaced");
  });
});
```

- [ ] **Step 3: 實作 merge.ts**

`worker/sync/merge.ts`:

```ts
export type PushDecision = "write" | "accepted" | "replaced" | "deduped";

/**
 * Last-writer-wins on the client's updatedAt. A unique key (records.occurrenceKey) already held
 * by a different id wins over everything: two people ticking the same todo keep one record.
 */
export function decidePush(existing: { updatedAt: string } | undefined, incoming: { id: string; updatedAt: string }, uniqueOwnerId: string | undefined): PushDecision {
  if (uniqueOwnerId !== undefined && uniqueOwnerId !== incoming.id) return "deduped";
  if (!existing) return "write";
  const mine = Date.parse(incoming.updatedAt);
  const theirs = Date.parse(existing.updatedAt);
  if (mine > theirs) return "write";
  if (mine === theirs) return "accepted";
  return "replaced";
}
```

Run: `npm run test -- --project worker merge` → 4 passed。

- [ ] **Step 4: push 路由失敗測試**

`worker/test/sync-push.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PushResponse, SyncRow } from "../../src/domain/sync/types";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const JSON_H = { "content-type": "application/json" };
const t1 = "2026-09-24T10:00:00.000Z";
const t2 = "2026-09-24T11:00:00.000Z";

function row(table: SyncRow["table"], id: string, updatedAt: string, extra: Record<string, unknown> = {}, deletedAt?: string): SyncRow {
  return { table, id, updatedAt, deletedAt, data: { id, updatedAt, deletedAt, ...extra } };
}

describe("POST /api/sync/push", () => {
  let t: TestEnv;
  let amy: { Cookie: string };
  let cal: { Cookie: string };
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "amy" });
    await seedUser(t.db, { id: "cal" });
    amy = await signedInHeaders(t.db, "amy");
    cal = await signedInHeaders(t.db, "cal");
    for (const [h, name] of [[amy, "A"], [cal, "C"]] as const) {
      await t.app.request("/api/households", { method: "POST", headers: { ...h, ...JSON_H }, body: JSON.stringify({ name }) }, t.env);
    }
  });
  afterAll(() => t.dispose());

  async function push(rows: SyncRow[], headers = amy): Promise<{ status: number; body: PushResponse }> {
    const res = await t.app.request("/api/sync/push", { method: "POST", headers: { ...headers, ...JSON_H }, body: JSON.stringify({ rows }) }, t.env);
    return { status: res.status, body: (await res.json()) as PushResponse };
  }

  it("needs a household and refuses more than 500 rows or a bad table", async () => {
    await seedUser(t.db, { id: "nohome" });
    const h = await signedInHeaders(t.db, "nohome");
    expect((await t.app.request("/api/sync/push", { method: "POST", headers: { ...h, ...JSON_H }, body: JSON.stringify({ rows: [] }) }, t.env)).status).toBe(403);
    const many = Array.from({ length: 501 }, (_, i) => row("pets", `p${i}`, t1));
    expect((await push(many)).status).toBe(400);
    const bad = await t.app.request("/api/sync/push", { method: "POST", headers: { ...amy, ...JSON_H }, body: JSON.stringify({ rows: [{ table: "users", id: "x", updatedAt: t1, data: {} }] }) }, t.env);
    expect(bad.status).toBe(400);
  });

  it("accepts new rows with consecutive revs inside one batch", async () => {
    const { status, body } = await push([row("pets", "p1", t1, { name: "小黑" }), row("schedules", "s1", t1), row("records", "r1", t1)]);
    expect(status).toBe(200);
    expect(body.accepted.map((a) => a.rev)).toEqual([1, 2, 3]);
    expect(body.replaced).toEqual([]);
    expect(body.deduped).toEqual([]);
    const stored = await t.db.prepare("SELECT data FROM sync_rows WHERE table_name = 'pets' AND id = 'p1'").first<{ data: string }>();
    expect(JSON.parse(stored!.data)).toMatchObject({ name: "小黑" });
  });

  it("newer client wins (write), equal is accepted without a new rev, older is replaced", async () => {
    const newer = await push([row("pets", "p1", t2, { name: "小黑黑" })]);
    expect(newer.body.accepted).toEqual([{ table: "pets", id: "p1", rev: 4 }]);
    const same = await push([row("pets", "p1", t2, { name: "ignored" })]);
    expect(same.body.accepted).toEqual([{ table: "pets", id: "p1", rev: 4 }]);
    const older = await push([row("pets", "p1", t1, { name: "old" })]);
    expect(older.body.accepted).toEqual([]);
    expect(older.body.replaced).toHaveLength(1);
    expect(older.body.replaced[0]).toMatchObject({ table: "pets", id: "p1", rev: 4, updatedAt: t2, data: { name: "小黑黑" } });
  });

  it("dedupes a record whose occurrenceKey another id already holds, and frees the key on soft delete", async () => {
    await push([row("records", "r2", t1, { occurrenceKey: "s1:2026-09-24:08:00" })]);
    const dup = await push([row("records", "r3", t2, { occurrenceKey: "s1:2026-09-24:08:00" })]);
    expect(dup.body.deduped).toEqual([{ table: "records", localId: "r3", serverId: "r2" }]);
    expect(dup.body.accepted).toEqual([]);
    expect(await t.db.prepare("SELECT count(*) AS n FROM sync_rows WHERE id = 'r3'").first<{ n: number }>()).toEqual({ n: 0 });

    await push([row("records", "r2", t2, {}, t2)]);
    expect(await t.db.prepare("SELECT count(*) AS n FROM sync_unique WHERE id = 'r2'").first<{ n: number }>()).toEqual({ n: 0 });
    const again = await push([row("records", "r3", "2026-09-24T12:00:00.000Z", { occurrenceKey: "s1:2026-09-24:08:00" })]);
    expect(again.body.accepted).toHaveLength(1);
  });

  it("keeps rev counters and rows per household", async () => {
    const c = await push([row("pets", "p1", t1, { name: "Cal 的貓" })], cal);
    expect(c.body.accepted).toEqual([{ table: "pets", id: "p1", rev: 1 }]);
    const a = await t.db.prepare("SELECT data FROM sync_rows WHERE household_id = (SELECT household_id FROM users WHERE id = 'amy') AND id = 'p1'").first<{ data: string }>();
    expect(JSON.parse(a!.data).name).toBe("小黑黑");
  });

  it("handles a full page of 500 rows", async () => {
    const rows = Array.from({ length: 500 }, (_, i) => row("records", `bulk${i}`, t1, { occurrenceKey: `k${i}` }));
    const started = Date.now();
    const { status, body } = await push(rows);
    expect(status).toBe(200);
    expect(body.accepted).toHaveLength(500);
    console.info(`push 500 rows took ${Date.now() - started} ms (Miniflare, wall clock)`);
  });
});
```

- [ ] **Step 5: 實作 routes.ts(push)**

`worker/sync/routes.ts`:

```ts
import { Hono } from "hono";
import { z } from "zod";
import { PULL_LIMIT, PUSH_LIMIT, SYNC_TABLES, type PushAccepted, type PushDeduped, type PushResponse, type ServerRow, type SyncRow, type SyncTable } from "../../src/domain/sync/types";
import { requireHousehold, requireSession } from "../auth/session";
import type { AppEnv } from "../env";
import { chunkIn, placeholders } from "../lib/d1";
import { decidePush } from "./merge";

export interface StoredRow {
  table_name: string;
  id: string;
  rev: number;
  updated_at: string;
  deleted_at: string | null;
  data: string;
}

export function toServerRow(r: StoredRow): ServerRow {
  const row: ServerRow = { table: r.table_name as SyncTable, id: r.id, rev: r.rev, updatedAt: r.updated_at, data: JSON.parse(r.data) as Record<string, unknown> };
  if (r.deleted_at) row.deletedAt = r.deleted_at;
  return row;
}

const rowSchema = z.object({
  table: z.enum(SYNC_TABLES),
  id: z.string().min(1).max(64),
  updatedAt: z.string().min(1),
  deletedAt: z.string().optional(),
  data: z.record(z.string(), z.unknown()),
});
const pushSchema = z.object({ rows: z.array(rowSchema).max(PUSH_LIMIT) });

const SELECT_COLS = "table_name, id, rev, updated_at, deleted_at, data";

async function loadExisting(db: D1Database, hid: string, rows: SyncRow[]): Promise<Map<string, StoredRow>> {
  const out = new Map<string, StoredRow>();
  for (const table of SYNC_TABLES) {
    const ids = rows.filter((r) => r.table === table).map((r) => r.id);
    for (const chunk of chunkIn(ids)) {
      const { results } = await db
        .prepare(`SELECT ${SELECT_COLS} FROM sync_rows WHERE household_id = ? AND table_name = ? AND id IN (${placeholders(chunk.length)})`)
        .bind(hid, table, ...chunk)
        .all<StoredRow>();
      for (const r of results) out.set(`${r.table_name}/${r.id}`, r);
    }
  }
  return out;
}

function uniqueKeyOf(row: SyncRow): string | undefined {
  if (row.table !== "records" || row.deletedAt) return undefined;
  const key = row.data.occurrenceKey;
  return typeof key === "string" && key.length > 0 ? key : undefined;
}

async function loadUniqueOwners(db: D1Database, hid: string, keys: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const chunk of chunkIn(keys)) {
    const { results } = await db
      .prepare(`SELECT key, id FROM sync_unique WHERE household_id = ? AND key IN (${placeholders(chunk.length)})`)
      .bind(hid, ...chunk)
      .all<{ key: string; id: string }>();
    for (const r of results) out.set(r.key, r.id);
  }
  return out;
}

export const syncRoutes = new Hono<AppEnv>();
syncRoutes.use("*", requireSession, requireHousehold);

syncRoutes.post("/push", async (c) => {
  const parsed = pushSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "bad_request", message: "rows" }, 400);
  const rows = parsed.data.rows as SyncRow[];
  const hid = c.get("user").householdId!;
  const db = c.env.DB;

  const existing = await loadExisting(db, hid, rows);
  const owners = await loadUniqueOwners(db, hid, rows.map(uniqueKeyOf).filter((k): k is string => k !== undefined));

  const accepted: PushAccepted[] = [];
  const replaced: ServerRow[] = [];
  const deduped: PushDeduped[] = [];
  const writes: SyncRow[] = [];
  for (const row of rows) {
    const prev = existing.get(`${row.table}/${row.id}`);
    const key = uniqueKeyOf(row);
    const decision = decidePush(prev ? { updatedAt: prev.updated_at } : undefined, row, key ? owners.get(key) : undefined);
    if (decision === "write") writes.push(row);
    else if (decision === "accepted") accepted.push({ table: row.table, id: row.id, rev: prev!.rev });
    else if (decision === "replaced") replaced.push(toServerRow(prev!));
    else deduped.push({ table: row.table, localId: row.id, serverId: owners.get(key!)! });
  }

  if (writes.length > 0) {
    const n = writes.length;
    const statements: D1PreparedStatement[] = [db.prepare("UPDATE households SET last_rev = last_rev + ? WHERE id = ?").bind(n, hid)];
    const revIndex: number[] = [];
    writes.forEach((row, i) => {
      revIndex.push(statements.length);
      // rev = (last_rev after the bump) - n + k, so concurrent pushes never share a number.
      statements.push(
        db
          .prepare(
            `INSERT INTO sync_rows (household_id, table_name, id, rev, updated_at, deleted_at, data)
             VALUES (?, ?, ?, (SELECT last_rev FROM households WHERE id = ?) - ? + ?, ?, ?, ?)
             ON CONFLICT(household_id, table_name, id) DO UPDATE SET rev = excluded.rev, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, data = excluded.data
             RETURNING rev`,
          )
          .bind(hid, row.table, row.id, hid, n, i + 1, row.updatedAt, row.deletedAt ?? null, JSON.stringify(row.data)),
      );
      if (row.table === "records") {
        const key = uniqueKeyOf(row);
        if (key) {
          statements.push(db.prepare("DELETE FROM sync_unique WHERE household_id = ? AND table_name = 'records' AND id = ? AND key <> ?").bind(hid, row.id, key));
          statements.push(db.prepare("INSERT INTO sync_unique (household_id, key, table_name, id) VALUES (?, ?, 'records', ?) ON CONFLICT(household_id, key) DO UPDATE SET id = excluded.id").bind(hid, key, row.id));
        } else {
          statements.push(db.prepare("DELETE FROM sync_unique WHERE household_id = ? AND table_name = 'records' AND id = ?").bind(hid, row.id));
        }
      }
    });
    const results = await db.batch<{ rev: number }>(statements);
    writes.forEach((row, i) => {
      accepted.push({ table: row.table, id: row.id, rev: results[revIndex[i]].results[0].rev });
    });
  }

  const response: PushResponse = { accepted, replaced, deduped };
  return c.json(response);
});
```

`worker/app.ts`:`app.route("/api/sync", syncRoutes);`。

- [ ] **Step 6: 跑測試通過**

Run: `npm run test -- --project worker sync-push` → 6 passed;看 console 的 500 列耗時(Miniflare 的牆鐘時間,只當參考)。`npm run typecheck` 無錯。

正式環境的 CPU 上限只能在 Cloudflare 上量:Task 19 的驗收若在首次整批上傳時看到 Worker 回 500 且 `wrangler tail` 顯示 `Exceeded CPU`,把 `PUSH_LIMIT` 改成 100(客戶端與伺服器共用同一個常數,改一處即可)。

- [ ] **Step 7: Commit**

```
git add -A
git commit -m "feat: sync push with last-writer-wins, per-household revs and occurrenceKey dedupe"
```

---

### Task 8: pull 路由與跨家庭隔離

**Files:**
- Create: `worker/test/sync-pull.test.ts`
- Modify: `worker/sync/routes.ts`

**Interfaces:**
- Produces: `GET /api/sync/pull?since=<rev>&limit=<n>` → `PullResponse`。`since` 非負整數(預設 0),`limit` 1..500(預設 500),不合法回 400。

- [ ] **Step 1: 失敗測試**

`worker/test/sync-pull.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PullResponse, SyncRow } from "../../src/domain/sync/types";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const JSON_H = { "content-type": "application/json" };
const t1 = "2026-09-24T10:00:00.000Z";

describe("GET /api/sync/pull", () => {
  let t: TestEnv;
  let amy: { Cookie: string };
  let cal: { Cookie: string };
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "amy" });
    await seedUser(t.db, { id: "cal" });
    amy = await signedInHeaders(t.db, "amy");
    cal = await signedInHeaders(t.db, "cal");
    for (const [h, name] of [[amy, "A"], [cal, "C"]] as const) {
      await t.app.request("/api/households", { method: "POST", headers: { ...h, ...JSON_H }, body: JSON.stringify({ name }) }, t.env);
    }
    const rows: SyncRow[] = Array.from({ length: 7 }, (_, i) => ({ table: "records", id: `r${i}`, updatedAt: t1, data: { id: `r${i}`, n: i } }));
    rows.push({ table: "pets", id: "gone", updatedAt: t1, deletedAt: t1, data: { id: "gone", deletedAt: t1 } });
    await t.app.request("/api/sync/push", { method: "POST", headers: { ...amy, ...JSON_H }, body: JSON.stringify({ rows }) }, t.env);
    await t.app.request("/api/sync/push", { method: "POST", headers: { ...cal, ...JSON_H }, body: JSON.stringify({ rows: [{ table: "pets", id: "calpet", updatedAt: t1, data: { id: "calpet" } }] }) }, t.env);
  });
  afterAll(() => t.dispose());

  async function pull(q: string, headers = amy): Promise<{ status: number; body: PullResponse }> {
    const res = await t.app.request(`/api/sync/pull${q}`, { headers }, t.env);
    return { status: res.status, body: (await res.json()) as PullResponse };
  }

  it("pages in rev order with nextCursor and done", async () => {
    const p1 = await pull("?since=0&limit=3");
    expect(p1.status).toBe(200);
    expect(p1.body.rows.map((r) => r.rev)).toEqual([1, 2, 3]);
    expect(p1.body).toMatchObject({ nextCursor: 3, done: false });
    const p2 = await pull(`?since=${p1.body.nextCursor}&limit=3`);
    expect(p2.body.rows.map((r) => r.rev)).toEqual([4, 5, 6]);
    const p3 = await pull(`?since=${p2.body.nextCursor}&limit=3`);
    expect(p3.body.rows.map((r) => r.rev)).toEqual([7, 8]);
    expect(p3.body).toMatchObject({ nextCursor: 8, done: true });
    const p4 = await pull("?since=8");
    expect(p4.body).toEqual({ rows: [], nextCursor: 8, done: true });
  });

  it("includes soft-deleted rows with deletedAt and parses data", async () => {
    const all = await pull("?since=0");
    const gone = all.body.rows.find((r) => r.id === "gone")!;
    expect(gone).toMatchObject({ table: "pets", deletedAt: t1, data: { id: "gone" } });
    const r0 = all.body.rows.find((r) => r.id === "r0")!;
    expect(r0.deletedAt).toBeUndefined();
    expect(r0.data).toEqual({ id: "r0", n: 0 });
  });

  it("never shows another household's rows", async () => {
    const mine = await pull("?since=0", cal);
    expect(mine.body.rows.map((r) => r.id)).toEqual(["calpet"]);
    const theirs = await pull("?since=0", amy);
    expect(theirs.body.rows.some((r) => r.id === "calpet")).toBe(false);
  });

  it("validates since and limit", async () => {
    expect((await pull("?since=-1")).status).toBe(400);
    expect((await pull("?since=abc")).status).toBe(400);
    expect((await pull("?limit=0")).status).toBe(400);
    expect((await pull("?limit=501")).status).toBe(400);
    expect((await pull("")).status).toBe(200);
  });
});
```

- [ ] **Step 2: 實作 pull**

`worker/sync/routes.ts` 加:

```ts
function intParam(raw: string | undefined, fallback: number, min: number, max: number): number | null {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n < min || n > max ? null : n;
}

syncRoutes.get("/pull", async (c) => {
  const since = intParam(c.req.query("since"), 0, 0, Number.MAX_SAFE_INTEGER);
  const limit = intParam(c.req.query("limit"), PULL_LIMIT, 1, PULL_LIMIT);
  if (since === null || limit === null) return c.json({ error: "bad_request", message: "since/limit" }, 400);
  const hid = c.get("user").householdId!;
  const { results } = await c.env.DB.prepare(`SELECT ${SELECT_COLS} FROM sync_rows WHERE household_id = ? AND rev > ? ORDER BY rev LIMIT ?`)
    .bind(hid, since, limit)
    .all<StoredRow>();
  const rows = results.map(toServerRow);
  const response: PullResponse = { rows, nextCursor: rows.length ? rows[rows.length - 1].rev : since, done: rows.length < limit };
  return c.json(response);
});
```

(`PullResponse` 加進 import。)

- [ ] **Step 3: 跑測試通過**

Run: `npm run test -- --project worker sync-pull` → 4 passed。`npm run typecheck` 無錯。

- [ ] **Step 4: Commit**

```
git add -A
git commit -m "feat: sync pull with rev paging"
```

---

### Task 9: 固定訂閱網址 `GET /ics/:token`

**Files:**
- Create: `worker/ics/routes.ts`, `worker/test/ics.test.ts`
- Modify: `worker/app.ts`

**Interfaces:**
- Produces: `icsRoutes: Hono<AppEnv>` 掛在 `/ics`(`/ics/:token`);查無代碼 404 純文字;`?pet=<id>` 只留該寵物。
- Consumes: `buildIcs`(`src/domain/ics/buildIcs.ts`,`import` 相對路徑)、`Pet`/`Schedule` 型別(`import type` 自 `src/data/types.ts`:型別在編譯後消失,是 `worker/` 唯一允許碰 `src/data` 的形式)。

- [ ] **Step 1: 失敗測試**

`worker/test/ics.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const JSON_H = { "content-type": "application/json" };
const t1 = "2026-09-24T10:00:00.000Z";

function pet(id: string, name: string, extra: Record<string, unknown> = {}) {
  return { table: "pets", id, updatedAt: t1, data: { id, name, species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: t1, updatedAt: t1, ...extra } };
}
function schedule(id: string, petId: string, title: string, extra: Record<string, unknown> = {}) {
  return {
    table: "schedules",
    id,
    updatedAt: t1,
    data: { id, petId, recordType: "medication", title, rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 10, active: true, startDate: "2026-09-01", createdAt: t1, updatedAt: t1, ...extra },
  };
}

describe("GET /ics/:token", () => {
  let t: TestEnv;
  let token: string;
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "amy" });
    const amy = await signedInHeaders(t.db, "amy");
    const created = (await (await t.app.request("/api/households", { method: "POST", headers: { ...amy, ...JSON_H }, body: JSON.stringify({ name: "A" }) }, t.env)).json()) as { household: { icsToken: string } };
    token = created.household.icsToken;
    const rows = [
      pet("p1", "小黑", { birthday: "2020-05-01" }),
      pet("p2", "咪咪"),
      pet("p3", "退休", { archivedAt: t1 }),
      schedule("s1", "p1", "心絲蟲"),
      schedule("s2", "p2", "梳毛"),
      schedule("s3", "p1", "停用", { active: false }),
      schedule("s4", "p3", "封存寵物的"),
      { ...schedule("s5", "p1", "刪掉的"), deletedAt: t1 },
    ];
    await t.app.request("/api/sync/push", { method: "POST", headers: { ...amy, ...JSON_H }, body: JSON.stringify({ rows }) }, t.env);
  });
  afterAll(() => t.dispose());

  it("serves the household calendar for a valid token", async () => {
    const res = await t.app.request(`/ics/${token}`, {}, t.env);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/calendar");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const ics = await res.text();
    expect(ics).toContain("X-WR-CALNAME:寵物健康記錄");
    expect(ics).toContain("SUMMARY:小黑:心絲蟲");
    expect(ics).toContain("SUMMARY:咪咪:梳毛");
    expect(ics).toContain("SUMMARY:小黑:生日");
    for (const absent of ["停用", "封存寵物的", "刪掉的"]) expect(ics).not.toContain(absent);
  });

  it("filters to one pet with ?pet=", async () => {
    const ics = await (await t.app.request(`/ics/${token}?pet=p2`, {}, t.env)).text();
    expect(ics).toContain("X-WR-CALNAME:咪咪 提醒");
    expect(ics).toContain("咪咪:梳毛");
    expect(ics).not.toContain("小黑");
  });

  it("404s for an unknown token and for the old token after a reset", async () => {
    expect((await t.app.request("/ics/nope", {}, t.env)).status).toBe(404);
    await t.db.prepare("UPDATE households SET ics_token = 'fresh-token'").run();
    expect((await t.app.request(`/ics/${token}`, {}, t.env)).status).toBe(404);
    expect((await t.app.request("/ics/fresh-token", {}, t.env)).status).toBe(200);
  });
});
```

- [ ] **Step 2: 實作 ics/routes.ts**

`worker/ics/routes.ts`:

```ts
import { Hono } from "hono";
import type { Pet, Schedule } from "../../src/data/types";
import { buildIcs } from "../../src/domain/ics/buildIcs";
import { icsResponse } from "../app";
import type { AppEnv } from "../env";

export const icsRoutes = new Hono<AppEnv>();

/** Fixed per-household feed: Calendar apps re-fetch it, so schedule edits show up by themselves. */
icsRoutes.get("/:token", async (c) => {
  const household = await c.env.DB.prepare("SELECT id FROM households WHERE ics_token = ?").bind(c.req.param("token")).first<{ id: string }>();
  if (!household) return c.text("not found", 404);
  const { results } = await c.env.DB.prepare("SELECT table_name, data FROM sync_rows WHERE household_id = ? AND table_name IN ('pets', 'schedules') AND deleted_at IS NULL")
    .bind(household.id)
    .all<{ table_name: string; data: string }>();
  const only = c.req.query("pet");
  const pets = results
    .filter((r) => r.table_name === "pets")
    .map((r) => JSON.parse(r.data) as Pet)
    .filter((p) => !p.deletedAt && !p.archivedAt && (!only || p.id === only));
  const petIds = new Set(pets.map((p) => p.id));
  const schedules = results
    .filter((r) => r.table_name === "schedules")
    .map((r) => JSON.parse(r.data) as Schedule)
    .filter((s) => !s.deletedAt && s.active && petIds.has(s.petId));
  const calendarName = only && pets.length === 1 ? `${pets[0].name} 提醒` : "寵物健康記錄";
  return icsResponse(buildIcs({ schedules, pets, now: new Date(), calendarName }));
});
```

`icsResponse` 從 `worker/app.ts` 移到 `worker/ics/response.ts`(避免 `app.ts` ↔ `ics/routes.ts` 循環引用),`app.ts` 改從那裡 import;`app.ts` 加 `app.route("/ics", icsRoutes);`(放在 `app.get("/ics", …)` 之後;Hono 對 `/ics` 與 `/ics/:token` 分得開)。

- [ ] **Step 3: 跑測試、確認 wrangler 能打包別名**

Run: `npm run test -- --project worker ics` → 3 passed。`npm run typecheck` 無錯。
Run: `npx wrangler deploy --dry-run --outdir .wrangler/dry-run` → 成功。`buildIcs` 內有 `@/domain/time` 別名與 `date-fns`,這是第一次真的走到;若 wrangler 報 `Could not resolve "@/domain/time"`,在 `wrangler.jsonc` 加 `"tsconfig": "tsconfig.worker.json"` 再跑一次;仍失敗則把 `src/domain/ics/buildIcs.ts` 的兩個 `@/` import 改成相對路徑(`../time`、`../../data/types`),其他不動。

- [ ] **Step 4: Commit**

```
git add -A
git commit -m "feat: fixed per-household calendar feed at /ics/:token"
```

---
### Task 10: 客戶端資料模型 v5(`dirty`/`rev`)、repo 寫入規則、備份格式

**Files:**
- Create: `src/domain/sync/fields.ts`, `src/domain/sync/fields.test.ts`, `src/data/db.test.ts`
- Modify: `src/data/types.ts`, `src/data/db.ts`, `src/data/repos/petRepo.ts`, `src/data/repos/recordRepo.ts`, `src/data/repos/scheduleRepo.ts`, `src/data/repos/settingsRepo.ts`, `src/data/repos/backupRepo.ts`, 各 repo 測試, `src/data/repos/backupRepo.test.ts`, 其他把 `Pet`/`PetRecord`/`Schedule` 當字面值建立的測試 fixture

**Interfaces:**
- Produces:
  - `type Dirty = 0 | 1`;`Pet`、`PetRecord`、`Schedule` 各加 `dirty: Dirty; rev?: number`;`NewPet`/`NewRecord`/`NewSchedule` 也 Omit 掉這兩欄。
  - `AppDB` 建構子接受 `name = "pet-health"`(測試升級用);`SCHEMA_VERSION = 5`。
  - `stripSyncFields<T>(row: T): Omit<T, "dirty" | "rev">`(`src/domain/sync/fields.ts`)。
  - `SETTING_KEYS` 加 `syncCursor`、`account`、`lastSyncedAt`;`SYNC_SETTING_KEYS: string[]`(匯出備份時排除)。
  - 三個 repo 的每次寫入都設 `dirty: 1`。
  - `backupRepo.exportAll` 不含 `dirty`/`rev` 與同步設定;`replaceAll` 三表全 `dirty: 1`、保留 `account` 設定。

- [ ] **Step 1: 型別與 db**

`src/data/types.ts`:

```ts
/** 1 = changed locally since the last successful push. rev = the server's revision of this row. */
export type Dirty = 0 | 1;
```

`Pet`、`PetRecord`、`Schedule` 各在 `deletedAt?: string;` 之後加:

```ts
  dirty: Dirty;
  rev?: number;
```

三個 `New*` 型別改成 `Omit<X, "id" | "createdAt" | "updatedAt" | "deletedAt" | "dirty" | "rev">`。

`src/data/db.ts`:

```ts
  constructor(name = "pet-health") {
    super(name);
    …既有 version(1)–(4) 不動…
    // M3: dirty/rev per row for sync. dirty is 0|1 (numbers index fine; booleans do not).
    this.version(5)
      .stores({
        settings: "key",
        pets: "id, archivedAt, updatedAt, dirty",
        records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey, dirty",
        photos: "id",
        schedules: "id, petId, updatedAt, dirty",
      })
      .upgrade(async (tx) => {
        // Everything that exists before sync is a local change the server has never seen.
        for (const name of ["pets", "records", "schedules"]) await tx.table(name).toCollection().modify({ dirty: 1 });
      });
  }
…
export const SCHEMA_VERSION = 5;
```

- [ ] **Step 2: 升級測試(失敗)**

`src/data/db.test.ts`:

```ts
import { Dexie } from "dexie";
import { describe, expect, it } from "vitest";
import { AppDB } from "@/data/db";

describe("AppDB v5 upgrade", () => {
  it("marks every existing pet, record and schedule dirty", async () => {
    const name = `upgrade-${crypto.randomUUID()}`;
    const legacy = new Dexie(name);
    legacy.version(4).stores({
      settings: "key",
      pets: "id, archivedAt, updatedAt",
      records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey",
      photos: "id",
      schedules: "id, petId, updatedAt",
    });
    await legacy.table("pets").add({ id: "p1", name: "小黑", createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z" });
    await legacy.table("records").add({ id: "r1", petId: "p1", type: "water", occurredAt: "2026-09-01T00:00:00.000Z", photoIds: [], payload: {}, source: "manual", createdAt: "x", updatedAt: "x" });
    await legacy.table("schedules").add({ id: "s1", petId: "p1", updatedAt: "x" });
    legacy.close();

    const upgraded = new AppDB(name);
    expect((await upgraded.pets.get("p1"))?.dirty).toBe(1);
    expect((await upgraded.records.get("r1"))?.dirty).toBe(1);
    expect((await upgraded.schedules.get("s1"))?.dirty).toBe(1);
    expect(await upgraded.pets.where("dirty").equals(1).count()).toBe(1);
    upgraded.close();
  });
});
```

Run: `npm run test -- --project src db.test` → 失敗(建構子不收 name / 沒有 dirty)。完成 Step 1 後再跑 → 通過。

- [ ] **Step 3: repo 寫入設 dirty(先加測試)**

`src/data/repos/petRepo.test.ts` 加:

```ts
  it("marks the row dirty on create, update, archive and unarchive", async () => {
    const pet = await petRepo.create({ name: "小黑", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    expect(pet.dirty).toBe(1);
    for (const op of [() => petRepo.update(pet.id, { name: "黑黑" }), () => petRepo.archive(pet.id), () => petRepo.unarchive(pet.id)]) {
      await db.pets.update(pet.id, { dirty: 0 });
      await op();
      expect((await db.pets.get(pet.id))?.dirty).toBe(1);
    }
  });
```

`src/data/repos/recordRepo.test.ts` 加(用該檔既有的 `NewRecord` fixture helper):

```ts
  it("marks the row dirty on add, update and softDelete", async () => {
    const r = await recordRepo.add(fixture());
    expect(r.dirty).toBe(1);
    await db.records.update(r.id, { dirty: 0 });
    await recordRepo.update(r.id, { note: "x" });
    expect((await db.records.get(r.id))?.dirty).toBe(1);
    await db.records.update(r.id, { dirty: 0 });
    await recordRepo.softDelete(r.id);
    expect((await db.records.get(r.id))?.dirty).toBe(1);
  });
```

`src/data/repos/scheduleRepo.test.ts` 加同型測試(add → update → softDelete)。

實作:`petRepo.create` 的物件加 `dirty: 1`;`update`、`archive`、`unarchive` 的 patch 加 `dirty: 1`。`recordRepo.add` 加 `dirty: 1`;`update`、`softDelete` 的 patch 加 `dirty: 1`。`scheduleRepo` 同。`todoRepo` 走 `recordRepo`,不用改。

Run: `npm run test -- --project src Repo` → 三個 repo 測試通過。

- [ ] **Step 4: 設定鍵與 stripSyncFields**

`src/data/repos/settingsRepo.ts`:

```ts
export const SETTING_KEYS = {
  currentPetId: "currentPetId",
  quickRecordTypes: "quickRecordTypes",
  lastBackupAt: "lastBackupAt",
  installHintDismissed: "installHintDismissed",
  syncCursor: "syncCursor",
  account: "account",
  lastSyncedAt: "lastSyncedAt",
} as const;

/** Device-level sync state; never part of a backup. */
export const SYNC_SETTING_KEYS: string[] = [SETTING_KEYS.syncCursor, SETTING_KEYS.account, SETTING_KEYS.lastSyncedAt];
```

`src/domain/sync/fields.ts`:

```ts
/** The row as the server stores it: everything but the client-only sync bookkeeping. */
export function stripSyncFields<T extends { dirty?: unknown; rev?: unknown }>(row: T): Omit<T, "dirty" | "rev"> {
  const copy: Record<string, unknown> = { ...row };
  delete copy.dirty;
  delete copy.rev;
  return copy as Omit<T, "dirty" | "rev">;
}
```

`src/domain/sync/fields.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { stripSyncFields } from "./fields";

describe("stripSyncFields", () => {
  it("removes dirty and rev and keeps everything else", () => {
    expect(stripSyncFields({ id: "a", dirty: 1, rev: 3, name: "x" })).toEqual({ id: "a", name: "x" });
    expect(stripSyncFields({ id: "b", dirty: 0 })).toEqual({ id: "b" });
  });
});
```

- [ ] **Step 5: 備份(先加測試)**

`src/data/repos/backupRepo.test.ts` 加:

```ts
  it("exports rows without dirty/rev and without sync settings", async () => {
    await petRepo.create({ name: "小黑", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    await settingsRepo.set(SETTING_KEYS.syncCursor, 42);
    await settingsRepo.set(SETTING_KEYS.account, { user: { id: "u" } });
    await settingsRepo.set(SETTING_KEYS.currentPetId, "x");
    const { data } = await backupRepo.exportAll();
    expect(Object.keys(data.pets[0])).not.toContain("dirty");
    expect(Object.keys(data.pets[0])).not.toContain("rev");
    expect(data.settings.map((s) => s.key)).toEqual(["currentPetId"]);
  });

  it("restore marks every row dirty, drops the cursor and keeps the account cache", async () => {
    await settingsRepo.set(SETTING_KEYS.account, { user: { id: "u" } });
    await settingsRepo.set(SETTING_KEYS.syncCursor, 42);
    const pet = { id: "p9", name: "還原", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z" };
    await backupRepo.replaceAll({ pets: [pet], records: [], photos: [], settings: [{ key: "currentPetId", value: "p9" }], schedules: [] } as BackupData, new Map());
    expect((await db.pets.get("p9"))?.dirty).toBe(1);
    expect(await settingsRepo.get(SETTING_KEYS.syncCursor, 0)).toBe(0);
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toEqual({ user: { id: "u" } });
    expect(await settingsRepo.get(SETTING_KEYS.currentPetId, null)).toBe("p9");
  });
```

實作 `src/data/repos/backupRepo.ts`:

```ts
import { SETTING_KEYS, SYNC_SETTING_KEYS } from "@/data/repos/settingsRepo";
import { stripSyncFields } from "@/domain/sync/fields";
…
    return {
      data: {
        pets: pets.map(stripSyncFields) as BackupData["pets"],
        records: records.map(stripSyncFields) as BackupData["records"],
        photos: kept.map(({ id, width, height, byteSize, createdAt }) => ({ id, width, height, byteSize, createdAt })),
        settings: settings.filter((s) => !SYNC_SETTING_KEYS.includes(s.key)).map((s) => ({ key: s.key, value: s.value })),
        schedules: schedules.map(stripSyncFields) as BackupData["schedules"],
      },
      photos,
    };
…
  /** Atomic: clear and rewrite all five tables. Restored rows are local changes the server has not seen. */
  async replaceAll(data: BackupData, photos: Map<string, Uint8Array>): Promise<void> {
    …photoRows、settingRows 不變…
    await db.transaction("rw", [db.pets, db.records, db.photos, db.settings, db.schedules], async () => {
      const account = await db.settings.get(SETTING_KEYS.account);
      await Promise.all([db.pets.clear(), db.records.clear(), db.photos.clear(), db.settings.clear(), db.schedules.clear()]);
      await db.pets.bulkAdd(data.pets.map((p) => ({ ...p, dirty: 1 })) as Pet[]);
      await db.records.bulkAdd(data.records.map((r) => ({ ...r, dirty: 1 })) as PetRecord[]);
      await db.photos.bulkAdd(photoRows);
      await db.settings.bulkPut(settingRows.filter((s) => !SYNC_SETTING_KEYS.includes(s.key)));
      if (account) await db.settings.put(account);
      await db.schedules.bulkAdd(data.schedules.map((s) => ({ ...s, dirty: 1 })) as Schedule[]);
    });
  },
```

- [ ] **Step 6: typecheck 並修 fixture**

Run: `npm run typecheck`。所有以字面值建立 `Pet`/`PetRecord`/`Schedule` 的測試 fixture(`buildTodos.test.ts`、`buildIcs.test.ts`、`backup.test.ts`、`recordSummary.test.ts` 等,以 tsc 的錯誤為準)在 fixture helper 加 `dirty: 0`;UI 元件若手建物件同樣處理。只加這個欄位,其他不動。

Run: `npm run test && npm run build` → 全綠。

- [ ] **Step 7: Commit**

```
git add -A
git commit -m "feat: dirty/rev sync columns (Dexie v5), repos mark writes dirty, backups strip them"
```

---

### Task 11: `decideApply` 與 `syncRepo`

**Files:**
- Create: `src/domain/sync/merge.ts`, `src/domain/sync/merge.test.ts`, `src/data/repos/syncRepo.ts`, `src/data/repos/syncRepo.test.ts`

**Interfaces:**
- Produces:
  - `decideApply(local: { dirty: Dirty; updatedAt: string } | undefined, remote: { updatedAt: string }): "insert" | "overwrite" | "keepLocal"`
  - `syncRepo.countDirty(): Promise<number>`
  - `syncRepo.collectDirty(limit: number): Promise<SyncRow[]>`
  - `syncRepo.markClean(rows: { table: SyncTable; id: string; rev: number; updatedAt: string }[]): Promise<void>`
  - `syncRepo.applyPulled(rows: ServerRow[], cursor: number | null): Promise<void>`(`null` = 不推進游標)
  - `syncRepo.deleteLocal(table: SyncTable, id: string): Promise<void>`
  - `syncRepo.markAllDirty(): Promise<void>`(三表全 dirty,游標 0)
  - `syncRepo.wipeLocal(): Promise<void>`(清五張表,只保留 `account` 設定)
  - `syncRepo.getCursor(): Promise<number>`

- [ ] **Step 1: `decideApply`**

`src/domain/sync/merge.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { decideApply } from "./merge";

const t1 = "2026-09-24T10:00:00.000Z";
const t2 = "2026-09-24T11:00:00.000Z";

describe("decideApply", () => {
  it("inserts when there is no local row", () => {
    expect(decideApply(undefined, { updatedAt: t1 })).toBe("insert");
  });
  it("overwrites a clean local row whatever its timestamp", () => {
    expect(decideApply({ dirty: 0, updatedAt: t2 }, { updatedAt: t1 })).toBe("overwrite");
  });
  it("keeps a dirty local row only when it is newer", () => {
    expect(decideApply({ dirty: 1, updatedAt: t2 }, { updatedAt: t1 })).toBe("keepLocal");
    expect(decideApply({ dirty: 1, updatedAt: t1 }, { updatedAt: t2 })).toBe("overwrite");
    expect(decideApply({ dirty: 1, updatedAt: t1 }, { updatedAt: t1 })).toBe("overwrite");
  });
});
```

`src/domain/sync/merge.ts`:

```ts
import type { Dirty } from "@/data/types";

export type ApplyDecision = "insert" | "overwrite" | "keepLocal";

/** Pull side of last-writer-wins: a dirty local row survives only if it is strictly newer. */
export function decideApply(local: { dirty: Dirty; updatedAt: string } | undefined, remote: { updatedAt: string }): ApplyDecision {
  if (!local) return "insert";
  if (local.dirty === 0) return "overwrite";
  return Date.parse(local.updatedAt) > Date.parse(remote.updatedAt) ? "keepLocal" : "overwrite";
}
```

Run: `npm run test -- --project src merge` → 3 passed。

- [ ] **Step 2: syncRepo 失敗測試**

`src/data/repos/syncRepo.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { petRepo } from "@/data/repos/petRepo";
import { recordRepo } from "@/data/repos/recordRepo";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { syncRepo } from "@/data/repos/syncRepo";
import type { ServerRow } from "@/domain/sync/types";

const t0 = "2026-09-24T09:00:00.000Z";
const t1 = "2026-09-24T10:00:00.000Z";
const t2 = "2026-09-24T11:00:00.000Z";

function newPet(name = "小黑") {
  return petRepo.create({ name, species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
}
function newRecord(petId: string, occurrenceKey?: string) {
  return recordRepo.add({ petId, type: "water", occurredAt: t1, photoIds: [], payload: { ml: 100 }, source: occurrenceKey ? "todo" : "manual", occurrenceKey });
}
function serverPet(id: string, updatedAt: string, rev: number, extra: Record<string, unknown> = {}): ServerRow {
  return { table: "pets", id, rev, updatedAt, data: { id, name: "遠端", species: "cat", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: t0, updatedAt, ...extra } };
}

describe("syncRepo", () => {
  beforeEach(async () => {
    await Promise.all([db.pets.clear(), db.records.clear(), db.schedules.clear(), db.photos.clear(), db.settings.clear()]);
  });

  it("counts and collects dirty rows across the three tables, stripping dirty/rev", async () => {
    const pet = await newPet();
    await newRecord(pet.id);
    await scheduleRepo.add({ petId: pet.id, recordType: "medication", title: "藥", rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01" });
    expect(await syncRepo.countDirty()).toBe(3);
    const rows = await syncRepo.collectDirty(10);
    expect(rows.map((r) => r.table)).toEqual(["pets", "records", "schedules"]);
    expect(rows[0]).toMatchObject({ id: pet.id, updatedAt: pet.updatedAt });
    expect(rows[0].data).not.toHaveProperty("dirty");
    expect(rows[0].data).toMatchObject({ name: "小黑" });
    expect(await syncRepo.collectDirty(2)).toHaveLength(2);
  });

  it("markClean clears dirty and stores rev, but keeps a row edited in flight dirty", async () => {
    const pet = await newPet();
    const [row] = await syncRepo.collectDirty(10);
    await petRepo.update(pet.id, { name: "改了" });
    await syncRepo.markClean([{ table: "pets", id: pet.id, rev: 7, updatedAt: row.updatedAt }]);
    expect((await db.pets.get(pet.id))?.dirty).toBe(1);
    const [again] = await syncRepo.collectDirty(10);
    await syncRepo.markClean([{ table: "pets", id: pet.id, rev: 8, updatedAt: again.updatedAt }]);
    expect(await db.pets.get(pet.id)).toMatchObject({ dirty: 0, rev: 8 });
    expect(await syncRepo.countDirty()).toBe(0);
  });

  it("applyPulled inserts, overwrites clean rows, keeps newer dirty rows, and advances the cursor last", async () => {
    const pet = await newPet();
    await syncRepo.markClean([{ table: "pets", id: pet.id, rev: 1, updatedAt: pet.updatedAt }]);
    const dirtyPet = await newPet("本機新");
    await syncRepo.applyPulled(
      [serverPet("new1", t1, 5), serverPet(pet.id, t2, 6, { name: "遠端改" }), serverPet(dirtyPet.id, t0, 7, { name: "遠端舊" })],
      7,
    );
    expect(await db.pets.get("new1")).toMatchObject({ name: "遠端", dirty: 0, rev: 5 });
    expect(await db.pets.get(pet.id)).toMatchObject({ name: "遠端改", dirty: 0, rev: 6 });
    expect(await db.pets.get(dirtyPet.id)).toMatchObject({ name: "本機新", dirty: 1 });
    expect(await syncRepo.getCursor()).toBe(7);
    await syncRepo.applyPulled([serverPet("new2", t1, 9)], null);
    expect(await syncRepo.getCursor()).toBe(7);
  });

  it("applyPulled drops a different local record that holds the same occurrenceKey", async () => {
    const pet = await newPet();
    const mine = await newRecord(pet.id, "s1:2026-09-24:08:00");
    const remote: ServerRow = { table: "records", id: "theirs", rev: 3, updatedAt: t2, data: { id: "theirs", petId: pet.id, type: "water", occurredAt: t1, photoIds: [], payload: {}, source: "todo", occurrenceKey: "s1:2026-09-24:08:00", createdAt: t2, updatedAt: t2 } };
    await syncRepo.applyPulled([remote], 3);
    expect(await db.records.get(mine.id)).toBeUndefined();
    expect(await db.records.get("theirs")).toMatchObject({ occurrenceKey: "s1:2026-09-24:08:00", dirty: 0 });
  });

  it("applies a soft delete as a row, not a physical delete", async () => {
    await syncRepo.applyPulled([{ ...serverPet("gone", t1, 2), deletedAt: t1, data: { ...serverPet("gone", t1, 2).data, deletedAt: t1 } }], 2);
    expect(await db.pets.get("gone")).toMatchObject({ deletedAt: t1, dirty: 0 });
    expect(await petRepo.listAll()).toEqual([]);
  });

  it("deleteLocal removes the row physically", async () => {
    const pet = await newPet();
    await syncRepo.deleteLocal("pets", pet.id);
    expect(await db.pets.get(pet.id)).toBeUndefined();
  });

  it("markAllDirty flags every row and resets the cursor", async () => {
    const pet = await newPet();
    await syncRepo.markClean([{ table: "pets", id: pet.id, rev: 1, updatedAt: pet.updatedAt }]);
    await settingsRepo.set(SETTING_KEYS.syncCursor, 9);
    await syncRepo.markAllDirty();
    expect((await db.pets.get(pet.id))?.dirty).toBe(1);
    expect(await syncRepo.getCursor()).toBe(0);
  });

  it("wipeLocal clears everything except the account cache", async () => {
    const pet = await newPet();
    await newRecord(pet.id);
    await settingsRepo.set(SETTING_KEYS.account, { user: { id: "u" } });
    await settingsRepo.set(SETTING_KEYS.currentPetId, pet.id);
    await settingsRepo.set(SETTING_KEYS.syncCursor, 9);
    await syncRepo.wipeLocal();
    expect(await db.pets.count()).toBe(0);
    expect(await db.records.count()).toBe(0);
    expect(await settingsRepo.get(SETTING_KEYS.currentPetId, null)).toBeNull();
    expect(await syncRepo.getCursor()).toBe(0);
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toEqual({ user: { id: "u" } });
  });
});
```

- [ ] **Step 3: 實作 syncRepo**

`src/data/repos/syncRepo.ts`:

```ts
import type { Table } from "dexie";
import { db } from "@/data/db";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import type { Dirty } from "@/data/types";
import { stripSyncFields } from "@/domain/sync/fields";
import { decideApply } from "@/domain/sync/merge";
import { SYNC_TABLES, type ServerRow, type SyncRow, type SyncTable } from "@/domain/sync/types";

interface SyncableRow {
  id: string;
  updatedAt: string;
  deletedAt?: string;
  dirty: Dirty;
  rev?: number;
}

function table(name: SyncTable): Table<SyncableRow, string> {
  return db.table(name) as Table<SyncableRow, string>;
}

const SYNC_STORES = [db.pets, db.records, db.schedules];

export const syncRepo = {
  async countDirty(): Promise<number> {
    const counts = await Promise.all(SYNC_TABLES.map((t) => table(t).where("dirty").equals(1).count()));
    return counts.reduce((a, b) => a + b, 0);
  },

  /** Up to `limit` dirty rows, tables in SYNC_TABLES order; `data` is the row without dirty/rev. */
  async collectDirty(limit: number): Promise<SyncRow[]> {
    const out: SyncRow[] = [];
    for (const t of SYNC_TABLES) {
      if (out.length >= limit) break;
      const rows = await table(t).where("dirty").equals(1).limit(limit - out.length).toArray();
      for (const r of rows) {
        const row: SyncRow = { table: t, id: r.id, updatedAt: r.updatedAt, data: stripSyncFields(r) as Record<string, unknown> };
        if (r.deletedAt) row.deletedAt = r.deletedAt;
        out.push(row);
      }
    }
    return out;
  },

  /** Only a row whose updatedAt still matches what was sent becomes clean; an in-flight edit stays dirty. */
  async markClean(rows: { table: SyncTable; id: string; rev: number; updatedAt: string }[]): Promise<void> {
    await db.transaction("rw", SYNC_STORES, async () => {
      for (const r of rows) {
        const current = await table(r.table).get(r.id);
        if (current && current.updatedAt === r.updatedAt) await table(r.table).update(r.id, { dirty: 0, rev: r.rev });
      }
    });
  },

  /** One transaction per page; the cursor moves only after every row of the page is in. */
  async applyPulled(rows: ServerRow[], cursor: number | null): Promise<void> {
    await db.transaction("rw", [...SYNC_STORES, db.settings], async () => {
      for (const r of rows) {
        const tbl = table(r.table);
        const local = await tbl.get(r.id);
        if (decideApply(local, r) === "keepLocal") continue;
        // Two devices ticked the same todo offline: the server's record wins, the local twin goes.
        const key = r.table === "records" && !r.deletedAt ? r.data.occurrenceKey : undefined;
        if (typeof key === "string") {
          const other = await db.records.where("occurrenceKey").equals(key).first();
          if (other && other.id !== r.id) await db.records.delete(other.id);
        }
        await tbl.put({ ...(r.data as Omit<SyncableRow, "dirty" | "rev">), id: r.id, dirty: 0, rev: r.rev });
      }
      if (cursor !== null) await db.settings.put({ key: SETTING_KEYS.syncCursor, value: cursor });
    });
  },

  async deleteLocal(name: SyncTable, id: string): Promise<void> {
    await table(name).delete(id);
  },

  /** Entering a household: everything local is new to that household. */
  async markAllDirty(): Promise<void> {
    await db.transaction("rw", [...SYNC_STORES, db.settings], async () => {
      for (const t of SYNC_TABLES) await table(t).toCollection().modify({ dirty: 1 });
      await db.settings.put({ key: SETTING_KEYS.syncCursor, value: 0 });
    });
  },

  /** Everything goes except the account cache (the user stays signed in). */
  async wipeLocal(): Promise<void> {
    await db.transaction("rw", [db.pets, db.records, db.photos, db.schedules, db.settings], async () => {
      const account = await db.settings.get(SETTING_KEYS.account);
      await Promise.all([db.pets.clear(), db.records.clear(), db.photos.clear(), db.schedules.clear(), db.settings.clear()]);
      if (account) await db.settings.put(account);
    });
  },

  getCursor(): Promise<number> {
    return settingsRepo.get<number>(SETTING_KEYS.syncCursor, 0);
  },
};
```

- [ ] **Step 4: 跑測試通過**

Run: `npm run test -- --project src syncRepo` → 8 passed。`npm run typecheck` 無錯。

- [ ] **Step 5: Commit**

```
git add -A
git commit -m "feat: syncRepo for dirty collection, pull application and local wipe"
```

---
### Task 12: `accountStore` 與 `useAccount`

**Files:**
- Create: `src/sync/account.ts`, `src/sync/account.test.ts`, `src/hooks/useAccount.ts`, `src/platform/navigate.ts`

**Interfaces:**
- Produces:
  - `type AccountState = { status: "unknown" } | { status: "signedOut" } | { status: "noHousehold"; user: AccountUser } | { status: "ready"; user: AccountUser; household: AccountHousehold }`
  - `accountStore.get(): AccountState`、`subscribe(cb): () => void`
  - `accountStore.refresh(): Promise<AccountState>`(打 `/api/me`;成功寫快取;`NetworkError` 或 5xx 用快取;401 → `signedOut`)
  - `accountStore.init(): () => void`(註冊 401 handler、visibilitychange、首次 refresh;回傳清理函式;重複呼叫只做一次)
  - `accountStore.signIn(returnPath: string): void`(整頁導向)
  - `accountStore.signOut(): Promise<void>`
  - `accountStore.expire(): Promise<void>`(401 用;之前若已登入 toast 一次)
  - `useAccount(): AccountState`
- Consumes: `api`(Task 4)、`settingsRepo`(Task 10 的 `SETTING_KEYS.account`)、`AccountInfo`。

- [ ] **Step 1: 失敗測試**

`src/sync/account.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import type { AccountInfo } from "@/domain/sync/types";
import { accountStore } from "@/sync/account";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { toast } from "sonner";

const info: AccountInfo = { user: { id: "u1", email: "a@x", displayName: "Amy" }, household: null };
const ready: AccountInfo = { ...info, household: { id: "h1", name: "家", joinedAt: "2026-09-24T00:00:00.000Z", icsToken: "tok" } };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("accountStore", () => {
  beforeEach(async () => {
    await db.settings.clear();
    accountStore.resetForTests();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("starts unknown, then reflects /api/me and caches it", async () => {
    expect(accountStore.get().status).toBe("unknown");
    vi.stubGlobal("fetch", vi.fn(async () => json(info)));
    await accountStore.refresh();
    expect(accountStore.get()).toEqual({ status: "noHousehold", user: info.user });
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toEqual(info);
    vi.stubGlobal("fetch", vi.fn(async () => json(ready)));
    await accountStore.refresh();
    expect(accountStore.get()).toEqual({ status: "ready", user: ready.user, household: ready.household });
  });

  it("falls back to the cache when offline, signedOut when there is none", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    await accountStore.refresh();
    expect(accountStore.get().status).toBe("signedOut");
    await settingsRepo.set(SETTING_KEYS.account, ready);
    await accountStore.refresh();
    expect(accountStore.get().status).toBe("ready");
  });

  it("a 401 signs out, clears the cache and toasts once if the user had been signed in", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(ready)));
    await accountStore.refresh();
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "unauthorized" }, 401)));
    await accountStore.refresh();
    expect(accountStore.get().status).toBe("signedOut");
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toBeNull();
    expect(toast.error).toHaveBeenCalledWith("登入已過期,請重新登入");
    vi.mocked(toast.error).mockClear();
    await accountStore.refresh();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("notifies subscribers on every change and signOut posts to the API", async () => {
    const cb = vi.fn();
    const off = accountStore.subscribe(cb);
    const fetchMock = vi.fn(async (url: string) => (url === "/api/auth/logout" ? new Response(null, { status: 204 }) : json(ready)));
    vi.stubGlobal("fetch", fetchMock);
    await accountStore.refresh();
    await accountStore.signOut();
    expect(cb).toHaveBeenCalledTimes(2);
    expect(accountStore.get().status).toBe("signedOut");
    expect(fetchMock.mock.calls.some(([url]) => url === "/api/auth/logout")).toBe(true);
    off();
  });

  it("signIn navigates to the start route with the return path", () => {
    accountStore.signIn("/join/abc");
    expect(assignLocation).toHaveBeenCalledWith("/api/auth/google/start?return=%2Fjoin%2Fabc");
  });
});
```

測試檔頂端另加(jsdom 的 `window.location` 不能被 stub,所以導向包在 `src/platform/navigate.ts` 裡再 mock 模組):

```ts
vi.mock("@/platform/navigate", () => ({ assignLocation: vi.fn() }));
import { assignLocation } from "@/platform/navigate";
```

`src/platform/navigate.ts`(新檔):

```ts
/** Full-page navigation (OAuth redirects); kept here so stores stay testable. */
export function assignLocation(url: string): void {
  window.location.assign(url);
}
```

- [ ] **Step 2: 實作**

`src/sync/account.ts`:

```ts
import { toast } from "sonner";
import { api, ApiError, NetworkError, setUnauthorizedHandler } from "@/data/api";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import type { AccountHousehold, AccountInfo, AccountUser } from "@/domain/sync/types";
import { assignLocation } from "@/platform/navigate";

export type AccountState =
  | { status: "unknown" }
  | { status: "signedOut" }
  | { status: "noHousehold"; user: AccountUser }
  | { status: "ready"; user: AccountUser; household: AccountHousehold };

function fromInfo(info: AccountInfo): AccountState {
  return info.household ? { status: "ready", user: info.user, household: info.household } : { status: "noHousehold", user: info.user };
}

let state: AccountState = { status: "unknown" };
let initialised = false;
const listeners = new Set<() => void>();

function set(next: AccountState): void {
  state = next;
  listeners.forEach((cb) => cb());
}

async function useCache(): Promise<void> {
  const cached = await settingsRepo.get<AccountInfo | null>(SETTING_KEYS.account, null);
  set(cached ? fromInfo(cached) : { status: "signedOut" });
}

export const accountStore = {
  get(): AccountState {
    return state;
  },

  subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },

  async refresh(): Promise<AccountState> {
    try {
      const info = await api.get<AccountInfo>("/api/me");
      await settingsRepo.set(SETTING_KEYS.account, info);
      set(fromInfo(info));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) await this.expire();
      else if (err instanceof NetworkError || err instanceof ApiError) await useCache(); // offline, SPA fallback, or a server error: keep what we knew
      else throw err;
    }
    return state;
  },

  /** 401 anywhere: the session is gone. Sync stops through the store's subscribers. */
  async expire(): Promise<void> {
    const wasSignedIn = state.status === "ready" || state.status === "noHousehold";
    await settingsRepo.remove(SETTING_KEYS.account);
    set({ status: "signedOut" });
    if (wasSignedIn) toast.error("登入已過期,請重新登入");
  },

  /** Full-page navigation: Google's consent screen must not open inside a fetch. */
  signIn(returnPath: string): void {
    assignLocation(`/api/auth/google/start?return=${encodeURIComponent(returnPath)}`);
  },

  async signOut(): Promise<void> {
    try {
      await api.post("/api/auth/logout");
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 401)) throw err;
    }
    await settingsRepo.remove(SETTING_KEYS.account);
    set({ status: "signedOut" });
  },

  /** Called once from the router root; returns the cleanup. */
  init(): () => void {
    if (initialised) return () => {};
    initialised = true;
    setUnauthorizedHandler(() => void this.expire());
    const onVisible = () => {
      if (document.visibilityState === "visible") void this.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    void this.refresh();
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      setUnauthorizedHandler(undefined);
      initialised = false;
    };
  },

  resetForTests(): void {
    state = { status: "unknown" };
    listeners.clear();
    initialised = false;
  },
};
```

`src/hooks/useAccount.ts`:

```ts
import { useSyncExternalStore } from "react";
import { accountStore, type AccountState } from "@/sync/account";

export function useAccount(): AccountState {
  return useSyncExternalStore(accountStore.subscribe, accountStore.get, accountStore.get);
}
```

- [ ] **Step 3: 跑測試通過**

Run: `npm run test -- --project src account` → 5 passed。`npm run typecheck` 無錯。

- [ ] **Step 4: Commit**

```
git add -A
git commit -m "feat: account store with cached /api/me state and sign-in/out"
```

---

### Task 13: 同步引擎、`useSyncStatus`、啟動接線

**Files:**
- Create: `src/sync/engine.ts`, `src/sync/engine.test.ts`, `src/hooks/useSyncStatus.ts`, `src/app/SyncBoot.tsx`
- Modify: `src/app/router.tsx`

**Interfaces:**
- Produces:
  - `SyncStatus { phase: "idle" | "syncing" | "offline" | "error"; pendingCount: number; lastSyncedAt?: string; errorMessage?: string }`
  - `syncEngine.getStatus()`、`subscribe(cb)`、`start()`、`stop()`、`syncNow(): Promise<void>`(不需 `start()` 也能呼叫;單飛)
  - `useSyncStatus(): SyncStatus`
  - `SyncBoot`:無畫面的 router 根元素,`useEffect` 內 `accountStore.init()` 並依 `ready` 切換 `syncEngine.start()/stop()`
- Consumes: `syncRepo`(Task 11)、`api`、`PUSH_LIMIT`/`PULL_LIMIT`、`accountStore`(Task 12)。

- [ ] **Step 1: 失敗測試**

`src/sync/engine.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { petRepo } from "@/data/repos/petRepo";
import { recordRepo } from "@/data/repos/recordRepo";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { syncRepo } from "@/data/repos/syncRepo";
import type { PullResponse, PushRequest, PushResponse, ServerRow } from "@/domain/sync/types";
import { syncEngine } from "@/sync/engine";

const t0 = "2026-09-24T09:00:00.000Z";
const t9 = "2026-09-24T23:00:00.000Z";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

type Handlers = { push?: (req: PushRequest, n: number) => PushResponse | Response; pull?: (since: number, n: number) => PullResponse };

/** fetch mock that routes push/pull and records the call order. */
function server(h: Handlers) {
  const calls: string[] = [];
  let pushes = 0;
  let pulls = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(url.replace(/\?.*$/, ""));
    if (url.startsWith("/api/sync/push")) {
      const req = JSON.parse(String(init?.body)) as PushRequest;
      const out = h.push ? h.push(req, ++pushes) : acceptAll(req);
      return out instanceof Response ? out : json(out);
    }
    if (url.startsWith("/api/sync/pull")) {
      const since = Number(new URL(url, "http://x").searchParams.get("since"));
      return json(h.pull ? h.pull(since, ++pulls) : { rows: [], nextCursor: since, done: true });
    }
    return json({}, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}

function acceptAll(req: PushRequest): PushResponse {
  return { accepted: req.rows.map((r, i) => ({ table: r.table, id: r.id, rev: i + 1 })), replaced: [], deduped: [] };
}

function serverPet(id: string, rev: number, name: string, updatedAt = t9): ServerRow {
  return { table: "pets", id, rev, updatedAt, data: { id, name, species: "cat", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: t0, updatedAt } };
}

describe("syncEngine", () => {
  beforeEach(async () => {
    await Promise.all([db.pets.clear(), db.records.clear(), db.schedules.clear(), db.settings.clear()]);
    syncEngine.resetForTests();
  });
  afterEach(() => {
    syncEngine.stop();
    vi.unstubAllGlobals();
  });

  it("pushes dirty rows, marks them clean, then pulls and advances the cursor", async () => {
    const pet = await petRepo.create({ name: "小黑", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const { calls } = server({ pull: (since) => ({ rows: [serverPet("remote", 5, "遠端")], nextCursor: 5, done: true }) });
    await syncEngine.syncNow();
    expect(calls).toEqual(["/api/sync/push", "/api/sync/pull"]);
    expect(await db.pets.get(pet.id)).toMatchObject({ dirty: 0, rev: 1 });
    expect(await db.pets.get("remote")).toMatchObject({ name: "遠端", dirty: 0 });
    expect(await syncRepo.getCursor()).toBe(5);
    const status = syncEngine.getStatus();
    expect(status.phase).toBe("idle");
    expect(status.pendingCount).toBe(0);
    expect(status.lastSyncedAt).toBeDefined();
    expect(await settingsRepo.get(SETTING_KEYS.lastSyncedAt, null)).toBe(status.lastSyncedAt);
  });

  it("applies replaced rows and deletes deduped locals", async () => {
    const pet = await petRepo.create({ name: "本機", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const rec = await recordRepo.add({ petId: pet.id, type: "water", occurredAt: t0, photoIds: [], payload: {}, source: "todo", occurrenceKey: "k" });
    server({
      push: (req) => ({
        accepted: [],
        replaced: [serverPet(pet.id, 3, "伺服器版")],
        deduped: [{ table: "records", localId: rec.id, serverId: "other" }],
      }),
    });
    await syncEngine.syncNow();
    expect(await db.pets.get(pet.id)).toMatchObject({ name: "伺服器版", dirty: 0, rev: 3 });
    expect(await db.records.get(rec.id)).toBeUndefined();
    expect(syncEngine.getStatus().phase).toBe("idle");
  });

  it("push loop stops when nothing is accepted and the dirty count does not fall", async () => {
    await petRepo.create({ name: "卡住", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const { fetchMock } = server({ push: () => ({ accepted: [], replaced: [], deduped: [] }) });
    await syncEngine.syncNow();
    const pushCalls = fetchMock.mock.calls.filter(([u]) => String(u).startsWith("/api/sync/push")).length;
    expect(pushCalls).toBeLessThanOrEqual(2);
    expect(syncEngine.getStatus().phase).toBe("idle");
  });

  it("pulls page after page until done", async () => {
    server({
      pull: (since) => (since === 0 ? { rows: [serverPet("a", 1, "a"), serverPet("b", 2, "b")], nextCursor: 2, done: false } : { rows: [serverPet("c", 3, "c")], nextCursor: 3, done: true }),
    });
    await syncEngine.syncNow();
    expect(await db.pets.count()).toBe(3);
    expect(await syncRepo.getCursor()).toBe(3);
  });

  it("a row edited while its push is in flight stays dirty", async () => {
    const pet = await petRepo.create({ name: "飛行", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    server({
      push: (req, n) => {
        if (n === 1) {
          // respond only after the test edits the row
          return new Response(new ReadableStream({ async start(ctrl) { await gate; ctrl.enqueue(new TextEncoder().encode(JSON.stringify(acceptAll(req)))); ctrl.close(); } }), { headers: { "content-type": "application/json" } });
        }
        return acceptAll(req);
      },
    });
    const done = syncEngine.syncNow();
    await new Promise((r) => setTimeout(r, 10));
    await petRepo.update(pet.id, { name: "飛行中改" });
    release();
    await done;
    expect(await db.pets.get(pet.id)).toMatchObject({ name: "飛行中改", dirty: 0 });
    const pushBodies = vi.mocked(fetch).mock.calls.filter(([u]) => String(u).startsWith("/api/sync/push"));
    expect(pushBodies.length).toBe(2);
  });

  it("goes offline quietly and reports other errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await syncEngine.syncNow();
    expect(syncEngine.getStatus().phase).toBe("offline");
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "internal", message: "boom" }, 500)));
    await syncEngine.syncNow();
    expect(syncEngine.getStatus()).toMatchObject({ phase: "error", errorMessage: "boom" });
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "unauthorized" }, 401)));
    await syncEngine.syncNow();
    expect(syncEngine.getStatus().phase).toBe("idle");
  });

  it("start() syncs once and re-syncs 3 s after a local write", async () => {
    // Leave setImmediate/queueMicrotask real: fake-indexeddb schedules its work with them.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const { fetchMock } = server({});
    syncEngine.start();
    await vi.advanceTimersByTimeAsync(50);
    const before = fetchMock.mock.calls.length;
    await petRepo.create({ name: "新", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    await vi.advanceTimersByTimeAsync(3500);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(before);
    expect(syncEngine.getStatus().pendingCount).toBe(0);
    syncEngine.stop();
    vi.useRealTimers();
  });
});
```

- [ ] **Step 2: 實作 engine.ts**

`src/sync/engine.ts`:

```ts
import { liveQuery } from "dexie";
import { api, ApiError, isOffline } from "@/data/api";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { syncRepo } from "@/data/repos/syncRepo";
import { PULL_LIMIT, PUSH_LIMIT, type PullResponse, type PushResponse } from "@/domain/sync/types";
import { nowIso } from "@/domain/time";

export interface SyncStatus {
  phase: "idle" | "syncing" | "offline" | "error";
  pendingCount: number;
  lastSyncedAt?: string;
  errorMessage?: string;
}

const DEBOUNCE_MS = 3_000;
const PERIOD_MS = 5 * 60_000;
const MAX_PUSH_ROUNDS = 20;

let status: SyncStatus = { phase: "idle", pendingCount: 0 };
const listeners = new Set<() => void>();
let active = false;
let current: Promise<void> | null = null;
let runAgain = false;
let debounce: ReturnType<typeof setTimeout> | undefined;
let period: ReturnType<typeof setInterval> | undefined;
let unsubscribeCount: (() => void) | undefined;

function set(patch: Partial<SyncStatus>): void {
  status = { ...status, ...patch };
  listeners.forEach((cb) => cb());
}

async function pushAll(): Promise<void> {
  let lastPending = Number.POSITIVE_INFINITY;
  for (let round = 0; round < MAX_PUSH_ROUNDS; round++) {
    const rows = await syncRepo.collectDirty(PUSH_LIMIT);
    if (rows.length === 0) return;
    const res = await api.post<PushResponse>("/api/sync/push", { rows });
    const sent = new Map(rows.map((r) => [`${r.table}/${r.id}`, r.updatedAt]));
    await syncRepo.markClean(res.accepted.map((a) => ({ ...a, updatedAt: sent.get(`${a.table}/${a.id}`) ?? "" })));
    await syncRepo.applyPulled(res.replaced, null);
    for (const d of res.deduped) await syncRepo.deleteLocal(d.table, d.localId);
    const pending = await syncRepo.countDirty();
    // Nothing accepted and nothing resolved: pushing the same rows again would only spin.
    if (res.accepted.length === 0 && pending >= lastPending) return;
    lastPending = pending;
  }
}

async function pullAll(): Promise<void> {
  let since = await syncRepo.getCursor();
  for (;;) {
    const res = await api.get<PullResponse>(`/api/sync/pull?since=${since}&limit=${PULL_LIMIT}`);
    await syncRepo.applyPulled(res.rows, res.nextCursor);
    since = res.nextCursor;
    if (res.done) return;
  }
}

async function run(): Promise<void> {
  set({ phase: "syncing", errorMessage: undefined });
  try {
    await pushAll();
    await pullAll();
    const at = nowIso();
    await settingsRepo.set(SETTING_KEYS.lastSyncedAt, at);
    set({ phase: "idle", lastSyncedAt: at, pendingCount: await syncRepo.countDirty() });
  } catch (err) {
    if (isOffline(err)) set({ phase: "offline" });
    else if (err instanceof ApiError && err.status === 401) set({ phase: "idle" }); // the account store signs out and stops us
    else {
      console.error(err);
      set({ phase: "error", errorMessage: err instanceof Error ? err.message : String(err) });
    }
  }
}

function schedule(): void {
  clearTimeout(debounce);
  debounce = setTimeout(() => void syncEngine.syncNow(), DEBOUNCE_MS);
}

export const syncEngine = {
  getStatus(): SyncStatus {
    return status;
  },

  subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },

  /** Single flight; a call during a run queues exactly one more run. */
  syncNow(): Promise<void> {
    if (current) {
      runAgain = true;
      return current;
    }
    current = run().finally(() => {
      current = null;
      if (runAgain) {
        runAgain = false;
        void syncEngine.syncNow();
      }
    });
    return current;
  },

  /** Wires the triggers: dirty count rising (debounced), online, foreground, every 5 min, and one run now. */
  start(): void {
    if (active) return;
    active = true;
    void settingsRepo.get<string | null>(SETTING_KEYS.lastSyncedAt, null).then((at) => at && set({ lastSyncedAt: at }));
    unsubscribeCount = liveQuery(() => syncRepo.countDirty()).subscribe({
      next: (n) => {
        const prev = status.pendingCount;
        set({ pendingCount: n });
        if (n > prev) schedule();
      },
      error: (err) => console.error(err),
    }).unsubscribe;
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    period = setInterval(() => {
      if (document.visibilityState === "visible") void syncEngine.syncNow();
    }, PERIOD_MS);
    void syncEngine.syncNow();
  },

  stop(): void {
    if (!active) return;
    active = false;
    unsubscribeCount?.();
    unsubscribeCount = undefined;
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", onVisible);
    clearTimeout(debounce);
    clearInterval(period);
    runAgain = false;
  },

  resetForTests(): void {
    this.stop();
    status = { phase: "idle", pendingCount: 0 };
    listeners.clear();
    current = null;
  },
};

function onOnline(): void {
  void syncEngine.syncNow();
}

function onVisible(): void {
  if (document.visibilityState === "visible") void syncEngine.syncNow();
}
```

`src/hooks/useSyncStatus.ts`:

```ts
import { useSyncExternalStore } from "react";
import { syncEngine, type SyncStatus } from "@/sync/engine";

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(syncEngine.subscribe, syncEngine.getStatus, syncEngine.getStatus);
}
```

- [ ] **Step 3: 跑測試通過**

Run: `npm run test -- --project src engine` → 7 passed。若「飛行中」那條因 `ReadableStream` 在 jsdom 下不可用而失敗,改成用一個 `await gate` 的 async handler:`push: async (req, n) => { if (n === 1) await gate; return acceptAll(req); }`,並把 `server()` 的 handler 型別改成可回傳 Promise。

- [ ] **Step 4: 啟動接線**

`src/app/SyncBoot.tsx`:

```tsx
import { useEffect } from "react";
import { Outlet } from "react-router";
import { accountStore } from "@/sync/account";
import { syncEngine } from "@/sync/engine";

/** Router root: keeps the account state fresh and runs the sync engine while a household is ready. */
export function SyncBoot() {
  useEffect(() => {
    const cleanupAccount = accountStore.init();
    let wasReady = false;
    const unsubscribe = accountStore.subscribe(() => {
      const ready = accountStore.get().status === "ready";
      if (ready && !wasReady) syncEngine.start();
      if (!ready && wasReady) syncEngine.stop();
      wasReady = ready;
    });
    return () => {
      unsubscribe();
      syncEngine.stop();
      cleanupAccount();
    };
  }, []);
  return <Outlet />;
}
```

`src/app/router.tsx`:把現有的根路由包進一個 pathless layout:

```tsx
export const router = createBrowserRouter([
  {
    element: <SyncBoot />,
    children: [
      {
        path: "/",
        element: <AppShell />,
        children: [ …既有 children 不動… ],
      },
    ],
  },
]);
```

(Task 16 會在 `SyncBoot` 的 children 加 `/join/:token`。)

- [ ] **Step 5: 驗證與 commit**

Run: `npm run typecheck && npm run test && npm run build` → 全綠。`npm run test:e2e` → 既有 25 條仍過(未登入時 `/api/me` 在 preview 回 HTML → `NetworkError` → `signedOut`,引擎不啟動)。

```
git add -A
git commit -m "feat: sync engine with push/pull loop, triggers and router-level bootstrap"
```

---
### Task 14: 帳號與同步頁、清空本機、隱私頁、更多頁三列

**Files:**
- Create: `src/domain/sync/statusText.ts`, `src/domain/sync/statusText.test.ts`, `src/domain/sync/invite.ts`, `src/domain/sync/invite.test.ts`, `src/components/account/SyncStatusCard.tsx`, `src/components/account/WipeLocalDialog.tsx`, `src/components/account/HouseholdNameForm.tsx`, `src/pages/more/PrivacyPage.tsx`, `src/app/config.ts`
- Modify: `src/pages/more/AccountPage.tsx`(整個換掉 Task 4 的暫時版), `src/pages/MorePage.tsx`, `src/app/router.tsx`

**Interfaces:**
- Produces:
  - `describeSync(status: SyncStatus): string`(純函式:`syncing` → 「同步中…」;`offline` → 「離線」;`error` → 「同步失敗」;`pendingCount > 0` → 「待上傳 N 筆」;有 `lastSyncedAt` → 「已同步 HH:mm」;否則 「尚未同步」)
  - `extractInviteToken(text: string): string | null`(接受完整網址 `…/join/<token>`、或純 token(43 個 base64url 字元);其他回 `null`)
  - `HouseholdNameForm({ submitLabel, onSubmit(name): Promise<void> })`(react-hook-form + zod:1–20 字,trim)
  - `WipeLocalDialog({ open, onOpenChange, onDone? })`(勾選確認後 `syncRepo.wipeLocal()`,toast「已清空本機資料」,導回首頁)
  - `SyncStatusCard()`(讀 `useSyncStatus`,「立即同步」呼叫 `syncEngine.syncNow()`)
  - `MAINTAINER_NAME`(`src/app/config.ts`,預設 "Wayne")

- [ ] **Step 1: 純函式與測試**

`src/domain/sync/statusText.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { describeSync } from "./statusText";

describe("describeSync", () => {
  it("prefers the transient phases, then pending, then the last sync time", () => {
    expect(describeSync({ phase: "syncing", pendingCount: 3 })).toBe("同步中…");
    expect(describeSync({ phase: "offline", pendingCount: 3 })).toBe("離線");
    expect(describeSync({ phase: "error", pendingCount: 0 })).toBe("同步失敗");
    expect(describeSync({ phase: "idle", pendingCount: 3 })).toBe("待上傳 3 筆");
    expect(describeSync({ phase: "idle", pendingCount: 0, lastSyncedAt: "2026-09-24T01:05:00.000Z" })).toMatch(/^已同步 \d{2}:\d{2}$/);
    expect(describeSync({ phase: "idle", pendingCount: 0 })).toBe("尚未同步");
  });
});
```

`src/domain/sync/statusText.ts`:

```ts
import type { SyncStatus } from "@/sync/engine";
import { timeLabel } from "@/domain/time";

export function describeSync(s: SyncStatus): string {
  if (s.phase === "syncing") return "同步中…";
  if (s.phase === "offline") return "離線";
  if (s.phase === "error") return "同步失敗";
  if (s.pendingCount > 0) return `待上傳 ${s.pendingCount} 筆`;
  return s.lastSyncedAt ? `已同步 ${timeLabel(s.lastSyncedAt)}` : "尚未同步";
}
```

(`SyncStatus` 是 `import type`,`src/domain` 仍不依賴執行期的引擎程式。)

`src/domain/sync/invite.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { extractInviteToken } from "./invite";

const tok = "a".repeat(43);

describe("extractInviteToken", () => {
  it("reads a token out of a join URL or a bare token", () => {
    expect(extractInviteToken(`https://pet-health.pet-health.workers.dev/join/${tok}`)).toBe(tok);
    expect(extractInviteToken(` ${tok} \n`)).toBe(tok);
    expect(extractInviteToken(`/join/${tok}?x=1`)).toBe(tok);
  });
  it("rejects anything else", () => {
    expect(extractInviteToken("")).toBeNull();
    expect(extractInviteToken("https://example.com/")).toBeNull();
    expect(extractInviteToken("short")).toBeNull();
  });
});
```

`src/domain/sync/invite.ts`:

```ts
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** A pasted invite link or the token by itself. */
export function extractInviteToken(text: string): string | null {
  const trimmed = text.trim();
  if (TOKEN.test(trimmed)) return trimmed;
  const m = /\/join\/([A-Za-z0-9_-]{43})(?:[/?#]|$)/.exec(trimmed);
  return m ? m[1] : null;
}
```

Run: `npm run test -- --project src statusText invite` → 通過。

- [ ] **Step 2: 共用元件**

`src/app/config.ts`:

```ts
/** Shown on the privacy page as the person who runs this instance. */
export const MAINTAINER_NAME = "Wayne";
```

`src/components/account/HouseholdNameForm.tsx`:

```tsx
import { zodResolver } from "@hookform/resolvers/zod";
import { LoaderCircle } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const schema = z.object({ name: z.string().trim().min(1, "請輸入家庭名稱").max(20, "最多 20 個字") });
type Values = z.infer<typeof schema>;

interface Props {
  submitLabel: string;
  onSubmit: (name: string) => Promise<void>;
}

export function HouseholdNameForm({ submitLabel, onSubmit }: Props) {
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { name: "" } });
  const { isSubmitting } = form.formState;
  return (
    <form className="space-y-3" onSubmit={form.handleSubmit((v) => onSubmit(v.name))}>
      <Field label="家庭名稱" htmlFor="household-name" error={form.formState.errors.name?.message} hint="例如「我們家」或「小黑的家」">
        <Input id="household-name" className="h-12" autoComplete="off" {...form.register("name")} />
      </Field>
      <Button type="submit" className="h-12 w-full rounded-pill text-base font-semibold" disabled={isSubmitting}>
        {isSubmitting && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}
        {submitLabel}
      </Button>
    </form>
  );
}
```

`src/components/account/WipeLocalDialog.tsx`:

```tsx
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { syncRepo } from "@/data/repos/syncRepo";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Extra sentence for the situation (e.g. after leaving a household). */
  reason?: string;
}

export function WipeLocalDialog({ open, onOpenChange, reason }: Props) {
  const navigate = useNavigate();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function wipe() {
    setBusy(true);
    try {
      await syncRepo.wipeLocal();
      onOpenChange(false);
      toast.success("已清空本機資料");
      navigate("/");
    } catch (err) {
      console.error(err);
      toast.error("清空失敗,資料沒有變動");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setAgreed(false); onOpenChange(o); }}>
      <DialogContent className="rounded-card border border-border shadow-card">
        <DialogHeader>
          <DialogTitle className="font-heading">清空這台裝置的資料?</DialogTitle>
          <DialogDescription>
            {reason ? `${reason} ` : ""}所有寵物、紀錄、照片與提醒都會從這台裝置刪除,無法復原。建議先
            <Link to="/more/backup" className="underline" onClick={() => onOpenChange(false)}>匯出備份</Link>
            。若你已在家庭中,同步會把家庭的資料再下載回來。
          </DialogDescription>
        </DialogHeader>
        <Label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <Checkbox checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} />
          我知道這無法復原
        </Label>
        <DialogFooter className="flex-row justify-end gap-2">
          <Button variant="ghost" className="h-11 rounded-pill px-5" onClick={() => onOpenChange(false)}>取消</Button>
          <Button variant="destructive" className="h-11 rounded-pill px-5 font-semibold" disabled={!agreed || busy} onClick={wipe}>清空</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

`src/components/account/SyncStatusCard.tsx`:

```tsx
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { describeSync } from "@/domain/sync/statusText";
import { dayKey, timeLabel } from "@/domain/time";
import { useSyncStatus } from "@/hooks/useSyncStatus";
import { syncEngine } from "@/sync/engine";

export function SyncStatusCard() {
  const s = useSyncStatus();
  return (
    <section className="space-y-3 rounded-card bg-card p-4 shadow-card" aria-label="同步狀態">
      <h2 className="font-heading text-base">同步</h2>
      <p className="text-sm font-semibold">{describeSync(s)}</p>
      <p className="text-xs text-muted-foreground">
        {s.lastSyncedAt ? `上次同步 ${dayKey(s.lastSyncedAt)} ${timeLabel(s.lastSyncedAt)}` : "還沒有同步過"}
        {s.pendingCount > 0 && ` · 待上傳 ${s.pendingCount} 筆`}
      </p>
      {s.phase === "error" && (
        <p role="alert" className="text-sm text-destructive">同步失敗:{s.errorMessage ?? "未知錯誤"}。會在下次連線或開啟 App 時再試。</p>
      )}
      <Button variant="outline" className="h-11 w-full rounded-pill" disabled={s.phase === "syncing"} onClick={() => void syncEngine.syncNow()}>
        <RefreshCw size={16} aria-hidden="true" className={s.phase === "syncing" ? "animate-spin" : ""} />
        立即同步
      </Button>
    </section>
  );
}
```

- [ ] **Step 3: 帳號與同步頁(取代 Task 4 的版本)**

`src/pages/more/AccountPage.tsx`:

```tsx
import { LogIn, LogOut, Trash2, Users } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { HouseholdNameForm } from "@/components/account/HouseholdNameForm";
import { SyncStatusCard } from "@/components/account/SyncStatusCard";
import { WipeLocalDialog } from "@/components/account/WipeLocalDialog";
import { Field } from "@/components/form/Field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/data/api";
import { syncRepo } from "@/data/repos/syncRepo";
import type { AccountHousehold } from "@/domain/sync/types";
import { extractInviteToken } from "@/domain/sync/invite";
import { useAccount } from "@/hooks/useAccount";
import { accountStore } from "@/sync/account";

const RETURN_PATH = "/more/account";

function Card({ children }: { children: React.ReactNode }) {
  return <section className="space-y-3 rounded-card bg-card p-4 shadow-card">{children}</section>;
}

export default function AccountPage() {
  const account = useAccount();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [wipeOpen, setWipeOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [inviteText, setInviteText] = useState("");
  const [inviteError, setInviteError] = useState<string>();

  async function createHousehold(name: string) {
    try {
      const { household } = await api.post<{ household: AccountHousehold }>("/api/households", { name });
      await syncRepo.markAllDirty();
      await accountStore.refresh();
      toast.success(`已建立「${household.name}」,開始同步`);
    } catch (err) {
      console.error(err);
      toast.error("建立失敗,請再試一次");
    }
  }

  function openInvite() {
    const token = extractInviteToken(inviteText);
    if (!token) {
      setInviteError("這不是有效的邀請連結");
      return;
    }
    navigate(`/join/${token}`);
  }

  async function signOut() {
    try {
      await accountStore.signOut();
      toast.success("已登出,資料仍在這台手機上");
    } catch (err) {
      console.error(err);
      toast.error("登出失敗,請檢查連線後再試");
    }
  }

  const wipeButton = (
    <Button variant="outline" className="h-11 w-full rounded-pill text-destructive" onClick={() => setWipeOpen(true)}>
      <Trash2 size={16} aria-hidden="true" />
      清空本機資料
    </Button>
  );

  return (
    <>
      <TopBar title="帳號與同步" back />
      <main className="space-y-4 px-4">
        {params.get("login") === "error" && (
          <p role="alert" className="rounded-control bg-destructive/10 p-3 text-sm text-destructive">登入失敗,請再試一次。</p>
        )}

        {account.status === "unknown" && <p className="px-1 text-sm text-muted-foreground">讀取中…</p>}

        {account.status === "signedOut" && (
          <>
            <Card>
              <h2 className="font-heading text-base">還沒登入</h2>
              <ul className="list-inside list-disc space-y-1 text-sm text-muted-foreground">
                <li>資料仍在這台手機上,不登入也能繼續用。</li>
                <li>登入後可以和家人共用同一批紀錄與提醒。</li>
                <li>用 Google 帳號登入,只取名稱與 Email。</li>
              </ul>
              <Button className="h-12 w-full rounded-pill text-base font-semibold" onClick={() => accountStore.signIn(RETURN_PATH)}>
                <LogIn size={18} aria-hidden="true" />
                用 Google 登入
              </Button>
              <Link to="/more/privacy" className="block text-center text-sm text-primary-strong underline">關於與隱私</Link>
            </Card>
            <Card>{wipeButton}</Card>
          </>
        )}

        {account.status === "noHousehold" && (
          <>
            <Card>
              <h2 className="font-heading text-base">建立我的家庭</h2>
              <p className="text-sm text-muted-foreground">已登入 {account.user.email}。建立家庭後,這台手機的資料會上傳並開始同步。</p>
              <HouseholdNameForm submitLabel="建立家庭" onSubmit={createHousehold} />
            </Card>
            <Card>
              <h2 className="font-heading text-base">我有邀請連結</h2>
              <Field label="邀請連結" htmlFor="invite-link" error={inviteError}>
                <Input id="invite-link" className="h-12" placeholder="貼上 https://…/join/…" value={inviteText} onChange={(e) => { setInviteText(e.target.value); setInviteError(undefined); }} />
              </Field>
              <Button variant="outline" className="h-11 w-full rounded-pill" onClick={openInvite}>
                <Users size={16} aria-hidden="true" />
                前往加入
              </Button>
            </Card>
            <Card>
              <Button variant="ghost" className="h-11 w-full rounded-pill" onClick={() => setSignOutOpen(true)}>
                <LogOut size={16} aria-hidden="true" />
                登出
              </Button>
            </Card>
          </>
        )}

        {account.status === "ready" && (
          <>
            <Card>
              <h2 className="font-heading text-base">{account.household.name}</h2>
              <p className="text-sm text-muted-foreground">{account.user.displayName} · {account.user.email}</p>
              <Link to="/more/household" className="block text-sm text-primary-strong underline">家庭與成員</Link>
            </Card>
            <SyncStatusCard />
            <Card>
              <Button variant="ghost" className="h-11 w-full rounded-pill" onClick={() => setSignOutOpen(true)}>
                <LogOut size={16} aria-hidden="true" />
                登出這台裝置
              </Button>
              {wipeButton}
            </Card>
          </>
        )}
      </main>

      <ConfirmDialog
        open={signOutOpen}
        onOpenChange={setSignOutOpen}
        title="登出這台裝置?"
        description="只登出這台,本機資料保留,同步會停止;再登入即可繼續。"
        confirmLabel="登出"
        onConfirm={signOut}
      />
      <WipeLocalDialog open={wipeOpen} onOpenChange={setWipeOpen} />
    </>
  );
}
```

若 Task 4 的實測 1 回報「登入後回不到主畫面 App」,把 `signedOut` 卡片的第三個 `<li>` 換成「請在 Safari 開啟這一頁登入,登入後回到主畫面 App 即可」,並在按鈕上方加一行 `<p className="text-sm text-muted-foreground">主畫面 App 內登入完成後,請手動回到 App。</p>`。

- [ ] **Step 4: 隱私頁與更多頁**

`src/pages/more/PrivacyPage.tsx`:

```tsx
import { TopBar } from "@/app/TopBar";
import { MAINTAINER_NAME } from "@/app/config";

const SECTIONS: { title: string; body: string }[] = [
  { title: "這是誰做的", body: `這是 ${MAINTAINER_NAME} 維護的個人專案,給家人與朋友使用。會盡力維持,但不保證永遠可用;請定期匯出備份。` },
  { title: "資料存在哪裡", body: "紀錄先存在你的手機。登入並加入家庭後,文字資料會同步到 Cloudflare(亞太節點)的資料庫;照片目前只在手機上。" },
  { title: "誰看得到", body: "只有同一個家庭的成員。維護者本人只在除錯時可能接觸到資料,不會用於其他用途。登入用 Google 帳號,只取名稱與 Email,不存密碼。" },
  { title: "怎麼帶走或刪除", body: "「備份與還原」可以匯出全部資料。「家庭與成員」可以離開家庭;最後一名成員可以刪除家庭,伺服器上的資料會一併刪除。「帳號與同步」可以清空這台手機的資料。" },
];

export default function PrivacyPage() {
  return (
    <>
      <TopBar title="關於與隱私" back />
      <main className="space-y-4 px-4">
        {SECTIONS.map((s) => (
          <section key={s.title} className="space-y-2 rounded-card bg-card p-4 shadow-card">
            <h2 className="font-heading text-base">{s.title}</h2>
            <p className="text-sm text-muted-foreground">{s.body}</p>
          </section>
        ))}
      </main>
    </>
  );
}
```

`src/pages/MorePage.tsx`:改成在元件內組 rows:

```tsx
import { BellRing, ChevronRight, Database, Info, PawPrint, SlidersHorizontal, UserRound, Users, type LucideIcon } from "lucide-react";
import { Link } from "react-router";
import { TopBar } from "@/app/TopBar";
import { describeSync } from "@/domain/sync/statusText";
import { useAccount } from "@/hooks/useAccount";
import { useSyncStatus } from "@/hooks/useSyncStatus";

interface Row { to: string; label: string; icon: LucideIcon; hint: string }

function accountHint(status: ReturnType<typeof useAccount>["status"], sync: string): string {
  if (status === "ready") return sync;
  if (status === "noHousehold") return "尚未加入家庭";
  if (status === "signedOut") return "未登入,資料只在這台手機";
  return "…";
}

export default function MorePage() {
  const account = useAccount();
  const sync = useSyncStatus();
  const rows: Row[] = [
    { to: "/more/account", label: "帳號與同步", icon: UserRound, hint: accountHint(account.status, describeSync(sync)) },
    ...(account.status === "ready" ? [{ to: "/more/household", label: "家庭與成員", icon: Users, hint: account.household.name }] : []),
    { to: "/more/pets", label: "寵物", icon: PawPrint, hint: "新增、編輯、封存" },
    { to: "/more/schedules", label: "提醒設定", icon: BellRing, hint: "排程、待辦、行事曆訂閱" },
    { to: "/more/quick-record", label: "快速記錄設定", icon: SlidersHorizontal, hint: "快速記錄列顯示哪些型別" },
    { to: "/more/backup", label: "備份與還原", icon: Database, hint: "匯出 zip 到「檔案」,或從備份還原" },
    { to: "/more/privacy", label: "關於與隱私", icon: Info, hint: "資料存在哪、誰看得到" },
  ];
  return ( …既有 JSX,`ROWS` 改成 `rows`… );
}
```

`src/app/router.tsx`:加 `PrivacyPage`(lazy)與 `{ path: "privacy", element: <PrivacyPage /> }`。

- [ ] **Step 5: 驗證與 commit**

Run: `npm run typecheck && npm run test && npm run build` → 全綠。`npm run dev` 後在桌面瀏覽器(需 `.dev.vars`)手動走一次:登入 → 建立家庭 → 更多頁副標顯示「已同步 hh:mm」→ 登出 → 清空本機。沒有 Google 憑證時只確認 `signedOut` 畫面與清空流程。

```
git add -A
git commit -m "feat: account page with household creation, sync status, local wipe and privacy page"
```

---

### Task 15: 家庭與成員頁

**Files:**
- Create: `src/pages/more/HouseholdPage.tsx`
- Modify: `src/platform/share.ts`, `src/platform/share.test.ts`, `src/app/router.tsx`

**Interfaces:**
- Produces: `shareText(text: string): Promise<"shared" | "copied" | "cancelled" | "failed">`(`navigator.share({ text })`;不支援或被拒 → `navigator.clipboard.writeText` → `copied`;AbortError → `cancelled`)。
- Consumes: `api`、`InviteCreated`、`InvitePending`、`accountStore.refresh()`、`WipeLocalDialog`。

- [ ] **Step 1: `shareText` 測試與實作**

`src/platform/share.test.ts` 加:

```ts
describe("shareText", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("uses navigator.share when present", async () => {
    const share = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, share });
    expect(await shareText("hi")).toBe("shared");
    expect(share).toHaveBeenCalledWith({ text: "hi" });
  });
  it("copies when share is missing, and reports cancel", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(await shareText("hi")).toBe("copied");
    expect(writeText).toHaveBeenCalledWith("hi");
    vi.stubGlobal("navigator", { share: vi.fn(async () => { throw new DOMException("x", "AbortError"); }) });
    expect(await shareText("hi")).toBe("cancelled");
    vi.stubGlobal("navigator", {});
    expect(await shareText("hi")).toBe("failed");
  });
});
```

`src/platform/share.ts` 加:

```ts
/** Invite links: the share sheet on iOS, the clipboard elsewhere. */
export async function shareText(text: string): Promise<"shared" | "copied" | "cancelled" | "failed"> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ text });
      return "shared";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return "cancelled";
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}
```

Run: `npm run test -- --project src share` → 通過。

- [ ] **Step 2: 頁面**

`src/pages/more/HouseholdPage.tsx`:

```tsx
import { Link2, LogOut, Trash2, UserPlus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { WipeLocalDialog } from "@/components/account/WipeLocalDialog";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/data/api";
import type { InviteCreated, InviteMode, InvitePending } from "@/domain/sync/types";
import { dayKey } from "@/domain/time";
import { useAccount } from "@/hooks/useAccount";
import { shareText } from "@/platform/share";
import { accountStore } from "@/sync/account";

interface Member { id: string; displayName: string; email: string; joinedAt: string }

export default function HouseholdPage() {
  const account = useAccount();
  const navigate = useNavigate();
  const [members, setMembers] = useState<Member[]>();
  const [invites, setInvites] = useState<InvitePending[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [wipeOpen, setWipeOpen] = useState(false);
  const [wipeReason, setWipeReason] = useState<string>();

  const load = useCallback(async () => {
    try {
      const [m, i] = await Promise.all([api.get<Member[]>("/api/households/members"), api.get<InvitePending[]>("/api/households/invites")]);
      setMembers(m);
      setInvites(i);
      setLoadError(false);
    } catch (err) {
      console.error(err);
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    if (account.status === "ready") void load();
  }, [account.status, load]);

  if (account.status !== "ready") return <TopBar title="家庭與成員" back />;
  const me = account.user;
  const lastMember = members !== undefined && members.length <= 1;

  async function invite(mode: InviteMode) {
    try {
      const created = await api.post<InviteCreated>("/api/households/invites", { mode });
      const text = `${me.displayName} 邀請你${mode === "join" ? `加入「${account.household.name}」` : "建立自己的家庭"}(寵物健康記錄):${created.url}(7 天內有效)`;
      const outcome = await shareText(text);
      if (outcome === "copied") toast.success("已複製邀請連結,貼給對方即可");
      else if (outcome === "failed") toast.error("無法分享,請到「待接受的邀請」複製");
      await load();
    } catch (err) {
      console.error(err);
      toast.error("產生邀請失敗,請再試一次");
    }
  }

  async function revoke(token: string) {
    try {
      await api.delete(`/api/households/invites/${token}`);
      await load();
    } catch (err) {
      console.error(err);
      toast.error("撤銷失敗");
    }
  }

  async function afterExit(reason: string) {
    await accountStore.refresh();
    setWipeReason(reason);
    setWipeOpen(true);
  }

  async function leave() {
    try {
      await api.post("/api/households/leave");
      toast.success("已離開家庭,同步已停止");
      await afterExit("你已離開家庭,這台裝置上還留著一份資料。");
    } catch (err) {
      if (err instanceof ApiError && err.code === "last_member") {
        toast.error("你是最後一名成員,請改用「刪除家庭」");
        await load();
        return;
      }
      console.error(err);
      toast.error("離開失敗,請再試一次");
    }
  }

  async function remove() {
    try {
      await api.delete("/api/households");
      toast.success("已刪除家庭與伺服器上的資料");
      await afterExit("家庭已刪除,這台裝置上還留著一份資料。");
    } catch (err) {
      console.error(err);
      toast.error("刪除失敗,請再試一次");
    }
  }

  return (
    <>
      <TopBar title="家庭與成員" back />
      <main className="space-y-4 px-4">
        <section className="rounded-card bg-card shadow-card">
          <h2 className="px-4 pt-4 font-heading text-base">{account.household.name}</h2>
          {loadError && <p role="alert" className="px-4 pb-4 text-sm text-destructive">無法讀取成員,請檢查連線。</p>}
          <ul>
            {members?.map((m) => (
              <li key={m.id} className="flex min-h-14 items-center gap-3 border-b border-border px-4 last:border-b-0">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{m.displayName}{m.id === me.id && <span className="ml-2 text-xs font-normal text-muted-foreground">你</span>}</span>
                  <span className="block truncate text-xs text-muted-foreground">{m.email} · {dayKey(m.joinedAt)} 加入</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
          <h2 className="font-heading text-base">邀請</h2>
          <p className="text-sm text-muted-foreground">連結 7 天內有效、只能用一次。對方需要 Google 帳號。</p>
          <Button className="h-12 w-full rounded-pill text-base font-semibold" onClick={() => invite("join")}>
            <UserPlus size={18} aria-hidden="true" />
            邀請加入我的家庭
          </Button>
          <Button variant="outline" className="h-12 w-full rounded-pill text-base font-semibold" onClick={() => invite("new")}>
            <Link2 size={18} aria-hidden="true" />
            邀請對方建立新家庭
          </Button>
          {invites.length > 0 && (
            <ul className="divide-y divide-border rounded-control bg-muted/50">
              {invites.map((i) => (
                <li key={i.token} className="flex min-h-12 items-center gap-2 px-3">
                  <span className="min-w-0 flex-1 text-sm">
                    {i.mode === "join" ? "加入家庭" : "建立新家庭"} · {dayKey(i.expiresAt)} 到期
                  </span>
                  <Button variant="ghost" className="size-11 rounded-pill" aria-label="複製邀請連結" onClick={() => shareText(`${window.location.origin}/join/${i.token}`).then((o) => o === "copied" && toast.success("已複製"))}>
                    <Link2 size={18} />
                  </Button>
                  <Button variant="ghost" className="size-11 rounded-pill" aria-label="撤銷邀請" onClick={() => revoke(i.token)}>
                    <X size={18} />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
          {lastMember ? (
            <>
              <p className="text-sm text-muted-foreground">你是最後一名成員。刪除家庭會一併刪除伺服器上的所有資料;建議先匯出備份。</p>
              <Button variant="destructive" className="h-12 w-full rounded-pill text-base font-semibold" onClick={() => setDeleteOpen(true)}>
                <Trash2 size={18} aria-hidden="true" />
                刪除家庭
              </Button>
            </>
          ) : (
            <Button variant="outline" className="h-12 w-full rounded-pill text-base text-destructive" disabled={members === undefined} onClick={() => setLeaveOpen(true)}>
              <LogOut size={18} aria-hidden="true" />
              離開家庭
            </Button>
          )}
        </section>
      </main>

      <ConfirmDialog open={leaveOpen} onOpenChange={setLeaveOpen} title="離開家庭?" description="離開後看不到家庭的更新,這台裝置的資料會保留;之後可以再受邀加入。" confirmLabel="離開" destructive onConfirm={leave} />
      <ConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} title="刪除家庭?" description="伺服器上的所有寵物、紀錄與提醒會被刪除,家人的行事曆訂閱也會失效,無法復原。" confirmLabel="確定刪除" destructive onConfirm={remove} />
      <WipeLocalDialog open={wipeOpen} onOpenChange={(o) => { setWipeOpen(o); if (!o) navigate("/more/account"); }} reason={wipeReason} />
    </>
  );
}
```

`src/app/router.tsx`:加 `HouseholdPage`(lazy)與 `{ path: "household", element: <HouseholdPage /> }`。

- [ ] **Step 3: 驗證與 commit**

Run: `npm run typecheck && npm run test && npm run build` → 全綠。375px 寬檢查:成員列 email 過長會 truncate,邀請列兩顆 44px 按鈕相鄰有 8px 間距(`gap-2`)。

```
git add -A
git commit -m "feat: household page with members, invite links, leave and delete"
```

---

### Task 16: 加入頁 `/join/:token`

**Files:**
- Create: `src/pages/JoinPage.tsx`
- Modify: `src/app/router.tsx`

**Interfaces:**
- Consumes: `InviteInfo`、`api`、`accountStore`、`syncRepo.markAllDirty()`/`wipeLocal()`、`petRepo.listAll()`、`HouseholdNameForm`。

- [ ] **Step 1: 頁面**

`src/pages/JoinPage.tsx`:

```tsx
import { useLiveQuery } from "dexie-react-hooks";
import { LogIn } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { HouseholdNameForm } from "@/components/account/HouseholdNameForm";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/data/api";
import { petRepo } from "@/data/repos/petRepo";
import { syncRepo } from "@/data/repos/syncRepo";
import type { AccountHousehold, InviteInfo } from "@/domain/sync/types";
import { useAccount } from "@/hooks/useAccount";
import { accountStore } from "@/sync/account";

type Load = { kind: "loading" } | { kind: "unavailable" } | { kind: "info"; info: InviteInfo };
type Merge = "merge" | "wipe";

const STATUS_TEXT: Record<Exclude<InviteInfo["status"], "valid">, string> = {
  expired: "這個邀請已經過期,請對方重新產生。",
  used: "這個邀請已經用過了。",
  revoked: "這個邀請已被撤銷。",
  not_found: "找不到這個邀請,請確認連結是否完整。",
};

export default function JoinPage() {
  const { token = "" } = useParams();
  const navigate = useNavigate();
  const account = useAccount();
  const petCount = useLiveQuery(() => petRepo.listAll().then((p) => p.length), []);
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [merge, setMerge] = useState<Merge>("merge");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    api
      .get<InviteInfo>(`/api/invites/${token}`)
      .then((info) => setLoad({ kind: "info", info }))
      .catch((err: unknown) => {
        console.error(err);
        setLoad({ kind: "unavailable" });
      });
  }, [token]);

  async function accept(name?: string) {
    setBusy(true);
    setError(undefined);
    try {
      await api.post<{ household: AccountHousehold }>(`/api/invites/${token}/accept`, name ? { name } : {});
      if (merge === "wipe") await syncRepo.wipeLocal();
      else await syncRepo.markAllDirty();
      await accountStore.refresh();
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) setError("這個邀請已經不能用了。");
      else if (err instanceof ApiError && err.code === "already_in_household") setError("你已經在一個家庭裡。");
      else {
        console.error(err);
        setError("加入失敗,請檢查連線後再試。");
      }
    } finally {
      setBusy(false);
    }
  }

  const title = load.kind === "info" && load.info.status === "valid"
    ? load.info.mode === "join" ? `${load.info.inviterName} 邀請你加入「${load.info.householdName}」` : `${load.info.inviterName} 邀請你建立自己的家庭`
    : "寵物健康記錄";

  return (
    <div className="min-h-dvh px-4 pt-[calc(env(safe-area-inset-top)+24px)] pb-[calc(env(safe-area-inset-bottom)+24px)]">
      <main className="mx-auto max-w-md space-y-4">
        <h1 className="font-heading text-xl">{title}</h1>
        <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
          {load.kind === "loading" && <p className="text-sm text-muted-foreground">讀取邀請中…</p>}
          {load.kind === "unavailable" && <p role="alert" className="text-sm text-destructive">目前無法連線,請稍後再開這個連結。</p>}
          {load.kind === "info" && load.info.status !== "valid" && <p role="alert" className="text-sm text-destructive">{STATUS_TEXT[load.info.status]}</p>}

          {load.kind === "info" && load.info.status === "valid" && (
            <>
              {account.status === "unknown" && <p className="text-sm text-muted-foreground">確認登入狀態…</p>}
              {account.status === "signedOut" && (
                <>
                  <p className="text-sm text-muted-foreground">用 Google 帳號登入後就能加入;只取名稱與 Email。</p>
                  <Button className="h-12 w-full rounded-pill text-base font-semibold" onClick={() => accountStore.signIn(`/join/${token}`)}>
                    <LogIn size={18} aria-hidden="true" />
                    用 Google 登入後繼續
                  </Button>
                </>
              )}
              {account.status === "ready" && (
                <p className="text-sm text-muted-foreground">
                  你已在「{account.household.name}」,需要先在 <Link to="/more/household" className="underline">家庭與成員</Link> 離開,才能加入另一個家庭。
                </p>
              )}
              {account.status === "noHousehold" && load.info.mode === "join" && (
                <>
                  {(petCount ?? 0) > 0 && (
                    <>
                      <p className="text-sm text-muted-foreground">這台手機上已有 {petCount} 隻寵物的資料。</p>
                      <ChoiceChips
                        ariaLabel="本機資料"
                        options={[
                          { value: "merge", label: "併入這個家庭" },
                          { value: "wipe", label: "先清空本機再加入" },
                        ]}
                        value={merge}
                        onChange={(v) => v && setMerge(v as Merge)}
                      />
                    </>
                  )}
                  <Button className="h-12 w-full rounded-pill text-base font-semibold" disabled={busy || petCount === undefined} onClick={() => accept()}>
                    加入「{load.info.householdName}」
                  </Button>
                </>
              )}
              {account.status === "noHousehold" && load.info.mode === "new" && <HouseholdNameForm submitLabel="建立家庭" onSubmit={(name) => accept(name)} />}
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            </>
          )}
        </section>
        <p className="text-center text-xs text-muted-foreground">
          <Link to="/" className="underline">回首頁</Link> · <Link to="/more/privacy" className="underline">關於與隱私</Link>
        </p>
      </main>
    </div>
  );
}
```

`ChoiceChips` 的 `onChange` 型別依現有元件而定(SchedulesPage 用 `(v) => v && setScope(v)`);照它的簽名調整。

- [ ] **Step 2: 路由**

`src/app/router.tsx` 在 `SyncBoot` 的 children 加(與 `/` 同層,不在 `AppShell` 內):

```tsx
const JoinPage = lazy(() => import("@/pages/JoinPage"));
…
{ path: "/join/:token", element: (<Suspense fallback={null}><JoinPage /></Suspense>) },
```

- [ ] **Step 3: 驗證與 commit**

Run: `npm run typecheck && npm run test && npm run build` → 全綠。`npm run dev` 手動:桌面瀏覽器登入 A 帳號建家庭 → 產生「邀請加入」連結 → 無痕視窗開連結 → 顯示邀請者與家庭名、「用 Google 登入後繼續」;(有第二個 Google 帳號時)登入後回到同一頁 → 加入 → 首頁看到家庭資料。

```
git add -A
git commit -m "feat: invite landing page with sign-in, merge-or-wipe and new-household flows"
```

---
### Task 17: 提醒設定頁改用固定網址、重設訂閱、照片佔位

**Files:**
- Modify: `src/domain/ics/subscription.ts`, `src/domain/ics/subscription.test.ts`, `src/pages/more/SchedulesPage.tsx`, `src/components/PhotoThumb.tsx`

**Interfaces:**
- Produces: `fixedSubscriptionUrls(host: string, token: string, petId?: string): SubscriptionUrls`(`webcal://<host>/ics/<token>[?pet=<id>]`、https 版本、`tooLong: false`)。

- [ ] **Step 1: 純函式與測試**

`src/domain/ics/subscription.test.ts` 加:

```ts
describe("fixedSubscriptionUrls", () => {
  it("builds the per-household feed URL, optionally for one pet", () => {
    const all = fixedSubscriptionUrls("pet-health.example", "tok_123");
    expect(all).toEqual({ webcal: "webcal://pet-health.example/ics/tok_123", https: "https://pet-health.example/ics/tok_123", tooLong: false });
    expect(fixedSubscriptionUrls("h", "t", "p1").https).toBe("https://h/ics/t?pet=p1");
  });
});
```

`src/domain/ics/subscription.ts` 加:

```ts
/** M3: the Worker builds the calendar from the household's synced schedules on every fetch. */
export function fixedSubscriptionUrls(host: string, token: string, petId?: string): SubscriptionUrls {
  const path = `${ICS_ROUTE}/${token}${petId ? `?pet=${encodeURIComponent(petId)}` : ""}`;
  return { webcal: `webcal://${host}${path}`, https: `https://${host}${path}`, tooLong: false };
}
```

Run: `npm run test -- --project src subscription` → 通過。

- [ ] **Step 2: SchedulesPage**

在 `SchedulesPage` 內:

```tsx
import { useAccount } from "@/hooks/useAccount";
import { accountStore } from "@/sync/account";
import { api } from "@/data/api";
import { fixedSubscriptionUrls, subscriptionUrls } from "@/domain/ics/subscription";
import { ConfirmDialog } from "@/components/ConfirmDialog";
…
  const account = useAccount();
  const [resetOpen, setResetOpen] = useState(false);
  const fixed = account.status === "ready";
  const urls = fixed
    ? fixedSubscriptionUrls(window.location.host, account.household.icsToken, effectiveScope === "all" || !pet ? undefined : pet.id)
    : exportable.length > 0
      ? subscriptionUrls(buildIcs({ schedules: exportable, pets: scopePets, now: new Date(), calendarName }), window.location.host)
      : null;
  const canSubscribe = urls !== null && !urls.tooLong && (fixed || exportable.length > 0);

  async function resetToken() {
    try {
      await api.post("/api/households/ics-token/reset");
      await accountStore.refresh();
      toast.success("已換新的訂閱網址,請重新加入行事曆");
    } catch (err) {
      console.error(err);
      toast.error("重設失敗,請再試一次");
    }
  }
```

教學 `<ol>` 的第 3 點依 `fixed` 切換:

```tsx
<li>{fixed ? "之後新增或修改排程,行事曆會自己更新,不用重新加入。" : "修改排程後要重新加入:先在行事曆 App 取消訂閱舊的,再從第 1 步做一次。"}</li>
```

`fixed` 時在 `<details>` 之後加:

```tsx
<Button type="button" variant="ghost" className="h-11 w-full rounded-pill text-destructive" onClick={() => setResetOpen(true)}>重設訂閱網址</Button>
<ConfirmDialog
  open={resetOpen}
  onOpenChange={setResetOpen}
  title="重設訂閱網址?"
  description="舊網址會立刻失效,你和家人都要重新加入行事曆。只有在連結外流時才需要這麼做。"
  confirmLabel="重設"
  destructive
  onConfirm={resetToken}
/>
```

`fixed` 時 `urls?.tooLong` 的警示不會出現(永遠 `false`),不用另外處理。

- [ ] **Step 3: 照片佔位**

`src/components/PhotoThumb.tsx`:找不到照片時的 `<Image …/>` 外層 `div`/`button` 加 `title="照片在另一台裝置"`,圖示的 `aria-hidden` 不變;`alt` 文案不動。

- [ ] **Step 4: 驗證與 commit**

Run: `npm run typecheck && npm run test && npm run build` → 全綠。`npm run test:e2e` → `schedule.spec.ts` 的訂閱測試仍走 `/ics?d=`(未登入)→ 通過。

```
git add -A
git commit -m "feat: fixed calendar subscription URL with reset when signed in"
```

---

### Task 18: e2e 與文件

**Files:**
- Create: `tests/e2e/account.spec.ts`
- Modify: `docs/specs/狗狗健康記錄App-規劃文件-v3.md`(§7.2、§9 M3、§16), `CLAUDE.md`, `README.md`(若存在:dev 指令段)

- [ ] **Step 1: e2e**

`tests/e2e/account.spec.ts`(preview 沒有 Worker,所有 `/api/*` 回 SPA 的 HTML):

```ts
import { expect, test } from "@playwright/test";

test("signed-out account page and the more rows", async ({ page }) => {
  await page.goto("/more");
  await expect(page.getByRole("link", { name: /帳號與同步/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /關於與隱私/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /家庭與成員/ })).toHaveCount(0);
  await page.getByRole("link", { name: /帳號與同步/ }).click();
  await expect(page.getByRole("button", { name: "用 Google 登入" })).toBeVisible();
  await expect(page.getByRole("button", { name: "清空本機資料" })).toBeVisible();
});

test("local wipe needs the checkbox and empties the app", async ({ page }) => {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill("小黑");
  await page.getByRole("button", { name: "儲存" }).click();
  await page.goto("/more/account");
  await page.getByRole("button", { name: "清空本機資料" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "清空" })).toBeDisabled();
  await dialog.getByText("我知道這無法復原").click();
  await dialog.getByRole("button", { name: "清空" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("小黑")).toHaveCount(0);
});

test("a join link without the API shows an error, not a blank page", async ({ page }) => {
  await page.goto("/join/abc");
  await expect(page.getByRole("alert")).toContainText("目前無法連線");
  await expect(page.getByRole("link", { name: "回首頁" })).toBeVisible();
});

test("privacy page renders", async ({ page }) => {
  await page.goto("/more/privacy");
  await expect(page.getByRole("heading", { name: "關於與隱私" })).toBeVisible();
  await expect(page.getByText("怎麼帶走或刪除")).toBeVisible();
});
```

Run: `npm run test:e2e` → 既有 25 + 新 4 全綠。

- [ ] **Step 2: 文件**

- 規劃文件 §7.2 最後一點「M3 必做:固定訂閱網址」改成已實作的描述(`/ics/<家庭代碼>`、`?pet=`、重設按鈕、家庭層級);§9 M3 拆成 M3-A(已列項目)與 M3-B(第 14 章清單);§16.3 註明 `members` 表以 `users.household_id` 取代、加 `households.ics_token`、`invites.revoked_at`;§16.4 註明 ID token 不驗簽的前提;§16.6 加「`updatedAt` 相同視為已同步」與 push 迴圈終止條件。
- `CLAUDE.md` 技術棧加 Hono、Miniflare 測試;規則加:
  - 「Worker 在 `worker/`,Hono 路由;`/api/*` 一律先過 `requireSession`,每句 SQL 帶 `household_id`;D1 `IN` 查詢用 `chunkIn`;測試用 `worker/test/harness.ts` 的 Miniflare D1。」
  - 「同步:`pets`/`records`/`schedules` 每列有 `dirty`/`rev`,repo 每次寫入設 `dirty: 1`;判定規則在 `src/domain/sync/merge.ts` 與 `worker/sync/merge.ts`;引擎在 `src/sync/engine.ts`,UI 只經 `useAccount`/`useSyncStatus`;所有 API 呼叫走 `src/data/api.ts`。」
  - 「登入選配:未登入時所有功能照常;`settings` 與 `photos` 不同步。」
  - 指令段:`npm run dev` 同時起 Vite 與 `wrangler dev`(需 `.dev.vars`);`npm run deploy` 會先套 remote migration。

Run: `npm run typecheck && npm run test && npm run build`。

```
git add -A
git commit -m "docs: M3-A rules, planning doc alignment and account e2e"
```

---

### Task 19: 交接:部署、驗收、M3-B 前置

**Files:** 無程式變動;本 task 的輸出是給使用者的清單與計畫檔末尾的執行紀錄。

- [ ] **Step 1: 最終驗證**

Run: `npm run typecheck && npm run test && npm run build && npm run test:e2e` → 貼上輸出摘要(測試數、build 大小)。

- [ ] **Step 2: 使用者步驟(原文回報)**

1. 若 Task 4 的清單還沒做完(OAuth Client、`database_id`、secret),先完成。
2. `npm run deploy`。
3. **驗收(spec 1.3)**,iPhone + 桌面瀏覽器:
   1. iPhone 主畫面 App:更多 → 帳號與同步 → 用 Google 登入 → 建立家庭「測試」→ 同步狀態顯示「已同步 hh:mm」;桌面瀏覽器同一 Google 帳號登入後,首頁看到 iPhone 的寵物與紀錄(既有測試資料整批上傳)。
   2. 桌面加一筆紀錄 → iPhone 30 秒內(或回到前景時)出現;iPhone 打勾一個待辦 → 桌面看到打勾。
   3. iPhone 開飛航模式記 5 筆 → 更多頁副標「待上傳 5 筆」→ 關飛航 → 30 秒內桌面看到 5 筆。
   4. 家庭與成員 → 邀請對方建立新家庭 → 用第二個 Google 帳號(無痕視窗)開連結 → 建立「B 家」→ 兩邊互看不到對方資料。
   5. 提醒設定 → 加入行事曆(訂閱)→ 完成 iOS 訂閱(關掉「移除提示」)→ 改一個排程時間 → 行事曆 App 下拉重新整理後事件時間更新,不必重訂。
   6. 家庭與成員 → 刪除家庭(先匯出備份)→ 清空本機 → 首頁空;桌面端下次開啟顯示「登入已過期」或「尚未加入家庭」皆可接受。
4. 首次整批上傳若失敗且 `npx wrangler tail` 顯示 CPU 超限,回報;修法是把 `PUSH_LIMIT` 改 100。

- [ ] **Step 3: 執行紀錄**

在本計畫檔末尾加「執行紀錄」段:每個 task 的 commit、審查後修正、接受的限制(照片不同步、時鐘偏差、`accepted` 相同時間戳不重寫),與 M3-B 的起點(spec 第 14 章)。

```
git add docs/superpowers/plans/2026-09-24-m3a-accounts-households-sync.md
git commit -m "docs: M3-A execution log"
```

## 執行紀錄(2026-09-24 → 2026-09-29)

依 `.superpowers/sdd/2026-09-24-m3a-accounts-households-sync/progress.md`(SDD ledger)整理。分支:`main`,起始 commit `2dd2b93`,Task 18 完成於 `e3fbfe3`。

### 各 Task 摘要

| Task | commit 範圍 | 修正輪數 | 審查驅動的修正(一句話) |
|---|---|---|---|
| 1 Worker 骨架、D1 migration、測試環境 | `2dd2b93..5c9c62a` | 0 | 無(review clean) |
| 2 Session 層與 `/api/me`、登出 | `5c9c62a..3b6de89` | 0 | 無(review clean) |
| 3 Google 登入(授權碼流程) | `3b6de89..d745575` | 1 | UTF-8 id_token 解碼 + 失敗一律導回 `login=error` |
| 4 `api.ts`、最小帳號頁,部署與實測 1 | `d745575..a492da8` | 2 | workbox `navigateFallbackDenylist`(含 `/ics?d=` 的 regex 修正) |
| 5 家庭 API | `a492da8..10bf675` | 1 | `invites` 刪除改用 `household_id` 範圍限定 |
| 6 邀請 API | `10bf675..bc7f16e` | 1 | 邀請 list/revoke 改依 household 範圍限定 |
| 7 同步型別、`decidePush` 與 push 路由 | `bc7f16e..d586769` | 1 | `updatedAt`/`deletedAt` 加 zod ISO 格式驗證 |
| 8 pull 路由與跨家庭隔離 | `d586769..0453e29` | 0 | 無(review clean) |
| 9 固定訂閱網址 `GET /ics/:token` | `0453e29..e22474e` | 0 | 無(review clean) |
| 10 客戶端資料模型 v5、repo 寫入規則、備份格式 | `e22474e..09c962e` | 0 | 無(review clean) |
| 11 `decideApply` 與 `syncRepo` | `09c962e..f64229a` | 0 | 無(review clean) |
| 12 `accountStore` 與 `useAccount` | `f64229a..46ef641` | 1 | `signingOut` 旗標抑制登出時誤導性的「登入已過期」toast |
| 13 同步引擎、`useSyncStatus`、啟動接線 | `46ef641..7fd5eff` | 0 | 無(review clean) |
| 14 帳號與同步頁、清空本機、隱私頁、更多頁三列 | `7fd5eff..35b79c9` | 1 | 清空本機勾選框在每個離開路徑重置 + 清空後立即重新同步 |
| 15 家庭與成員頁 | `35b79c9..c551c7d` | 0 | 無(review clean) |
| 16 加入頁 `/join/:token` | `c551c7d..a68846a` | 0 | 無(review clean) |
| 17 提醒設定頁改用固定網址、重設訂閱、照片佔位 | `a68846a..4dc9b48` | 0 | 無正式修正輪(review clean);審查前已自行修正,讓 LWW 測試脫離時鐘依賴(follow-up commit `4dc9b48`) |
| 18 e2e 與文件 | `4dc9b48..e3fbfe3` | 1 | `CLAUDE.md` 規則用詞更精確(去除誇大)+ spec §11.1 的 Miniflare 註記修正 |

### 審查後修正

以下缺陷是計畫文字本身的問題,由審查發現、經 ruling 確認後修正(而非單純照抄計畫):

- **Task 3**:`atob` 解碼 id_token 會弄壞非 ASCII 顯示名稱 → 改為 UTF-8 安全解碼;OAuth callback 任何失敗都要導回 `/more/account?login=error`,原計畫程式碼在 token endpoint 網路錯誤時回傳 JSON 500,已改為導頁。
- **Task 4**:計畫沒有替 `vite-plugin-pwa` 的 workbox 設定 `navigateFallbackDenylist`,導致 Service Worker 會把 `/api/auth/*` 與 `/ics` 的導覽請求擋下改回 `index.html`;第一輪修正加了 denylist,第二輪把 `/ics` 的 regex 從 `/^\/ics(\/|$)/` 修正為 `/^\/ics(?:\/|\?|$)/`,因為實際訂閱網址帶 query(`/ics?d=...`)。
- **Task 5、6**:邀請刪除/查詢/撤銷的 SQL 未依 `household_id` 範圍限定,會跨家庭刪到或漏掉別的家庭的邀請列;兩處都改成 `household_id = ? OR (household_id IS NULL AND created_by = ?)` 的範圍限定寫法。
- **Task 7**:push 時 `updatedAt`/`deletedAt` 只檢查非空字串,非 ISO 格式的值會被存入且往後每次 push 都判定為 `replaced`;改為 zod `z.iso.datetime()` 驗證,不合格回 400。
- **Task 12**:`signOut()` 在 session 已過期時會經全域 401 handler 觸發 `expire()`,連帶跳出誤導性的「登入已過期」toast;加 `signingOut` 旗標抑制該 toast(狀態仍會正確結束在 signedOut)。
- **Task 14**:`WipeLocalDialog` 的確認勾選框在「取消」「先匯出備份」「清空成功」等路徑都沒有重置,下次開啟會跳過確認閘;改為統一經由 `close()` 重置 `agreed`。同一輪也追加清空成功後呼叫 `syncEngine.syncNow()`,因為對話框文案承諾「立即重新下載」。
- **Task 17(follow-up)**:Task 13/11 遺留的與實際時鐘掛鉤的測試(`engine.test.ts`、`syncRepo` 的 keepLocal 測試)在日期跨過 2026-09-24 後開始失敗;commit `4dc9b48` 把這些 LWW 測試改為與掛鐘時間無關。
- **Task 18**:`CLAUDE.md` 的三條規則描述誇大於實際程式碼——「`/api/*` 一律先過 `requireSession`」漏了 health、`auth/google/*`、`GET invites/:token` 是公開路由;「每句 SQL 帶 `household_id`」漏了 session/user/token 查詢與 NULL-household 的 OR 分支;「UI 只經 `useAccount`/`useSyncStatus`」漏了頁面直接呼叫 `accountStore`/`syncEngine` 觸發動作的情況——三條都改寫為審查者提出的精確用詞;同輪也修正 spec §11.1(測試環境是 Miniflare-as-library,不是 vitest-pool-workers)。

### 接受的限制

- 照片不同步(`photoIds` 指向另一台裝置沒有的照片時,UI 顯示「照片在另一台裝置」佔位,不下載;M3-B 才做)。
- 裝置間時鐘偏差:LWW(last-writer-wins)判定完全依賴各裝置回報的 `updatedAt`,系統不做時鐘校正。
- `accepted`(已同步)且 `updatedAt` 完全相同時不重寫,節省頻寬,但代表极端情境下的「同一毫秒兩筆不同內容」不會被偵測為衝突。
- Task 7 ruling 擱置的併發 push race:兩個裝置幾乎同時 push 同一 `occurrenceKey` 時,read-then-batch 模式可能讓兩筆都寫入,或較舊的 `updatedAt` 覆蓋較新的;已知代價是同一家庭內偶發的重複打勾/取消記錄,會被下一次 tick/untick 清掉;修法(server 端條件式 upsert 或 per-household 序列化)留到最終整體審查或 M3-B。
- commit trailer 掛名:Task 1(`5c9c62a`)、11(`f64229a`)、14(`eb20e7c`)、18(`da9ef4b`、`e3fbfe3`)的 Co-Authored-By 掛名 Claude Opus 5.5;經 ruling 保留原樣,不因掛名改動而重寫歷史(cost if wrong 僅一行 trailer 的美觀問題)。Task 17 的兩個 commit(`9a99d5e`、`4dc9b48`)實際掛名 Claude Fable 5.1。

### 待最終審查分級的 minor(已知,尚未分級)

- **Task 1**:缺 `worker/tsconfig.json`(編輯器對 `worker/**` 誤報 D1Database 型別錯誤);`/ics` 的 400 分支(缺 `d`、`d` 格式錯)未測;非 GET `/ics` 落到 ASSETS 而非計畫要求的回聲;500 handler 把 `err.message` 回給前端(計畫本身如此規定);測試 harness 寫死 `0001_init.sql` 並以 `;` 切分 SQL。
- **Task 2**:session 測試只驗 `last_seen_at` 未驗 `expires_at`;有 cookie 時永遠不考慮 Bearer(僅原生殼層情境有影響);session 有效但使用者列遺失時回 401 卻沒清孤兒 session 列;登出擋在 `requireSession` 後,過期 cookie 不會被清除(計畫本身如此規定);缺 Secure flag 與 `requireHousehold` 403 測試。
- **Task 3**:「同一 google sub」測試依賴前一測試留下的列;`safeReturnPath` 缺 `javascript:`/空字串測試;缺遺失或格式錯的 state cookie 測試;測試標題漏了 issuer 案例;多餘的 `payload.email!` non-null assertion。
- **Task 4**:`api.ts` 對 2xx 空 body 會丟原始 `SyntaxError`(未把 205 當 204 處理);缺 `api.delete`/`isOffline` 測試;全域 401 handler 也會在 AccountPage 預期中的登出 401 上觸發,留給 Task 14/15 處理;缺暫時版 AccountPage 錯誤狀態的測試。
- **Task 5**:leave/delete/create 的「先讀後寫」可能 race 出孤兒 household(建議改條件式 UPDATE + 檢查 `meta.changes`);JSON body 為 `null` 回 500 而非 400;delete 測試只算全表筆數,未斷言跨家庭隔離;測試彼此順序相依;401 先於 404(屬計畫預期行為)。
- **Task 6**:輸家 accept 永遠回報 `status: "used"`(實際可能是 revoked/expired/409);household 的 INSERT SQL 在 `invites.ts` 與 `model.ts` 重複;缺併發 `Promise.all` accept 的測試;缺 new-mode 邀請的 `InviteInfo` 省略 `householdName`、或輸家不建立 household 列的測試。
- **Task 7**:同一批次內相同 `(table, id)` 重複時兩筆都被接受、第一筆的 rev 對應消失(client 不會送重複);同批次的 key 釋放/宣告用 push 前的 owners 快照;較舊的刪除會被判定為 `replaced`(依賴 client 在刪除時把 `updatedAt` 蓋成 now,Task 10/11 的約定);500 列測試約 12.5 秒接近逾時,已給獨立 timeout 但仍值得關注;測試中有多餘 `console.info` 雜訊;`data.id`/`data.updatedAt` 未與欄位互相核對;`toServerRow` 的 `JSON.parse` 沒有防護。
- **Task 8**:`intParam` 對超過 `MAX_SAFE_INTEGER` 位數字串有精度損失(不可觸及情境);缺 `since=1.5` 與 `limit` 剛好等於列數時多一頁空頁的測試。
- **Task 9**:`?pet=` 指到不存在或已封存的寵物時,回傳只有家庭名稱的空行事曆(brief 允許此行為);`ics.test` 未檢查 push 狀態碼;缺空家庭測試;測試中更新 `households.ics_token` 的 SQL 沒有 `WHERE`。
- **Task 10**:`softDelete` 測試沒有斷言 `updatedAt` 有被更新;`SYNC_SETTING_KEYS` 型別是可變 `string[]`;`backupRepo` 遺失一則「Dexie 交易會自動回滾」的註解;`upgrade-*` 測試建立的資料庫沒有刪除。
- **Task 11**:`applyPulled` 只從 `data` 欄位存 `updatedAt`/`deletedAt`,不看頂層欄位(計畫本身如此規定);拉到的頁面若含未知資料表,會在交易內丟例外導致同步卡住(worker 端已驗證不會發生);`keepLocal` 測試依賴晚於 `2026-09-24T09:00Z` 的實際時鐘(建議改用固定過去時間戳);毫秒級的 in-flight guard 值得補註解;`markAllDirty`(records/schedules)、`wipeLocal`(photos/schedules)、rev 剝離、資料中殘留 dirty/rev 等情境測試覆蓋率有缺口。
- **Task 12**:進行中的 `refresh()` 可能在 `signOut()`/`expire()` 之後覆寫 `signedOut`(建議加世代計數器);並發 refresh 的順序未定義;每次 refresh 即使結果未變也會通知訂閱者;`signOut()` 在 `NetworkError` 時會往外丟(UI 需自行 toast);idempotency 測試沒有等待可見度 refresh 完成;cleanup 後重新初始化未測;`useCache` 命名容易被誤認成 React hook。
- **Task 13**:`liveQuery` 的基準比對用 `status.pendingCount`,可能讓恰好落在 `run()` 最後一次 `countDirty` 之前的寫入等到下一次觸發才同步(建議改用獨立的 `lastSeenCount`);`start()` 遇到既有 dirty 列時會多跑一次多餘的 debounced sync;最後一個 engine 測試可能讓 IndexedDB 工作洩漏到測試結束之後;500 情境測試會印出預期中的 `console.error` 堆疊;e2e preview 模式下 `/api/me` 的 `ECONNREFUSED` 是已知雜訊(可選用 `page.route` 消音)。
- **Task 14**:`createHousehold` 成功後若後續步驟失敗,仍會誤顯示「建立失敗」;`noHousehold` 狀態缺「清空本機資料」入口(brief 有提到);`SyncStatusCard`/`PrivacyPage` 重複了同一段 Card 外殼 class;`/more/household` 連結先於 Task 15 才建立的路由(不影響最終結果);清空對話框勾選重置目前只有暫時性 Playwright 規格驗證,缺永久單元測試。
- **Task 15**:`shareText` 在 `await` 完 POST 之後呼叫,可能錯過 iOS 的使用者互動時間窗(`NotAllowedError` → 顯示失敗 toast,複製按鈕可回復;需 iPhone 實機驗證);待處理邀請的複製按鈕用 `window.location.origin` 重建網址(`InvitePending` 本身沒有 url);撤銷按鈕缺進行中防護;離開/刪除後 `refresh()` 失敗會誤顯示「離開/刪除失敗」;家庭名稱 `h2` 缺 `break-words`;頁面缺元件測試。
- **Task 16**:加入成功後若本機操作(`wipeLocal`/`markAllDirty`)失敗,會誤顯示「加入失敗」;加入成功後 `refresh()` 遇 `NetworkError` 會停留在 `noHousehold` 直到下次可見度 refresh(可考慮直接用 accept 回應建構狀態);行內的「家庭與成員」連結小於 44px 觸控目標。
- **Task 17**:重設訂閱代碼成功的 toast,可能在 `refresh()` 因網路問題退回快取的舊 `icsToken` 時仍照樣顯示成功。
- **Task 18**:dev script 用詞不夠精確(Vite 是立即啟動、migration 只先於 wrangler 執行,而非全域皆然);兩條 Worker 規則描述有重疊;e2e 清空測試沒有驗證清空前「小黑」這筆測試資料確實存在過。

### M3-B 起點

依 spec `docs/superpowers/specs/2026-09-24-m3a-accounts-households-sync-design.md` 第 14 章,M3-B(下一份 spec)的範圍:

- 照片 blob 上傳/下載佇列與 R2
- 照片配額與用量顯示
- Passkey / Face ID(含 WebAuthn 套件在 Workers 上的實測)
- 登出所有裝置
- 刪除帳號 `DELETE /api/me`(Apple 5.1.1(v))
- 登入路由速率限制
- R2 延遲實測

### 最終審查後修正(2026-09-29)

依 `.superpowers/sdd/2026-09-24-m3a-accounts-households-sync/final-fix-brief.md`:

- **A(客戶端)**:新增 `settings.syncHouseholdId`(不進備份,`wipeLocal()` 會清掉)記錄這台裝置同步過的家庭;`syncEngine.start(householdId)` 先比對,不同時停在 `householdChanged`,由帳號頁「併入並上傳/清空並重新下載」經 `resolveHouseholdChange()` 解除;建立家庭與接受邀請在 `refresh()` 前寫入 id;`SyncBoot` 在家庭 id 改變時 stop/start;加入頁在裝置來自別的家庭時預設「清空」;清空對話框先停引擎再清、清完以 `start()` 重啟,並說明照片不會回來;push/pull 收到 403 `no_household` 時改為 refresh 帳號,錯誤碼對應中文訊息。
- **B(伺服器)**:push 在判定前先載入本批 record 目前持有的 `sync_unique` key,本批中被刪除或改 key 且會寫入的列先釋放,讓同批另一列能宣告同一 key(`sync_unique` 的 DELETE 全部排在 INSERT 之前);500 只回 `{ error: "internal" }`;`updatedAt`/`deletedAt` 接受時區位移;邀請網址加 `?openExternalBrowser=1`,加入頁在 LINE 內建瀏覽器顯示改用 Safari 的提示。
- **C(api.ts)**:非 JSON 的 200 才算 `NetworkError`(SPA fallback);非 JSON 的錯誤頁改丟 `ApiError(status, "http_<status>")`,`accountStore.refresh()` 照樣退回快取。
- **`PERIOD_MS` 改為 30 秒**:spec 1.3 的驗收(變更 30 秒內出現在另一台)優先於 §7 寫的 5 分鐘。
- **併發 push race 的更正說明**(M3-B 前置):遠端刪除的列在 `applyPulled` 會跳過 twin 檢查,因此新裝置上可能留下一筆孤兒打勾;在毫秒級視窗內,較舊的 `updatedAt` 仍可能覆蓋較新的。修法與 server 端條件式 upsert / per-household 序列化一起列為 M3-B 的前置工作。
- **使用者步驟 I7**:iPhone 驗收前先做一次合成的 500 列 push 並開 `wrangler tail` 觀察;若出現 CPU 超限,把 `PUSH_LIMIT` 改成 100。
- **spec 用詞落差**:§8.1 的 init 實際在 `SyncBoot`(`src/app/SyncBoot.tsx`);§3.1 的 app 實際在 `worker/app.ts`。
