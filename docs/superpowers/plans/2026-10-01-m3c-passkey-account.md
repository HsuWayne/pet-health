# M3-C Passkey 與帳號管理 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 補齊帳號功能:用 Face ID / Passkey 登入、登出所有裝置、刪除帳號、登入路由速率限制,以及「沒有邀請不能自己建家庭」的政策。

**Architecture:** Worker 端新增 `worker/auth/passkey.ts`(WebAuthn 註冊、管理、登入,challenge 存 D1 且單次使用)、`worker/auth/rateLimit.ts`(Workers `ratelimits` 綁定的 Hono middleware)、`worker/auth/account.ts`(登出所有裝置、刪除帳號)。刪家庭的語句抽成 `householdTeardown`,刪除帳號與既有的刪除家庭共用。前端的 WebAuthn 呼叫只經 `src/platform/passkey.ts`,帳號狀態動作只經 `accountStore`。伺服器 Passkey 與速率限制先完成並部署成實測關卡(Task 6),通過後才做其餘功能與完整 UI。

**Tech Stack:** Hono 4 + Cloudflare D1 + Workers Rate Limiting binding、`@simplewebauthn/server` 與 `@simplewebauthn/browser` 14.x、React 19、Vitest 5(Worker 測試在 Node 執行,Miniflare 當函式庫提供 D1 / KV / 速率限制綁定)、Playwright。

**Spec:** `docs/superpowers/specs/2026-10-01-m3c-passkey-account-design.md`(執行者每個 task 都要讀 spec 對應章節)。

## Global Constraints

- 介面文字繁體中文;程式碼、註解、commit 英文。commit 訊息單行,結尾不加 trailer(controller 統一處理)。
- UI 不直接 import `@/data/db`;所有 API 呼叫走 `src/data/api.ts`;UI 讀帳號狀態只經 `useAccount`,動作只經 `accountStore`。
- WebAuthn 瀏覽器 API 只在 `src/platform/passkey.ts` 出現;`@simplewebauthn/browser` 只用動態 import。
- 圖示只用 lucide-react;顏色只用 token,不寫裸 hex;觸控目標 ≥ 44px(`h-11` 以上);375px 寬不可水平捲動。
- Worker 只能以相對路徑引用 `src/domain/` 的純函式(`../../src/domain/...`)。
- 讀寫家庭資料的 SQL 一律以 session 的 `household_id` 限定範圍;Passkey 的 SQL 一律以 session 的 `user_id` 限定範圍。
- 常數(spec §3、§4):`PASSKEY_MAX = 10`;`CHALLENGE_TTL_MS = 5 * 60 * 1000`;challenge cookie `wa_challenge`(`path=/api`);速率限制 20 次 / 60 秒,綁定名稱 `AUTH_LIMITER`,`namespace_id` `"1001"`;RP ID = `new URL(APP_ORIGIN).hostname`;`rpName` = `寵物健康記錄`。
- 錯誤碼(spec §4.8):400 `passkey_failed`(不區分原因)、403 `invite_required`、409 `passkey_limit`、429 `rate_limited`。
- 不加 `nodejs_compat`;不新增 spec 以外的相依。
- 每個 task commit 前:`npm run typecheck`、`npm run test`、`npm run build` 全過;動到 UI 的 task(5、9)再加 `npm run test:e2e`。
- TypeScript 型別細節(例如 `Uint8Array` 與 `BufferSource` 的相容、Miniflare 選項型別)若與本計畫的程式碼片段有出入,以最小的型別標註或轉型修正,不改行為;修正寫進該 task 的回報。
- 同一修法失敗兩次就停下來回報,不試第三種變體。

## Review Focus

1. `POST /api/passkeys/register/verify` 與 `POST /api/auth/passkey/verify` 收到不是 JSON、或 `{}` 的 body 時回 400 `passkey_failed`,不能 500。→ Task 3、Task 4 測試。
2. 同一把 credential 被註冊第二次(iOS 的 `excludeCredentials` 已知會漏擋)回 400 `passkey_failed`,不能因主鍵衝突變成 500。→ Task 3 測試。
3. verify 請求沒帶 `wa_challenge` cookie(瀏覽器擋 cookie、或在另一個分頁完成)回 400 `passkey_failed`。→ Task 3、Task 4 測試。
4. `ADMIN_EMAILS` 未設定、是空字串、或有多餘逗號與空白(`" a@x.com, ,B@X.com,"`)時不能丟例外;未設定時一律 403 `invite_required`。→ Task 8 測試。
5. M3-C 之前寫入的帳號快取沒有 `canCreateHousehold`:帳號頁要照舊顯示「建立我的家庭」表單,不能把管理者鎖在外面。→ Task 9 e2e。

## File Structure

**共用**
- `src/domain/sync/types.ts`(修改):`PASSKEY_MAX`、`PasskeyInfo`、`AccountUser.canCreateHousehold?`。
- `src/domain/sync/deviceLabel.ts`(新增):`deviceLabel(userAgent)`,Worker 與測試共用。
- `src/domain/sync/passkeyText.ts`(新增):`passkeyMeta(info)`,清單第二行文字。

**Worker**
- `worker/migrations/0004_passkeys.sql`(新增):`passkeys`、`webauthn_challenges`。
- `worker/env.ts`(修改):`AUTH_LIMITER: RateLimit`、`ADMIN_EMAILS?: string`。
- `worker/auth/rateLimit.ts`(新增):`authRateLimit` middleware。
- `worker/auth/passkey.ts`(新增):challenge 存取、`passkeyRoutes`(需 session)、`passkeyAuthRoutes`(公開)、`sweepChallenges`。
- `worker/auth/account.ts`(新增):`logoutAll`、`deleteAccount` handler。
- `worker/auth/session.ts`(修改):`canCreateHousehold`;`loadAccount` 改收 `env`。
- `worker/households/model.ts`(修改):`householdTeardown`。
- `worker/households/routes.ts`(修改):`POST /` 政策檢查;`DELETE /` 改用 `householdTeardown`。
- `worker/households/invites.ts`(修改):`loadAccount` 呼叫端。
- `worker/app.ts`(修改):掛 middleware 與新路由。
- `worker/index.ts`(修改):Cron 加 `sweepChallenges`。
- `worker/test/harness.ts`(修改):`ratelimits`、`ADMIN_EMAILS`、`cookieFrom`。
- `worker/test/softAuthenticator.ts`(新增):測試用軟體 authenticator。
- `worker/test/rate-limit.test.ts`、`passkey.test.ts`、`passkey-login.test.ts`、`account.test.ts`(新增);`app.test.ts`、`session.test.ts`、`households.test.ts`(修改)。
- `wrangler.jsonc`、`.dev.vars.example`(修改)。

**客戶端**
- `src/platform/passkey.ts`(新增):`passkeySupported`、`createPasskey`、`getPasskey`。
- `src/sync/account.ts`(修改):`signInWithPasskey`、`signOutAll`、`deleteAccount`。
- `src/components/account/PasskeyCard.tsx`(新增)。
- `src/components/account/DeleteAccountDialog.tsx`(新增)。
- `src/pages/more/AccountPage.tsx`、`src/pages/more/PrivacyPage.tsx`(修改)。
- 測試:`src/domain/sync/deviceLabel.test.ts`、`src/domain/sync/passkeyText.test.ts`、`src/platform/passkey.test.ts`(新增);`src/sync/account.test.ts`、`tests/e2e/account.spec.ts`(修改)。

**文件**
- `docs/specs/狗狗健康記錄App-規劃文件-v3.md`、`CLAUDE.md`(修改)。

---

### Task 1: 相依、共用型別、migration、Worker 環境與測試 harness

**Files:**
- Modify: `package.json`(由 npm 指令改)
- Modify: `src/domain/sync/types.ts`
- Create: `src/domain/sync/deviceLabel.ts`
- Test: `src/domain/sync/deviceLabel.test.ts`
- Create: `worker/migrations/0004_passkeys.sql`
- Modify: `worker/env.ts`
- Modify: `worker/test/harness.ts`
- Modify: `worker/test/app.test.ts`
- Modify: `wrangler.jsonc`
- Modify: `.dev.vars.example`

**Interfaces:**
- Consumes: 無。
- Produces:
  - `PASSKEY_MAX: number`、`interface PasskeyInfo { id: string; label: string; createdAt: string; lastUsedAt?: string }`、`AccountUser.canCreateHousehold?: boolean`(`src/domain/sync/types.ts`)。
  - `deviceLabel(userAgent: string | undefined): string`(`src/domain/sync/deviceLabel.ts`)。
  - `Env.AUTH_LIMITER: RateLimit`、`Env.ADMIN_EMAILS?: string`。
  - `createTestEnv(opts?: { authLimit?: number }): Promise<TestEnv>`;`t.env.AUTH_LIMITER` 是真的 Miniflare 綁定(預設上限 1000),`t.env.ADMIN_EMAILS` 預設 `"*"`。
  - D1 表 `passkeys`、`webauthn_challenges`。

- [ ] **Step 1: 安裝相依**

Run(PowerShell 或 bash 皆可):

```
npm install @simplewebauthn/server@^14.0.3 @simplewebauthn/browser@^14.0.0
```

Expected: `package.json` 的 `dependencies` 多兩行,沒有 peer 相依警告以外的錯誤。

- [ ] **Step 2: 寫 `deviceLabel` 的失敗測試**

Create `src/domain/sync/deviceLabel.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { deviceLabel } from "@/domain/sync/deviceLabel";

describe("deviceLabel", () => {
  it.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1", "iPhone"],
    ["Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", "iPad"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15", "Mac"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", "Windows"],
    ["Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36", "Android"],
    ["curl/8.9.0", "其他裝置"],
    ["", "其他裝置"],
  ])("%s -> %s", (ua, label) => {
    expect(deviceLabel(ua)).toBe(label);
  });

  it("treats a missing header as an unknown device", () => {
    expect(deviceLabel(undefined)).toBe("其他裝置");
  });
});
```

- [ ] **Step 3: 跑測試確認失敗**

Run: `npx vitest run src/domain/sync/deviceLabel.test.ts`
Expected: FAIL,找不到 `@/domain/sync/deviceLabel`。

- [ ] **Step 4: 實作 `deviceLabel` 與共用型別**

Create `src/domain/sync/deviceLabel.ts`:

```ts
/** Coarse device family for a passkey's label; iPhone is tested first because its UA also says "like Mac OS X". */
export function deviceLabel(userAgent: string | undefined): string {
  const ua = userAgent ?? "";
  if (/iPhone|iPod/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Windows/.test(ua)) return "Windows";
  if (/Macintosh|Mac OS X/.test(ua)) return "Mac";
  return "其他裝置";
}
```

在 `src/domain/sync/types.ts`:

`AccountUser` 改成:

```ts
export interface AccountUser {
  id: string;
  email: string;
  displayName: string;
  /** Absent only in an account cache written before M3-C. */
  canCreateHousehold?: boolean;
}
```

並在 `PHOTO_QUOTA_BYTES` 等常數旁(同一個檔案)加上:

```ts
/** Passkeys one user may register. */
export const PASSKEY_MAX = 10;

export interface PasskeyInfo {
  id: string;
  label: string;
  createdAt: string;
  lastUsedAt?: string;
}
```

- [ ] **Step 5: 跑測試確認通過**

Run: `npx vitest run src/domain/sync/deviceLabel.test.ts`
Expected: PASS,8 個案例。

- [ ] **Step 6: migration**

Create `worker/migrations/0004_passkeys.sql`:

```sql
-- M3-C: WebAuthn credentials and single-use challenges. Timestamps are ISO strings.
CREATE TABLE passkeys (
  credential_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL,
  transports TEXT,
  label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX passkeys_user ON passkeys (user_id);

CREATE TABLE webauthn_challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  user_id TEXT,
  expires_at TEXT NOT NULL
);
```

- [ ] **Step 7: Worker 環境型別與設定**

`worker/env.ts` 的 `Env` 改成:

```ts
export interface Env {
  DB: D1Database;
  PHOTOS: KVNamespace;
  AUTH_LIMITER: RateLimit;
  ASSETS: { fetch(request: Request): Promise<Response> };
  APP_ORIGIN: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  /** Comma-separated emails that may create a household without an invite; "*" lets anyone. Set with `wrangler secret put`. */
  ADMIN_EMAILS?: string;
}
```

`wrangler.jsonc`:在 `"kv_namespaces"` 區塊之後、`"triggers"` 之前加上:

```jsonc
  "ratelimits": [
    {
      "name": "AUTH_LIMITER",
      "namespace_id": "1001",
      "simple": { "limit": 20, "period": 60 }
    }
  ],
```

`.dev.vars.example` 最後加一行:

```
ADMIN_EMAILS=you@example.com
```

- [ ] **Step 8: 先寫 harness 的失敗測試**

在 `worker/test/app.test.ts` 的 `it("applies every migration in order", ...)` 內,現有兩行之後加上:

```ts
    const passkeys = await t.db.prepare("SELECT count(*) AS n FROM passkeys").first<{ n: number }>();
    expect(passkeys?.n).toBe(0);
    const challenges = await t.db.prepare("SELECT count(*) AS n FROM webauthn_challenges").first<{ n: number }>();
    expect(challenges?.n).toBe(0);
```

並在同一個 `describe` 內新增:

```ts
  it("provides the rate limit binding and an open household policy by default", async () => {
    expect(await t.env.AUTH_LIMITER.limit({ key: "harness" })).toEqual({ success: true });
    expect(t.env.ADMIN_EMAILS).toBe("*");
  });
```

Run: `npx vitest run worker/test/app.test.ts`
Expected: 新增的案例 FAIL(`AUTH_LIMITER` 是 undefined);migration 案例 PASS(Step 6 已建表)。

- [ ] **Step 9: 更新 harness**

`worker/test/harness.ts`:

`createTestEnv` 的簽名與 Miniflare 選項改成:

```ts
/** A real D1 (workerd SQLite), KV and rate limiter per test file; every migration is split on ';' and applied in file-name order. */
export async function createTestEnv(opts: { authLimit?: number } = {}): Promise<TestEnv> {
  // Miniflare 5 takes a new config shape; the v4-style options go through its converter.
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: "export default { fetch() { return new Response(null, { status: 404 }); } }",
      d1Databases: { DB: "pet-health-test" },
      kvNamespaces: { PHOTOS: "photos-test" },
      // High by default so one file's many auth requests never trip it; the rate limit test lowers it.
      ratelimits: { AUTH_LIMITER: { namespace_id: "1001", simple: { limit: opts.authLimit ?? 1000, period: 60 } } },
    }),
  );
```

`const env: Env = {` 之前加一行,並在 `env` 物件加兩個欄位:

```ts
  const bindings = (await mf.getBindings()) as unknown as { AUTH_LIMITER: RateLimit };
  const env: Env = {
    DB: db,
    PHOTOS: (await mf.getKVNamespace("PHOTOS")) as unknown as KVNamespace,
    AUTH_LIMITER: bindings.AUTH_LIMITER,
    ASSETS: { fetch: async () => new Response("asset", { status: 200 }) },
    APP_ORIGIN: "http://localhost:5173",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-secret",
    ADMIN_EMAILS: "*",
  };
```

檔案最後加上(Task 3、4 會用):

```ts
/** Reads one cookie's value out of a Set-Cookie header. */
export function cookieFrom(res: Response, name: string): string {
  const header = res.headers.get("set-cookie") ?? "";
  const m = new RegExp(`(?:^|,\\s*)${name}=([^;]+)`).exec(header);
  if (!m) throw new Error(`no ${name} cookie in: ${header}`);
  return m[1];
}
```

- [ ] **Step 10: 跑全部檢查**

Run: `npm run typecheck`
Expected: 兩個 tsc 專案都沒有錯誤。

Run: `npm run test`
Expected: 全部 PASS(原有測試數 + `deviceLabel` 8 個 + harness 1 個)。

Run: `npm run build`
Expected: build 成功。

- [ ] **Step 11: Commit**

```
git add package.json package-lock.json src/domain/sync/types.ts src/domain/sync/deviceLabel.ts src/domain/sync/deviceLabel.test.ts worker/migrations/0004_passkeys.sql worker/env.ts worker/test/harness.ts worker/test/app.test.ts wrangler.jsonc .dev.vars.example
git commit -m "feat: passkey tables, rate limit binding and shared account types"
```

---

### Task 2: 登入路由速率限制

**Files:**
- Create: `worker/auth/rateLimit.ts`
- Modify: `worker/app.ts`
- Test: `worker/test/rate-limit.test.ts`

**Interfaces:**
- Consumes: `Env.AUTH_LIMITER`、`createTestEnv({ authLimit })`(Task 1)。
- Produces: `authRateLimit: MiddlewareHandler<AppEnv>`(`worker/auth/rateLimit.ts`);`/api/auth/*` 與 `/api/invites/*` 超限時回 429 `{ error: "rate_limited" }`,`/api/auth/google/start` 超限時 302 到 `${APP_ORIGIN}/more/account?login=rate`。

- [ ] **Step 1: 寫失敗測試**

Create `worker/test/rate-limit.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, type TestEnv } from "./harness";

const LIMIT = 3;

describe("auth rate limit", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv({ authLimit: LIMIT });
  });
  afterAll(() => t.dispose());

  const from = (ip: string) => ({ "CF-Connecting-IP": ip });
  const logout = (headers: Record<string, string>) => t.app.request("/api/auth/logout", { method: "POST", headers }, t.env);

  it("answers 429 once one address passes the limit within the period", async () => {
    for (let i = 0; i < LIMIT; i++) expect((await logout(from("198.51.100.1"))).status).toBe(401);
    const res = await logout(from("198.51.100.1"));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "rate_limited" });
  });

  it("counts each address separately", async () => {
    expect((await logout(from("198.51.100.2"))).status).toBe(401);
  });

  it("redirects the Google start route to the account page instead of answering JSON", async () => {
    const start = () => t.app.request("/api/auth/google/start", { headers: from("198.51.100.3") }, t.env);
    for (let i = 0; i < LIMIT; i++) {
      const ok = await start();
      expect(ok.status).toBe(302);
      expect(ok.headers.get("location")).toContain("accounts.google.com");
    }
    const limited = await start();
    expect(limited.status).toBe(302);
    expect(limited.headers.get("location")).toBe("http://localhost:5173/more/account?login=rate");
  });

  it("covers the invite routes", async () => {
    const info = () => t.app.request("/api/invites/nope", { headers: from("198.51.100.4") }, t.env);
    for (let i = 0; i < LIMIT; i++) expect((await info()).status).toBe(200);
    expect((await info()).status).toBe(429);
  });

  it("shares one fallback key between requests without the address header", async () => {
    for (let i = 0; i < LIMIT; i++) expect((await logout({})).status).toBe(401);
    expect((await logout({})).status).toBe(429);
  });

  it("leaves other routes alone", async () => {
    for (let i = 0; i < LIMIT + 2; i++) {
      expect((await t.app.request("/api/me", { headers: from("198.51.100.1") }, t.env)).status).toBe(401);
      expect((await t.app.request("/api/health", { headers: from("198.51.100.1") }, t.env)).status).toBe(200);
    }
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run worker/test/rate-limit.test.ts`
Expected: 第 1、3、4、5 個案例 FAIL(沒有任何請求被限制);第 2、6 個 PASS。

- [ ] **Step 3: 實作 middleware**

Create `worker/auth/rateLimit.ts`:

```ts
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env";

const GOOGLE_START = "/api/auth/google/start";

/**
 * One counter per client address across the sign-in and invite routes. The binding counts per
 * Cloudflare location and is eventually consistent: it slows brute force, it is not an exact quota.
 */
export const authRateLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  const key = c.req.header("CF-Connecting-IP") ?? "unknown";
  const { success } = await c.env.AUTH_LIMITER.limit({ key });
  if (success) return next();
  // The browser navigates to this route, so it must not land on raw JSON.
  if (c.req.path === GOOGLE_START) return c.redirect(`${c.env.APP_ORIGIN}/more/account?login=rate`, 302);
  return c.json({ error: "rate_limited" }, 429);
};
```

- [ ] **Step 4: 掛到 app**

`worker/app.ts`:

import 區加一行(依字母順序放在 `./auth/google` 之後):

```ts
import { authRateLimit } from "./auth/rateLimit";
```

在 `app.get("/api/health", ...)` 那一行之後、`app.get("/api/me", ...)` 之前加上:

```ts
  app.use("/api/auth/*", authRateLimit);
  app.use("/api/invites/*", authRateLimit);
```

- [ ] **Step 5: 跑測試確認通過**

Run: `npx vitest run worker/test/rate-limit.test.ts`
Expected: 6 個案例全部 PASS。

- [ ] **Step 6: 跑全部檢查**

Run: `npm run typecheck`、`npm run test`、`npm run build`
Expected: 全部通過。既有的 `google.test.ts`、`invites.test.ts`、`session.test.ts` 仍 PASS(harness 預設上限 1000)。

- [ ] **Step 7: Commit**

```
git add worker/auth/rateLimit.ts worker/app.ts worker/test/rate-limit.test.ts
git commit -m "feat(worker): rate limit the sign-in and invite routes per client address"
```

---

### Task 3: Passkey 註冊與管理路由

**Files:**
- Create: `worker/auth/passkey.ts`
- Create: `worker/test/softAuthenticator.ts`
- Modify: `worker/app.ts`
- Test: `worker/test/passkey.test.ts`

**Interfaces:**
- Consumes: `PASSKEY_MAX`、`PasskeyInfo`、`deviceLabel`、`cookieFrom`、D1 表 `passkeys` / `webauthn_challenges`(Task 1);`requireSession`、`nowIso`、`randomToken`(既有)。
- Produces(`worker/auth/passkey.ts`):
  - `CHALLENGE_COOKIE = "wa_challenge"`、`CHALLENGE_TTL_MS = 300000`。
  - `passkeyRoutes: Hono<AppEnv>`,掛在 `/api/passkeys`:`POST /register/options`、`POST /register/verify`、`GET /`、`DELETE /:id`。
  - 檔案內部(Task 4 在同一個檔案沿用,不匯出):`rpId(c)`、`saveChallenge(c, challenge, userId)`、`takeChallenge(c, userId)`、`failed(c)`、`transportsOf(raw)`。
- Produces(`worker/test/softAuthenticator.ts`):`createSoftAuthenticator(opts: { rpId: string; origin: string }): Promise<SoftAuthenticator>`,`SoftAuthenticator = { id: string; register(options): Promise<RegistrationResponseJSON>; authenticate(options, counter?: number): Promise<AuthenticationResponseJSON> }`。

- [ ] **Step 1: 寫測試用的軟體 authenticator**

這個 helper 已在 2026-10-01 以 `@simplewebauthn/server` 14.0.3 實跑驗證過(註冊、登入、錯的 challenge / origin / RP ID、counter 回退都如預期)。

Create `worker/test/softAuthenticator.ts`:

```ts
import type { AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON } from "@simplewebauthn/server";

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

// Just enough CBOR for a COSE key and a "none" attestation object.
function head(major: number, n: number): Uint8Array {
  if (n < 24) return Uint8Array.of((major << 5) | n);
  if (n < 256) return Uint8Array.of((major << 5) | 24, n);
  return Uint8Array.of((major << 5) | 25, n >> 8, n & 255);
}
const cborInt = (n: number) => (n >= 0 ? head(0, n) : head(1, -1 - n));
const cborBytes = (b: Uint8Array) => concat(head(2, b.length), b);
const cborText = (s: string) => concat(head(3, enc.encode(s).length), enc.encode(s));
const cborMap = (entries: Uint8Array[][]) => concat(head(5, entries.length), ...entries.flat());

/** WebCrypto signs as r||s; WebAuthn carries ASN.1 DER. */
function derSignature(raw: Uint8Array): Uint8Array {
  const int = (bytes: Uint8Array) => {
    let i = 0;
    while (i < bytes.length - 1 && bytes[i] === 0) i++;
    const v = bytes[i] & 0x80 ? concat(Uint8Array.of(0), bytes.slice(i)) : bytes.slice(i);
    return concat(Uint8Array.of(0x02, v.length), v);
  };
  const body = concat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return concat(Uint8Array.of(0x30, body.length), body);
}

const counterBytes = (n: number) => Uint8Array.of((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);

export interface SoftAuthenticator {
  /** The credential id, base64url. */
  id: string;
  register(options: PublicKeyCredentialCreationOptionsJSON): Promise<RegistrationResponseJSON>;
  authenticate(options: PublicKeyCredentialRequestOptionsJSON, counter?: number): Promise<AuthenticationResponseJSON>;
}

/** An ES256 platform authenticator in software: one credential, "none" attestation, user verified. */
export async function createSoftAuthenticator(opts: { rpId: string; origin: string }): Promise<SoftAuthenticator> {
  const keys = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", keys.publicKey)) as JsonWebKey;
  const credentialId = crypto.getRandomValues(new Uint8Array(16));
  const id = b64url(credentialId);
  const rpIdHash = await sha256(enc.encode(opts.rpId));
  let userHandle: string | undefined;

  const clientData = (type: string, challenge: string) => enc.encode(JSON.stringify({ type, challenge, origin: opts.origin, crossOrigin: false }));

  return {
    id,
    async register(options) {
      userHandle = options.user.id;
      const cose = cborMap([
        [cborInt(1), cborInt(2)], // kty: EC2
        [cborInt(3), cborInt(-7)], // alg: ES256
        [cborInt(-1), cborInt(1)], // crv: P-256
        [cborInt(-2), cborBytes(fromB64url(jwk.x!))],
        [cborInt(-3), cborBytes(fromB64url(jwk.y!))],
      ]);
      // flags 0x45: user present | user verified | attested credential data
      const authData = concat(rpIdHash, Uint8Array.of(0x45), counterBytes(0), new Uint8Array(16), Uint8Array.of(0, credentialId.length), credentialId, cose);
      const attestationObject = cborMap([
        [cborText("fmt"), cborText("none")],
        [cborText("attStmt"), cborMap([])],
        [cborText("authData"), cborBytes(authData)],
      ]);
      return {
        id,
        rawId: id,
        type: "public-key",
        response: { clientDataJSON: b64url(clientData("webauthn.create", options.challenge)), attestationObject: b64url(attestationObject), transports: ["internal"] },
        clientExtensionResults: {},
        authenticatorAttachment: "platform",
      };
    },
    async authenticate(options, counter = 0) {
      const clientDataJSON = clientData("webauthn.get", options.challenge);
      // flags 0x05: user present | user verified
      const authData = concat(rpIdHash, Uint8Array.of(0x05), counterBytes(counter));
      const signed = concat(authData, await sha256(clientDataJSON));
      const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, signed));
      return {
        id,
        rawId: id,
        type: "public-key",
        response: { clientDataJSON: b64url(clientDataJSON), authenticatorData: b64url(authData), signature: b64url(derSignature(raw)), userHandle },
        clientExtensionResults: {},
        authenticatorAttachment: "platform",
      };
    },
  };
}
```

- [ ] **Step 2: 寫失敗測試**

Create `worker/test/passkey.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PasskeyInfo } from "../../src/domain/sync/types";
import { CHALLENGE_COOKIE } from "../auth/passkey";
import { cookieFrom, createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";
import { createSoftAuthenticator, type SoftAuthenticator } from "./softAuthenticator";

const RP = { rpId: "localhost", origin: "http://localhost:5173" };
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15";

describe("passkey registration and management", () => {
  let t: TestEnv;
  let amy: { Cookie: string };
  let bob: { Cookie: string };
  let amyKey: SoftAuthenticator;
  beforeAll(async () => {
    t = await createTestEnv();
    for (const id of ["amy", "bob", "carl"]) await seedUser(t.db, { id });
    amy = await signedInHeaders(t.db, "amy");
    bob = await signedInHeaders(t.db, "bob");
    amyKey = await createSoftAuthenticator(RP);
  });
  afterAll(() => t.dispose());

  const post = (path: string, headers: Record<string, string>, body?: string) =>
    t.app.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body }, t.env);

  /** Asks for options as `who`, returns them with the challenge cookie the browser would hold. */
  async function begin(who: { Cookie: string }) {
    const res = await post("/api/passkeys/register/options", who);
    expect(res.status).toBe(200);
    return { options: await res.json(), challenge: `${CHALLENGE_COOKIE}=${cookieFrom(res, CHALLENGE_COOKIE)}` };
  }
  const verify = (who: { Cookie: string }, challenge: string | undefined, body: string, ua = IPHONE) =>
    post("/api/passkeys/register/verify", { Cookie: challenge ? `${who.Cookie}; ${challenge}` : who.Cookie, "User-Agent": ua }, body);
  async function register(who: { Cookie: string }, key: SoftAuthenticator) {
    const { options, challenge } = await begin(who);
    return verify(who, challenge, JSON.stringify(await key.register(options)));
  }
  const list = async (who: { Cookie: string }) => (await (await t.app.request("/api/passkeys", { headers: who }, t.env)).json()) as PasskeyInfo[];
  const rows = async (userId: string) => (await t.db.prepare("SELECT count(*) AS n FROM passkeys WHERE user_id = ?").bind(userId).first<{ n: number }>())!.n;

  it("needs a session on every route", async () => {
    expect((await post("/api/passkeys/register/options", {})).status).toBe(401);
    expect((await post("/api/passkeys/register/verify", {}, "{}")).status).toBe(401);
    expect((await t.app.request("/api/passkeys", {}, t.env)).status).toBe(401);
    expect((await t.app.request("/api/passkeys/x", { method: "DELETE" }, t.env)).status).toBe(401);
  });

  it("asks for a discoverable credential bound to this origin's host and the user's id", async () => {
    const { options } = await begin(amy);
    expect(options.rp).toEqual({ name: "寵物健康記錄", id: "localhost" });
    expect(options.user.name).toBe("amy@example.com");
    expect(Buffer.from(options.user.id, "base64url").toString()).toBe("amy");
    expect(options.authenticatorSelection).toMatchObject({ residentKey: "required", userVerification: "preferred" });
    expect(options.attestation).toBe("none");
  });

  it("registers a passkey, labels it from the user agent and lists it", async () => {
    const res = await register(amy, amyKey);
    expect(res.status).toBe(201);
    const created = (await res.json()) as PasskeyInfo;
    expect(created).toMatchObject({ id: amyKey.id, label: "iPhone" });
    expect(created.createdAt).toMatch(/^\d{4}-/);
    expect(res.headers.get("set-cookie")).toMatch(/wa_challenge=;.*Max-Age=0/);
    const row = await t.db.prepare("SELECT user_id, counter, transports, last_used_at FROM passkeys WHERE credential_id = ?").bind(amyKey.id).first();
    expect(row).toEqual({ user_id: "amy", counter: 0, transports: '["internal"]', last_used_at: null });
    expect(await list(amy)).toEqual([{ id: amyKey.id, label: "iPhone", createdAt: created.createdAt }]);
    expect(await list(bob)).toEqual([]);
  });

  it("lists the user's existing passkeys as excluded on the next registration", async () => {
    const { options } = await begin(amy);
    expect(options.excludeCredentials).toEqual([expect.objectContaining({ id: amyKey.id })]);
  });

  it("a challenge works once", async () => {
    const key = await createSoftAuthenticator(RP);
    const { options, challenge } = await begin(bob);
    const body = JSON.stringify(await key.register(options));
    expect((await verify(bob, challenge, body)).status).toBe(201);
    const replay = await verify(bob, challenge, body);
    expect(replay.status).toBe(400);
    expect(await replay.json()).toEqual({ error: "passkey_failed" });
    expect(await rows("bob")).toBe(1);
  });

  it("rejects an expired challenge", async () => {
    const key = await createSoftAuthenticator(RP);
    const { options, challenge } = await begin(bob);
    await t.db.prepare("UPDATE webauthn_challenges SET expires_at = '2000-01-01T00:00:00.000Z' WHERE user_id = 'bob'").run();
    expect((await verify(bob, challenge, JSON.stringify(await key.register(options)))).status).toBe(400);
    expect(await rows("bob")).toBe(1);
  });

  it("rejects a challenge issued to another user", async () => {
    const key = await createSoftAuthenticator(RP);
    const { options, challenge } = await begin(bob);
    expect((await verify(amy, challenge, JSON.stringify(await key.register(options)))).status).toBe(400);
    expect(await rows("amy")).toBe(1);
  });

  it("rejects a response made for another origin or another relying party", async () => {
    for (const wrong of [{ rpId: "localhost", origin: "https://evil.example" }, { rpId: "evil.example", origin: "http://localhost:5173" }]) {
      const key = await createSoftAuthenticator(wrong);
      const { options, challenge } = await begin(bob);
      const res = await verify(bob, challenge, JSON.stringify(await key.register(options)));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "passkey_failed" });
    }
    expect(await rows("bob")).toBe(1);
  });

  it("answers 400, never 500, for a missing cookie or a body that is not a registration", async () => {
    const key = await createSoftAuthenticator(RP);
    const first = await begin(bob);
    expect((await verify(bob, undefined, JSON.stringify(await key.register(first.options)))).status).toBe(400);
    for (const body of ["{}", "not json", "null", '{"id":1,"response":{}}']) {
      const { challenge } = await begin(bob);
      const res = await verify(bob, challenge, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "passkey_failed" });
    }
    expect(await rows("bob")).toBe(1);
  });

  it("answers 400 when the same credential is registered a second time", async () => {
    const res = await register(amy, amyKey);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "passkey_failed" });
    expect(await rows("amy")).toBe(1);
  });

  it("stops at ten passkeys per user, at the options step and again at the insert", async () => {
    const carl = await signedInHeaders(t.db, "carl");
    const seed = (n: number) => t.db.prepare("INSERT INTO passkeys (credential_id, user_id, public_key, counter, label, created_at) VALUES (?, 'carl', 'k', 0, 'Mac', '2026-10-01T00:00:00.000Z')").bind(`carl-${n}`).run();
    for (let n = 0; n < 9; n++) await seed(n);
    const key = await createSoftAuthenticator(RP);
    const { options, challenge } = await begin(carl);
    await seed(9); // a second device finished registering in between
    const late = await verify(carl, challenge, JSON.stringify(await key.register(options)));
    expect(late.status).toBe(409);
    expect(await late.json()).toEqual({ error: "passkey_limit" });
    const res = await post("/api/passkeys/register/options", carl);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "passkey_limit" });
    expect(await rows("carl")).toBe(10);
  });

  it("deletes only the caller's own passkey", async () => {
    const del = (who: { Cookie: string }, id: string) => t.app.request(`/api/passkeys/${id}`, { method: "DELETE", headers: who }, t.env);
    const other = await del(bob, amyKey.id);
    expect(other.status).toBe(404);
    expect(await other.json()).toEqual({ error: "not_found" });
    expect((await del(amy, "no-such-id")).status).toBe(404);
    expect(await rows("amy")).toBe(1);
    expect((await del(amy, amyKey.id)).status).toBe(204);
    expect(await list(amy)).toEqual([]);
  });
});
```

- [ ] **Step 3: 跑測試確認失敗**

Run: `npx vitest run worker/test/passkey.test.ts`
Expected: FAIL,找不到 `../auth/passkey`。

- [ ] **Step 4: 實作路由**

Create `worker/auth/passkey.ts`:

```ts
import { generateRegistrationOptions, verifyRegistrationResponse, type AuthenticatorTransportFuture, type RegistrationResponseJSON } from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { deviceLabel } from "../../src/domain/sync/deviceLabel";
import { PASSKEY_MAX, type PasskeyInfo } from "../../src/domain/sync/types";
import type { AppEnv } from "../env";
import { nowIso, randomToken } from "../lib/ids";
import { requireSession } from "./session";

export const CHALLENGE_COOKIE = "wa_challenge";
export const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const RP_NAME = "寵物健康記錄";

/** The RP ID is the app's host: passkeys stop working if the app moves to another domain. */
function rpId(c: Context<AppEnv>): string {
  return new URL(c.env.APP_ORIGIN).hostname;
}

function secure(c: Context<AppEnv>): boolean {
  return c.env.APP_ORIGIN.startsWith("https://");
}

/** `userId` is the registering user, or null for a sign-in. The cookie carries only the row id. */
async function saveChallenge(c: Context<AppEnv>, challenge: string, userId: string | null): Promise<void> {
  const id = randomToken();
  await c.env.DB.prepare("INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES (?, ?, ?, ?)")
    .bind(id, challenge, userId, new Date(Date.now() + CHALLENGE_TTL_MS).toISOString())
    .run();
  setCookie(c, CHALLENGE_COOKIE, id, { httpOnly: true, secure: secure(c), sameSite: "Lax", path: "/api", maxAge: CHALLENGE_TTL_MS / 1000 });
}

/** Single use: the row is deleted before anything is verified. Null when missing, expired or issued for someone else. */
async function takeChallenge(c: Context<AppEnv>, userId: string | null): Promise<string | null> {
  const id = getCookie(c, CHALLENGE_COOKIE);
  deleteCookie(c, CHALLENGE_COOKIE, { path: "/api", secure: secure(c) });
  if (!id) return null;
  const row = await c.env.DB.prepare("DELETE FROM webauthn_challenges WHERE id = ? RETURNING challenge, user_id, expires_at")
    .bind(id)
    .first<{ challenge: string; user_id: string | null; expires_at: string }>();
  if (!row || row.expires_at < nowIso() || row.user_id !== userId) return null;
  return row.challenge;
}

/** One answer for every verification failure; the reason only goes to the log. */
function failed(c: Context<AppEnv>, reason?: unknown): Response {
  if (reason) console.error(reason);
  return c.json({ error: "passkey_failed" }, 400);
}

function transportsOf(raw: string | null): AuthenticatorTransportFuture[] | undefined {
  return raw ? (JSON.parse(raw) as AuthenticatorTransportFuture[]) : undefined;
}

/** Mounted at /api/passkeys: registering and managing the signed-in user's passkeys. */
export const passkeyRoutes = new Hono<AppEnv>();
passkeyRoutes.use("*", requireSession);

passkeyRoutes.post("/register/options", async (c) => {
  const user = c.get("user");
  const { results } = await c.env.DB.prepare("SELECT credential_id, transports FROM passkeys WHERE user_id = ?")
    .bind(user.id)
    .all<{ credential_id: string; transports: string | null }>();
  if (results.length >= PASSKEY_MAX) return c.json({ error: "passkey_limit" }, 409);
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rpId(c),
    userName: user.email,
    userDisplayName: user.displayName,
    // The user handle a sign-in hands back; users.id is random and carries no personal data.
    userID: new TextEncoder().encode(user.id),
    attestationType: "none",
    excludeCredentials: results.map((r) => ({ id: r.credential_id, transports: transportsOf(r.transports) })),
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
  });
  await saveChallenge(c, options.challenge, user.id);
  return c.json(options);
});

passkeyRoutes.post("/register/verify", async (c) => {
  const user = c.get("user");
  const response = (await c.req.json().catch(() => null)) as RegistrationResponseJSON | null;
  const expectedChallenge = await takeChallenge(c, user.id);
  if (!response || !expectedChallenge) return failed(c);
  const now = nowIso();
  const label = deviceLabel(c.req.header("User-Agent"));
  let id: string;
  let inserted: number;
  try {
    const result = await verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: c.env.APP_ORIGIN, expectedRPID: rpId(c), requireUserVerification: false });
    if (!result.verified || !result.registrationInfo) return failed(c);
    const cred = result.registrationInfo.credential;
    id = cred.id;
    // The count guard lives in the statement: two devices finishing at once cannot both take the last slot.
    const res = await c.env.DB.prepare(
      "INSERT INTO passkeys (credential_id, user_id, public_key, counter, transports, label, created_at) SELECT ?, ?, ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM passkeys WHERE user_id = ?) < ?",
    )
      .bind(cred.id, user.id, isoBase64URL.fromBuffer(cred.publicKey), cred.counter, cred.transports ? JSON.stringify(cred.transports) : null, label, now, user.id, PASSKEY_MAX)
      .run();
    inserted = res.meta.changes;
  } catch (err) {
    // A malformed response, a failed check, or a credential id that is already registered.
    return failed(c, err);
  }
  if (inserted === 0) return c.json({ error: "passkey_limit" }, 409);
  const info: PasskeyInfo = { id, label, createdAt: now };
  return c.json(info, 201);
});

passkeyRoutes.get("/", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT credential_id, label, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY created_at, credential_id")
    .bind(c.get("user").id)
    .all<{ credential_id: string; label: string; created_at: string; last_used_at: string | null }>();
  const list: PasskeyInfo[] = results.map((r) => ({ id: r.credential_id, label: r.label, createdAt: r.created_at, ...(r.last_used_at ? { lastUsedAt: r.last_used_at } : {}) }));
  return c.json(list);
});

passkeyRoutes.delete("/:id", async (c) => {
  const res = await c.env.DB.prepare("DELETE FROM passkeys WHERE credential_id = ? AND user_id = ?").bind(c.req.param("id"), c.get("user").id).run();
  return res.meta.changes === 0 ? c.json({ error: "not_found" }, 404) : c.body(null, 204);
});
```

- [ ] **Step 5: 掛到 app**

`worker/app.ts`:

import 區加一行(放在 `./auth/google` 之後):

```ts
import { passkeyRoutes } from "./auth/passkey";
```

在 `app.route("/api/photos", photoRoutes);` 之後加上:

```ts
  app.route("/api/passkeys", passkeyRoutes);
```

- [ ] **Step 6: 跑測試確認通過**

Run: `npx vitest run worker/test/passkey.test.ts`
Expected: 12 個案例全部 PASS。

若 `takeChallenge` 的 `DELETE ... RETURNING` 搭配 `.first()` 在 D1 上拿不到列(「a challenge works once」以外的註冊案例全部 400),把那一句改成 `.all<...>()` 並取 `results[0]`,行為不變。

- [ ] **Step 7: 跑全部檢查**

Run: `npm run typecheck`、`npm run test`、`npm run build`
Expected: 全部通過。

- [ ] **Step 8: Commit**

```
git add worker/auth/passkey.ts worker/test/softAuthenticator.ts worker/test/passkey.test.ts worker/app.ts
git commit -m "feat(worker): register, list and delete passkeys with single-use challenges"
```

---

### Task 4: Passkey 登入路由與過期 challenge 清理

**Files:**
- Modify: `worker/auth/passkey.ts`
- Modify: `worker/app.ts`
- Modify: `worker/index.ts`
- Test: `worker/test/passkey-login.test.ts`

**Interfaces:**
- Consumes: `worker/auth/passkey.ts` 的內部函式 `rpId`、`saveChallenge`、`takeChallenge`、`failed`、`transportsOf`,與 `CHALLENGE_COOKIE`(Task 3);`createSoftAuthenticator`(Task 3);`createSession`、`setSessionCookie`、`loadAccount(db, user)`(既有,`worker/auth/session.ts`);`authRateLimit` 已掛在 `/api/auth/*`(Task 2)。
- Produces:
  - `passkeyAuthRoutes: Hono<AppEnv>`,掛在 `/api/auth/passkey`:`POST /options`(回 `PublicKeyCredentialRequestOptionsJSON` 並設 `wa_challenge` cookie)、`POST /verify`(成功回 200 與 `AccountInfo`,並設 `session` cookie;失敗回 400 `passkey_failed`)。
  - `sweepChallenges(db: D1Database, now: Date): Promise<number>`(刪掉的列數)。

- [ ] **Step 1: 寫失敗測試**

Create `worker/test/passkey-login.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AccountInfo, PasskeyInfo } from "../../src/domain/sync/types";
import { CHALLENGE_COOKIE, sweepChallenges } from "../auth/passkey";
import { cookieFrom, createTestEnv, seedUser, sessionCookieFrom, signedInHeaders, type TestEnv } from "./harness";
import { createSoftAuthenticator, type SoftAuthenticator } from "./softAuthenticator";

const RP = { rpId: "localhost", origin: "http://localhost:5173" };

describe("passkey sign-in", () => {
  let t: TestEnv;
  let amy: { Cookie: string };
  let amyKey: SoftAuthenticator;
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "amy", name: "Amy" });
    amy = await signedInHeaders(t.db, "amy");
    amyKey = await createSoftAuthenticator(RP);
    const opt = await post("/api/passkeys/register/options", amy);
    const res = await post("/api/passkeys/register/verify", { Cookie: `${amy.Cookie}; ${CHALLENGE_COOKIE}=${cookieFrom(opt, CHALLENGE_COOKIE)}` }, JSON.stringify(await amyKey.register(await opt.json())));
    expect(res.status).toBe(201);
  });
  afterAll(() => t.dispose());

  function post(path: string, headers: Record<string, string>, body?: string) {
    return t.app.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body }, t.env);
  }
  async function begin() {
    const res = await post("/api/auth/passkey/options", {});
    expect(res.status).toBe(200);
    return { options: await res.json(), challenge: `${CHALLENGE_COOKIE}=${cookieFrom(res, CHALLENGE_COOKIE)}` };
  }
  const verify = (challenge: string | undefined, body: string) => post("/api/auth/passkey/verify", challenge ? { Cookie: challenge } : {}, body);
  async function signIn(key: SoftAuthenticator, counter = 0) {
    const { options, challenge } = await begin();
    return verify(challenge, JSON.stringify(await key.authenticate(options, counter)));
  }
  const sessions = async () => (await t.db.prepare("SELECT count(*) AS n FROM sessions WHERE user_id = 'amy'").first<{ n: number }>())!.n;
  async function expectFailed(res: Response) {
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "passkey_failed" });
  }

  it("offers a usernameless sign-in for this host without a session", async () => {
    const { options } = await begin();
    expect(options.rpId).toBe("localhost");
    expect(options.allowCredentials ?? []).toEqual([]);
    expect(options.userVerification).toBe("preferred");
  });

  it("signs the passkey's owner in and returns the account", async () => {
    const before = await sessions();
    const res = await signIn(amyKey);
    expect(res.status).toBe(200);
    const info = (await res.json()) as AccountInfo;
    expect(info).toMatchObject({ user: { id: "amy", displayName: "Amy" }, household: null });
    expect(await sessions()).toBe(before + 1);
    const me = await t.app.request("/api/me", { headers: { Cookie: `session=${sessionCookieFrom(res)}` } }, t.env);
    expect(me.status).toBe(200);
    expect(((await me.json()) as AccountInfo).user.id).toBe("amy");
  });

  it("records the counter and the time of use", async () => {
    expect((await signIn(amyKey, 5)).status).toBe(200);
    const row = await t.db.prepare("SELECT counter, last_used_at FROM passkeys WHERE credential_id = ?").bind(amyKey.id).first<{ counter: number; last_used_at: string }>();
    expect(row!.counter).toBe(5);
    expect(row!.last_used_at).toMatch(/^\d{4}-/);
    const list = (await (await t.app.request("/api/passkeys", { headers: amy }, t.env)).json()) as PasskeyInfo[];
    expect(list[0].lastUsedAt).toBe(row!.last_used_at);
  });

  it("rejects a counter that went backwards", async () => {
    const before = await sessions();
    await expectFailed(await signIn(amyKey, 3));
    expect(await sessions()).toBe(before);
  });

  it("a challenge works once", async () => {
    const { options, challenge } = await begin();
    const body = JSON.stringify(await amyKey.authenticate(options, 6));
    expect((await verify(challenge, body)).status).toBe(200);
    await expectFailed(await verify(challenge, body));
  });

  it("rejects an expired challenge", async () => {
    const { options, challenge } = await begin();
    await t.db.prepare("UPDATE webauthn_challenges SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    await expectFailed(await verify(challenge, JSON.stringify(await amyKey.authenticate(options, 7))));
  });

  it("does not accept a registration challenge for a sign-in", async () => {
    const opt = await post("/api/passkeys/register/options", amy);
    const options = await opt.json();
    const res = await verify(`${CHALLENGE_COOKIE}=${cookieFrom(opt, CHALLENGE_COOKIE)}`, JSON.stringify(await amyKey.authenticate({ challenge: options.challenge }, 8)));
    await expectFailed(res);
  });

  it("rejects a credential the server does not know", async () => {
    await expectFailed(await signIn(await createSoftAuthenticator(RP)));
  });

  it("rejects an assertion made for another origin", async () => {
    const stolen = await createSoftAuthenticator({ rpId: "localhost", origin: "https://evil.example" });
    // Same credential id as a registered one would need the private key; a foreign key under amy's id must fail too.
    const { options, challenge } = await begin();
    const forged = { ...(await stolen.authenticate(options, 9)), id: amyKey.id, rawId: amyKey.id };
    await expectFailed(await verify(challenge, JSON.stringify(forged)));
  });

  it("answers 400, never 500, for a missing cookie or a body that is not an assertion", async () => {
    const first = await begin();
    await expectFailed(await verify(undefined, JSON.stringify(await amyKey.authenticate(first.options, 10))));
    for (const body of ["{}", "not json", "null", '{"id":42}', JSON.stringify({ id: amyKey.id, response: {} })]) {
      const { challenge } = await begin();
      await expectFailed(await verify(challenge, body));
    }
  });

  it("a deleted passkey no longer signs in", async () => {
    expect((await t.app.request(`/api/passkeys/${amyKey.id}`, { method: "DELETE", headers: amy }, t.env)).status).toBe(204);
    await expectFailed(await signIn(amyKey, 11));
  });

  it("sweepChallenges removes only expired rows", async () => {
    await t.db.prepare("DELETE FROM webauthn_challenges").run();
    await t.db.batch([
      t.db.prepare("INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES ('old', 'c', NULL, '2026-10-01T00:00:00.000Z')"),
      t.db.prepare("INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES ('live', 'c', 'amy', '2026-10-01T00:10:00.000Z')"),
    ]);
    expect(await sweepChallenges(t.db, new Date("2026-10-01T00:05:00.000Z"))).toBe(1);
    const { results } = await t.db.prepare("SELECT id FROM webauthn_challenges").all<{ id: string }>();
    expect(results).toEqual([{ id: "live" }]);
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run worker/test/passkey-login.test.ts`
Expected: FAIL,`sweepChallenges` 不是 `../auth/passkey` 的匯出。

- [ ] **Step 3: 實作登入路由與清理**

`worker/auth/passkey.ts`:

第一行的 import 改成:

```ts
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
```

`./session` 的 import 改成:

```ts
import { createSession, loadAccount, requireSession, setSessionCookie } from "./session";
```

檔案最後加上:

```ts
/** Mounted at /api/auth/passkey: public, behind the auth rate limit. */
export const passkeyAuthRoutes = new Hono<AppEnv>();

passkeyAuthRoutes.post("/options", async (c) => {
  // No allow list: the authenticator offers whatever discoverable credential it holds for this RP.
  const options = await generateAuthenticationOptions({ rpID: rpId(c), allowCredentials: [], userVerification: "preferred" });
  await saveChallenge(c, options.challenge, null);
  return c.json(options);
});

interface PasskeyOwnerRow {
  credential_id: string;
  public_key: string;
  counter: number;
  transports: string | null;
  id: string;
  email: string;
  display_name: string;
  household_id: string | null;
  joined_at: string | null;
}

passkeyAuthRoutes.post("/verify", async (c) => {
  const response = (await c.req.json().catch(() => null)) as AuthenticationResponseJSON | null;
  const expectedChallenge = await takeChallenge(c, null);
  if (!response || typeof response.id !== "string" || !expectedChallenge) return failed(c);
  const row = await c.env.DB.prepare(
    "SELECT p.credential_id, p.public_key, p.counter, p.transports, u.id, u.email, u.display_name, u.household_id, u.joined_at FROM passkeys p JOIN users u ON u.id = p.user_id WHERE p.credential_id = ?",
  )
    .bind(response.id)
    .first<PasskeyOwnerRow>();
  if (!row) return failed(c);
  let newCounter: number;
  try {
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: c.env.APP_ORIGIN,
      expectedRPID: rpId(c),
      credential: { id: row.credential_id, publicKey: isoBase64URL.toBuffer(row.public_key), counter: row.counter, transports: transportsOf(row.transports) },
      requireUserVerification: false,
    });
    if (!result.verified) return failed(c);
    newCounter = result.authenticationInfo.newCounter;
  } catch (err) {
    return failed(c, err);
  }
  await c.env.DB.prepare("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE credential_id = ?").bind(newCounter, nowIso(), row.credential_id).run();
  const sessionId = await createSession(c.env.DB, row.id);
  setSessionCookie(c, sessionId);
  return c.json(await loadAccount(c.env.DB, { id: row.id, email: row.email, displayName: row.display_name, householdId: row.household_id, joinedAt: row.joined_at, sessionId }));
});

/** Daily cron: challenges nobody came back for. */
export async function sweepChallenges(db: D1Database, now: Date): Promise<number> {
  return (await db.prepare("DELETE FROM webauthn_challenges WHERE expires_at < ?").bind(now.toISOString()).run()).meta.changes;
}
```

- [ ] **Step 4: 掛路由與 Cron**

`worker/app.ts`:Task 3 加的 import 改成

```ts
import { passkeyAuthRoutes, passkeyRoutes } from "./auth/passkey";
```

在 `app.get("/api/auth/google/callback", googleCallback);` 之後加上:

```ts
  app.route("/api/auth/passkey", passkeyAuthRoutes);
```

`worker/index.ts` 整個檔案改成:

```ts
// Cloudflare Worker: Hono handles /api/* and the calendar feeds, everything else is a static asset;
// the daily cron sweeps photos nothing references any more and WebAuthn challenges nobody used.
import { createApp } from "./app";
import { sweepChallenges } from "./auth/passkey";
import type { Env } from "./env";
import { sweepPhotos } from "./photos/sweep";

const app = createApp();

export default {
  fetch: app.fetch,
  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    const now = new Date();
    ctx.waitUntil(sweepPhotos(env, now));
    ctx.waitUntil(sweepChallenges(env.DB, now));
  },
};
```

- [ ] **Step 5: 跑測試確認通過**

Run: `npx vitest run worker/test/passkey-login.test.ts worker/test/passkey.test.ts worker/test/rate-limit.test.ts`
Expected: 全部 PASS(`passkey-login` 12 個案例)。

- [ ] **Step 6: 跑全部檢查**

Run: `npm run typecheck`、`npm run test`、`npm run build`
Expected: 全部通過。

- [ ] **Step 7: Commit**

```
git add worker/auth/passkey.ts worker/app.ts worker/index.ts worker/test/passkey-login.test.ts
git commit -m "feat(worker): sign in with a passkey and sweep expired challenges"
```

---

### Task 5: 客戶端 Passkey:平台層、`signInWithPasskey`、`PasskeyCard` 與登入鈕

**Files:**
- Create: `src/platform/passkey.ts`
- Test: `src/platform/passkey.test.ts`
- Create: `src/domain/sync/passkeyText.ts`
- Test: `src/domain/sync/passkeyText.test.ts`
- Modify: `src/sync/account.ts`
- Modify: `src/sync/account.test.ts`
- Create: `src/components/account/PasskeyCard.tsx`
- Modify: `src/pages/more/AccountPage.tsx`
- Modify: `tests/e2e/account.spec.ts`

**Interfaces:**
- Consumes: `PasskeyInfo`、`AccountInfo`(Task 1);Worker 端點 `POST /api/passkeys/register/options`、`POST /api/passkeys/register/verify`、`GET /api/passkeys`、`DELETE /api/passkeys/:id`(Task 3)、`POST /api/auth/passkey/options`、`POST /api/auth/passkey/verify`(Task 4);`api`、`ApiError`(`src/data/api.ts`);`ConfirmDialog`(既有)。
- Produces:
  - `src/platform/passkey.ts`:`type PasskeyCreationOptions`、`type PasskeyRequestOptions`、`passkeySupported(): boolean`、`createPasskey(options: PasskeyCreationOptions): Promise<RegistrationResponseJSON | null>`、`getPasskey(options: PasskeyRequestOptions): Promise<AuthenticationResponseJSON | null>`(取消或逾時回 `null`,其他例外照丟)。
  - `passkeyMeta(info: PasskeyInfo): string`(`src/domain/sync/passkeyText.ts`)。
  - `accountStore.signInWithPasskey(): Promise<boolean>`(取消回 `false`;成功回 `true` 且狀態已更新;失敗丟 `ApiError` / `NetworkError`)。
  - `<PasskeyCard />`(無 props)。

- [ ] **Step 1: 平台層的失敗測試**

Create `src/platform/passkey.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@simplewebauthn/browser", () => ({ startRegistration: vi.fn(), startAuthentication: vi.fn() }));
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { createPasskey, getPasskey, passkeySupported, type PasskeyCreationOptions, type PasskeyRequestOptions } from "@/platform/passkey";

const creation = { challenge: "c" } as PasskeyCreationOptions;
const request = { challenge: "c" } as PasskeyRequestOptions;

function named(name: string): Error {
  const err = new Error(name);
  err.name = name;
  return err;
}

describe("platform passkey", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(startRegistration).mockReset();
    vi.mocked(startAuthentication).mockReset();
  });

  it("reports support only when the browser has PublicKeyCredential", () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    expect(passkeySupported()).toBe(false);
    vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});
    expect(passkeySupported()).toBe(true);
  });

  it("passes the options through and returns the browser's response", async () => {
    vi.mocked(startRegistration).mockResolvedValue({ id: "new" } as never);
    vi.mocked(startAuthentication).mockResolvedValue({ id: "old" } as never);
    expect(await createPasskey(creation)).toEqual({ id: "new" });
    expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: creation });
    expect(await getPasskey(request)).toEqual({ id: "old" });
    expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: request });
  });

  it("turns a cancelled or timed-out prompt into null", async () => {
    for (const name of ["NotAllowedError", "AbortError"]) {
      vi.mocked(startRegistration).mockRejectedValue(named(name));
      vi.mocked(startAuthentication).mockRejectedValue(named(name));
      expect(await createPasskey(creation)).toBeNull();
      expect(await getPasskey(request)).toBeNull();
    }
  });

  it("lets every other failure through", async () => {
    vi.mocked(startRegistration).mockRejectedValue(named("InvalidStateError"));
    vi.mocked(startAuthentication).mockRejectedValue(named("SecurityError"));
    await expect(createPasskey(creation)).rejects.toMatchObject({ name: "InvalidStateError" });
    await expect(getPasskey(request)).rejects.toMatchObject({ name: "SecurityError" });
  });
});
```

Run: `npx vitest run src/platform/passkey.test.ts`
Expected: FAIL,找不到 `@/platform/passkey`。

- [ ] **Step 2: 實作平台層**

Create `src/platform/passkey.ts`:

```ts
import type { AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON } from "@simplewebauthn/browser";

// WebAuthn lives here only; the library is loaded when a passkey button is pressed, not at start-up.
export type PasskeyCreationOptions = PublicKeyCredentialCreationOptionsJSON;
export type PasskeyRequestOptions = PublicKeyCredentialRequestOptionsJSON;

export function passkeySupported(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential === "function";
}

/** The user dismissed the system sheet, or it timed out. */
function cancelled(err: unknown): boolean {
  return err instanceof Error && (err.name === "NotAllowedError" || err.name === "AbortError");
}

/** Null when the user cancels. An authenticator that already holds a credential rejects with InvalidStateError. */
export async function createPasskey(optionsJSON: PasskeyCreationOptions): Promise<RegistrationResponseJSON | null> {
  const { startRegistration } = await import("@simplewebauthn/browser");
  try {
    return await startRegistration({ optionsJSON });
  } catch (err) {
    if (cancelled(err)) return null;
    throw err;
  }
}

/** Null when the user cancels or the device has no passkey for this site. */
export async function getPasskey(optionsJSON: PasskeyRequestOptions): Promise<AuthenticationResponseJSON | null> {
  const { startAuthentication } = await import("@simplewebauthn/browser");
  try {
    return await startAuthentication({ optionsJSON });
  } catch (err) {
    if (cancelled(err)) return null;
    throw err;
  }
}
```

Run: `npx vitest run src/platform/passkey.test.ts`
Expected: 4 個案例 PASS。

- [ ] **Step 3: `passkeyMeta` 的失敗測試與實作**

Create `src/domain/sync/passkeyText.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { passkeyMeta } from "@/domain/sync/passkeyText";

// Local noon, so the day is the same in whatever zone the test runs.
const at = (month: number, day: number) => new Date(2026, month - 1, day, 12).toISOString();

describe("passkeyMeta", () => {
  it("shows the registration day and that it has not been used", () => {
    expect(passkeyMeta({ id: "a", label: "iPhone", createdAt: at(10, 5) })).toBe("10/05 註冊 · 尚未使用");
  });

  it("shows the day it was last used", () => {
    expect(passkeyMeta({ id: "a", label: "iPhone", createdAt: at(10, 5), lastUsedAt: at(10, 12) })).toBe("10/05 註冊 · 上次使用 10/12");
  });
});
```

Run: `npx vitest run src/domain/sync/passkeyText.test.ts`
Expected: FAIL,找不到模組。

Create `src/domain/sync/passkeyText.ts`:

```ts
import { format } from "date-fns";
import type { PasskeyInfo } from "./types";

/** Second line of a passkey row: "10/05 註冊 · 上次使用 10/12". */
export function passkeyMeta(p: PasskeyInfo): string {
  const day = (iso: string) => format(new Date(iso), "MM/dd");
  return `${day(p.createdAt)} 註冊 · ${p.lastUsedAt ? `上次使用 ${day(p.lastUsedAt)}` : "尚未使用"}`;
}
```

Run: `npx vitest run src/domain/sync/passkeyText.test.ts`
Expected: 2 個案例 PASS。

- [ ] **Step 4: `signInWithPasskey` 的失敗測試**

`src/sync/account.test.ts`:

在既有的 `vi.mock("@/platform/navigate", ...)` 與其 import 之後加上:

```ts
vi.mock("@/platform/passkey", () => ({ getPasskey: vi.fn() }));
import { getPasskey } from "@/platform/passkey";
```

在檔案頂端的 import 加上 `ApiError, NetworkError`:

```ts
import { ApiError, NetworkError } from "@/data/api";
```

在 `describe("accountStore", ...)` 的最後一個 `it` 之後加上:

```ts
  describe("signInWithPasskey", () => {
    const assertion = { id: "cred", response: {} };
    /** Answers the two passkey routes; everything else is a 404. */
    function passkeyApi(verify: () => Response, options: () => Response = () => json({ challenge: "c" })) {
      const mock = vi.fn(async (url: string, _init?: RequestInit) => (url === "/api/auth/passkey/options" ? options() : url === "/api/auth/passkey/verify" ? verify() : json({ error: "not_found" }, 404)));
      vi.stubGlobal("fetch", mock);
      return mock;
    }

    beforeEach(() => {
      vi.mocked(getPasskey).mockReset();
    });

    it("signs in, caches the account and notifies subscribers", async () => {
      vi.mocked(getPasskey).mockResolvedValue(assertion as never);
      const fetchMock = passkeyApi(() => json(ready));
      const cb = vi.fn();
      const off = accountStore.subscribe(cb);
      expect(await accountStore.signInWithPasskey()).toBe(true);
      expect(accountStore.get()).toEqual({ status: "ready", user: ready.user, household: ready.household });
      expect(await settingsRepo.get(SETTING_KEYS.account, null)).toEqual(ready);
      expect(cb).toHaveBeenCalledTimes(1);
      expect(getPasskey).toHaveBeenCalledWith({ challenge: "c" });
      const verifyCall = fetchMock.mock.calls.find(([url]) => url === "/api/auth/passkey/verify");
      expect(JSON.parse(verifyCall![1]!.body as string)).toEqual(assertion);
      off();
    });

    it("returns false and changes nothing when the prompt is cancelled", async () => {
      vi.mocked(getPasskey).mockResolvedValue(null);
      const fetchMock = passkeyApi(() => json(ready));
      expect(await accountStore.signInWithPasskey()).toBe(false);
      expect(accountStore.get().status).toBe("unknown");
      expect(fetchMock.mock.calls.some(([url]) => url === "/api/auth/passkey/verify")).toBe(false);
    });

    it("throws the API error when the server rejects the passkey", async () => {
      vi.mocked(getPasskey).mockResolvedValue(assertion as never);
      passkeyApi(() => json({ error: "passkey_failed" }, 400));
      await expect(accountStore.signInWithPasskey()).rejects.toMatchObject({ status: 400, code: "passkey_failed" });
      expect(accountStore.get().status).toBe("unknown");
      expect(await settingsRepo.get(SETTING_KEYS.account, null)).toBeNull();
    });

    it("throws a 429 from the options step without prompting", async () => {
      passkeyApi(() => json(ready), () => json({ error: "rate_limited" }, 429));
      const err = await accountStore.signInWithPasskey().catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(429);
      expect(getPasskey).not.toHaveBeenCalled();
    });

    it("throws NetworkError when offline", async () => {
      vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
      await expect(accountStore.signInWithPasskey()).rejects.toBeInstanceOf(NetworkError);
    });
  });
```

Run: `npx vitest run src/sync/account.test.ts`
Expected: 新增的 5 個案例 FAIL(`accountStore.signInWithPasskey is not a function`);既有案例 PASS。

- [ ] **Step 5: 實作 `signInWithPasskey`**

`src/sync/account.ts`:

import 區加上(放在 `@/platform/navigate` 之後):

```ts
import { getPasskey, type PasskeyRequestOptions } from "@/platform/passkey";
```

在 `signIn(returnPath: string): void { ... },` 之後加上:

```ts
  /** False when the user cancels the system prompt; a rejected passkey or a network failure throws. */
  async signInWithPasskey(): Promise<boolean> {
    const options = await api.post<PasskeyRequestOptions>("/api/auth/passkey/options");
    const response = await getPasskey(options);
    if (!response) return false;
    const info = await api.post<AccountInfo>("/api/auth/passkey/verify", response);
    await settingsRepo.set(SETTING_KEYS.account, info);
    set(fromInfo(info));
    return true;
  },
```

Run: `npx vitest run src/sync/account.test.ts`
Expected: 全部 PASS。

- [ ] **Step 6: `PasskeyCard`**

Create `src/components/account/PasskeyCard.tsx`:

```tsx
import { KeyRound, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/data/api";
import { passkeyMeta } from "@/domain/sync/passkeyText";
import type { PasskeyInfo } from "@/domain/sync/types";
import { createPasskey, passkeySupported, type PasskeyCreationOptions } from "@/platform/passkey";

export function PasskeyCard() {
  const supported = passkeySupported();
  const [list, setList] = useState<PasskeyInfo[]>();
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<PasskeyInfo>();

  const load = useCallback(async () => {
    try {
      setList(await api.get<PasskeyInfo[]>("/api/passkeys"));
      setLoadError(false);
    } catch (err) {
      console.error(err);
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    if (supported) void load();
  }, [supported, load]);

  if (!supported) return null;

  async function register() {
    setBusy(true);
    try {
      const options = await api.post<PasskeyCreationOptions>("/api/passkeys/register/options");
      const response = await createPasskey(options);
      if (!response) return;
      await api.post("/api/passkeys/register/verify", response);
      toast.success("已註冊,下次可用 Face ID 登入");
      await load();
    } catch (err) {
      console.error(err);
      if (err instanceof ApiError && err.code === "passkey_limit") toast.error("最多 10 把,請先刪除不用的");
      else if (err instanceof Error && err.name === "InvalidStateError") toast.error("這台裝置已經註冊過了");
      else toast.error("註冊失敗,請再試一次");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!removing) return;
    try {
      await api.delete(`/api/passkeys/${encodeURIComponent(removing.id)}`);
      toast.success("已刪除");
      await load();
    } catch (err) {
      console.error(err);
      toast.error("刪除失敗,請檢查連線後再試");
    }
  }

  return (
    <section className="space-y-3 rounded-card bg-card p-4 shadow-card" aria-label="Face ID 與 Passkey">
      <h2 className="font-heading text-base">Face ID / Passkey</h2>
      {loadError && <p className="text-sm text-muted-foreground">需要連線才能管理 Passkey</p>}
      {list && list.length > 0 && (
        <ul className="divide-y divide-border">
          {list.map((p) => (
            <li key={p.id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{p.label}</p>
                <p className="text-xs text-muted-foreground">{passkeyMeta(p)}</p>
              </div>
              <Button variant="ghost" className="h-11 w-11 shrink-0 rounded-pill p-0 text-destructive" aria-label={`刪除 ${p.label} 的 Passkey`} onClick={() => setRemoving(p)}>
                <Trash2 size={18} aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button variant="outline" className="h-11 w-full rounded-pill" disabled={busy} onClick={register}>
        <KeyRound size={16} aria-hidden="true" />
        用 Face ID 登入這台裝置
      </Button>
      <ConfirmDialog
        open={removing !== undefined}
        onOpenChange={(o) => { if (!o) setRemoving(undefined); }}
        title="刪除這把 Passkey?"
        description="刪除後不能再用它登入;裝置上的 Passkey 要到系統的密碼設定裡另外移除。"
        confirmLabel="刪除"
        destructive
        onConfirm={remove}
      />
    </section>
  );
}
```

- [ ] **Step 7: 帳號頁接上登入鈕與 `PasskeyCard`**

`src/pages/more/AccountPage.tsx`:

import 改動:

```tsx
import { KeyRound, LogIn, LogOut, Trash2, Users } from "lucide-react";
```

```tsx
import { PasskeyCard } from "@/components/account/PasskeyCard";
```

(放在 `HouseholdNameForm` 的 import 之後)

```tsx
import { api, ApiError } from "@/data/api";
```

(取代原本的 `import { api } from "@/data/api";`)

```tsx
import { passkeySupported } from "@/platform/passkey";
```

(放在 `@/hooks/useAccount` 的 import 之後)

在 `signOut` 函式之後加上:

```tsx
  async function passkeySignIn() {
    try {
      await accountStore.signInWithPasskey();
    } catch (err) {
      console.error(err);
      toast.error(err instanceof ApiError && err.status === 429 ? "嘗試次數太多,請一分鐘後再試" : "Face ID 登入失敗,請改用 Google 登入");
    }
  }
```

`login=error` 那段提示之後加上:

```tsx
        {params.get("login") === "rate" && (
          <p role="alert" className="rounded-control bg-destructive/10 p-3 text-sm text-destructive">嘗試次數太多,請一分鐘後再試。</p>
        )}
```

`signedOut` 區塊內,「用 Google 登入」的 `</Button>` 之後、`<Link to="/more/privacy" ...>` 之前加上:

```tsx
              {passkeySupported() && (
                <Button variant="outline" className="h-12 w-full rounded-pill text-base" onClick={passkeySignIn}>
                  <KeyRound size={18} aria-hidden="true" />
                  用 Face ID / Passkey 登入
                </Button>
              )}
```

`noHousehold` 區塊:在「我有邀請連結」那張 `</Card>` 之後、登出那張 `<Card>` 之前加上:

```tsx
            <PasskeyCard />
```

`ready` 區塊:在 `<SyncStatusCard />` 之後加上:

```tsx
            <PasskeyCard />
```

- [ ] **Step 8: e2e**

`tests/e2e/account.spec.ts` 最後加上:

```ts
test("signed-out account page offers passkey sign-in only where WebAuthn exists, without horizontal scroll at 375px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/more/account");
  await expect(page.getByRole("button", { name: "用 Google 登入" })).toBeVisible();
  await expect(page.getByRole("button", { name: "用 Face ID / Passkey 登入" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await page.addInitScript(() => {
    Object.defineProperty(window, "PublicKeyCredential", { value: undefined, configurable: true });
  });
  await page.reload();
  await expect(page.getByRole("button", { name: "用 Google 登入" })).toBeVisible();
  await expect(page.getByRole("button", { name: "用 Face ID / Passkey 登入" })).toHaveCount(0);
});

test("a rate-limited sign-in shows the wait message", async ({ page }) => {
  await page.goto("/more/account?login=rate");
  await expect(page.getByRole("alert")).toContainText("嘗試次數太多");
});

test("signed-in account page lists passkeys with their last use", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const household = { id: "h1", name: "我們家", joinedAt: "2026-09-01T00:00:00.000Z", icsToken: "tok", photoBytesUsed: 0, photoQuotaBytes: 314_572_800 };
  await page.route("**/api/me", (route) => route.fulfill({ json: { user: { id: "u1", email: "me@example.com", displayName: "我", canCreateHousehold: true }, household } }));
  await page.route("**/api/sync/**", (route) => route.fulfill({ status: 503, json: { error: "retry" } }));
  await page.route("**/api/passkeys", (route) =>
    route.fulfill({
      json: [
        { id: "a", label: "iPhone", createdAt: "2026-10-05T04:00:00.000Z", lastUsedAt: "2026-10-12T04:00:00.000Z" },
        { id: "b", label: "Windows", createdAt: "2026-10-06T04:00:00.000Z" },
      ],
    }),
  );
  await page.goto("/more/account");
  const card = page.getByRole("region", { name: "Face ID 與 Passkey" });
  await expect(card.getByText("iPhone")).toBeVisible();
  await expect(card.getByText(/註冊 · 上次使用/)).toBeVisible();
  await expect(card.getByText(/註冊 · 尚未使用/)).toBeVisible();
  await expect(card.getByRole("button", { name: "刪除 Windows 的 Passkey" })).toBeVisible();
  await expect(card.getByRole("button", { name: "用 Face ID 登入這台裝置" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
});
```

- [ ] **Step 9: 跑全部檢查**

Run: `npm run typecheck`、`npm run test`、`npm run build`
Expected: 全部通過。

Run: `npm run test:e2e`
Expected: 全部 PASS(原有案例 + 新增 3 個)。

- [ ] **Step 10: Commit**

```
git add src/platform/passkey.ts src/platform/passkey.test.ts src/domain/sync/passkeyText.ts src/domain/sync/passkeyText.test.ts src/sync/account.ts src/sync/account.test.ts src/components/account/PasskeyCard.tsx src/pages/more/AccountPage.tsx tests/e2e/account.spec.ts
git commit -m "feat(client): passkey sign-in and the passkey card on the account page"
```

---

### Task 6: 實測關卡 G1 至 G5(部署;需要使用者)

這個 task 沒有程式碼。它決定 spec §8 的三個假設是否成立。**執行者(controller)自己做,不派給 subagent;需要使用者操作的步驟要停下來等。**

**Files:**
- Modify: `docs/superpowers/plans/2026-10-01-m3c-passkey-account.md`(只改最後的「執行紀錄」)

**Interfaces:**
- Consumes: Task 1 至 5 的全部成果,已 commit 在 `main`。
- Produces: 「執行紀錄」裡 G1 至 G5 的結果;Task 9 Step 1 依 G4、G5 的結果決定是否執行。

- [ ] **Step 1: 部署前確認**

Run: `git status --short`
Expected: 沒有未 commit 的變更。

Run: `npx wrangler deployments list`
Expected: 目前線上版本是 `9f312701`(回退目標)。記下實際看到的版本 id。

請使用者執行(需要互動輸入,值是使用者自己的 Gmail):

```
npx wrangler secret put ADMIN_EMAILS
```

- [ ] **Step 2: 部署(G1 的前半)**

請使用者執行:

```
npm run deploy
```

Expected: remote migration `0004_passkeys.sql` 套用成功;`wrangler deploy` 的輸出列出 `AUTH_LIMITER` 綁定並給出新的版本 id。

**G1 不通過的判定**:`wrangler deploy` 因 `ratelimits` 被拒(訊息提到 rate limit 綁定不可用或需要付費方案)。此時停止,走 Step 7。

- [ ] **Step 3: G1 後半,確認綁定真的在限流**

Run(PowerShell):

```powershell
1..25 | ForEach-Object { (Invoke-WebRequest -Method Post -Uri "https://pet-health.pet-health.workers.dev/api/auth/passkey/options" -SkipHttpErrorCheck).StatusCode } | Group-Object | Select-Object Name, Count
```

Expected: 約 20 個 `200` 與約 5 個 `429`(綁定是最終一致,數字可以差一兩個)。全部都是 `200` 表示綁定沒有作用,視為 G1 不通過。

等 60 秒後確認恢復:

```powershell
(Invoke-WebRequest -Uri "https://pet-health.pet-health.workers.dev/api/health").StatusCode
```

Expected: `200`。

- [ ] **Step 4: G2,桌面 Chrome 註冊與登入各 5 次**

Controller 在背景開:

```
npx wrangler tail --format json
```

請使用者在桌面 Chrome 開 `https://pet-health.pet-health.workers.dev/more/account`(已登入),做 5 輪:按「用 Face ID 登入這台裝置」註冊(Windows Hello 或瀏覽器的密碼管理員)→ 在清單刪掉它。然後留一把,登出,按「用 Face ID / Passkey 登入」再登出,做 5 次。

Expected: tail 裡 `/api/passkeys/register/verify` 與 `/api/auth/passkey/verify` 的每一筆 `outcome` 都是 `ok`,沒有 `exceededCpu`,沒有 exception;登入後帳號頁回到已登入狀態。

**G2 不通過的判定**:任何一筆 `outcome` 是 `exceededCpu`。此時停止,走 Step 7。

- [ ] **Step 5: G3、G4、G5,iPhone**

請使用者依序操作並回報每一步的結果(controller 同時看 tail):

1. **G3** iPhone Safari 分頁開帳號頁(已登入)→ 註冊 → 登出 → 「用 Face ID / Passkey 登入」。
2. **G5** 不要另外註冊,直接到主畫面 App:若已登入先登出 → 「用 Face ID / Passkey 登入」,看 Safari 註冊的那一把能不能用。
3. **G4** 在主畫面 App 內(已登入)→ 註冊一把新的 → 登出 → 用它登入。

Expected 與處理:

| 關卡 | 通過 | 不通過 |
|---|---|---|
| G3 | 繼續 | 停止,走 Step 7 |
| G4 | Task 9 Step 1 的 G4 部分跳過 | Task 9 Step 1 的 G4 部分要做 |
| G5 | Task 9 Step 1 的 G5 部分跳過 | Task 9 Step 1 的 G5 部分要做 |

- [ ] **Step 6: 寫進執行紀錄並 commit**

在本檔最後的「執行紀錄」加上一段(填入實際結果,不留空):

```markdown
### 實測關卡(<日期>,版本 <部署出的版本 id>)

- G1 `ratelimits` 綁定:<通過 / 不通過>;25 次請求得到 <n> 個 200、<m> 個 429。
- G2 CPU 上限:<通過 / 不通過>;tail 共 <n> 筆 verify,outcome 全為 ok。
- G3 iPhone Safari:<通過 / 不通過>。
- G4 iPhone 主畫面 App 內註冊與登入:<通過 / 不通過>。
- G5 Safari 註冊的 Passkey 在主畫面可用:<通過 / 不通過>。
- Task 9 Step 1 要做的部分:<無 / G4 / G5 / G4 與 G5>。
```

```
git add docs/superpowers/plans/2026-10-01-m3c-passkey-account.md
git commit -m "docs: M3-C gate results"
```

- [ ] **Step 7:(只在 G1、G2 或 G3 不通過時)停止並重新規劃**

不要自行改用退路。回報使用者:哪一關不通過、看到的確切錯誤訊息或 tail 內容。然後依 spec §8:把退路(G1 → D1 計數表;G2 → 自寫 WebCrypto ES256 驗證)補進 spec,經使用者確認後另寫補充 task。線上若有問題,回退指令是 `npx wrangler rollback <Step 1 記下的版本 id>`(migration 0004 只新增表,不需要動 D1)。

---

### Task 7: 登出所有裝置、刪除帳號與共用的 `householdTeardown`

**Files:**
- Modify: `worker/households/model.ts`
- Modify: `worker/households/routes.ts`
- Create: `worker/auth/account.ts`
- Modify: `worker/app.ts`
- Test: `worker/test/account.test.ts`

**Interfaces:**
- Consumes: `requireSession`、`clearSessionCookie`(既有);D1 表 `passkeys`、`webauthn_challenges`(Task 1)。
- Produces:
  - `SOLE_MEMBER: string`(SQL 片段,binds:`householdId`, `userId`)與 `householdTeardown(db: D1Database, householdId: string, userId: string, now: string): D1PreparedStatement[]`(`worker/households/model.ts`;最後一個語句是刪 `households` 列)。
  - `logoutAll(c: Context<AppEnv>): Promise<Response>`、`deleteAccount(c: Context<AppEnv>): Promise<Response>`(`worker/auth/account.ts`)。
  - 端點 `POST /api/auth/logout-all`(204)、`DELETE /api/me`(204),都需要 session。

- [ ] **Step 1: 寫失敗測試**

Create `worker/test/account.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSession } from "../auth/session";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const JSON_H = { "content-type": "application/json" };

describe("account: sign out everywhere and delete", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv();
  });
  afterAll(() => t.dispose());

  const count = async (sql: string, ...binds: unknown[]) => (await t.db.prepare(`SELECT count(*) AS n FROM ${sql}`).bind(...binds).first<{ n: number }>())!.n;
  const me = (headers: { Cookie: string }) => t.app.request("/api/me", { headers }, t.env);
  const passkey = (user: string) => t.db.prepare("INSERT INTO passkeys (credential_id, user_id, public_key, counter, label, created_at) VALUES (?, ?, 'k', 0, 'Mac', '2026-10-01T00:00:00.000Z')").bind(`pk-${user}`, user).run();

  /** Seeds a user who creates a household, then fills it with one row of every kind. */
  async function householdOf(user: string): Promise<{ headers: { Cookie: string }; hid: string }> {
    await seedUser(t.db, { id: user });
    const headers = await signedInHeaders(t.db, user);
    const res = await t.app.request("/api/households", { method: "POST", headers: { ...headers, ...JSON_H }, body: JSON.stringify({ name: user }) }, t.env);
    const hid = ((await res.json()) as { household: { id: string } }).household.id;
    await t.db.batch([
      t.db.prepare("INSERT INTO sync_rows (household_id, table_name, id, rev, updated_at, data) VALUES (?, 'pets', 'p1', 1, '2026-09-01T00:00:00.000Z', '{}')").bind(hid),
      t.db.prepare("INSERT INTO sync_unique (household_id, key, table_name, id) VALUES (?, 'k', 'records', 'r1')").bind(hid),
      t.db.prepare("INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at) VALUES (?, 'ph1', 1, 1, 1, 'x', 'x')").bind(hid),
      t.db.prepare("INSERT INTO invites (token, household_id, created_by, expires_at) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z')").bind(`join-${user}`, hid, user),
      t.db.prepare("INSERT INTO invites (token, household_id, created_by, expires_at) VALUES (?, NULL, ?, '2099-01-01T00:00:00.000Z')").bind(`new-${user}`, user),
    ]);
    return { headers, hid };
  }

  it("both account routes need a session", async () => {
    expect((await t.app.request("/api/auth/logout-all", { method: "POST" }, t.env)).status).toBe(401);
    expect((await t.app.request("/api/me", { method: "DELETE" }, t.env)).status).toBe(401);
  });

  it("logout-all ends every session of this user, clears the cookie and leaves passkeys and other users alone", async () => {
    await seedUser(t.db, { id: "amy" });
    await seedUser(t.db, { id: "bob" });
    await passkey("amy");
    const phone = { Cookie: `session=${await createSession(t.db, "amy")}` };
    const desktop = { Cookie: `session=${await createSession(t.db, "amy")}` };
    const bob = await signedInHeaders(t.db, "bob");
    const res = await t.app.request("/api/auth/logout-all", { method: "POST", headers: desktop }, t.env);
    expect(res.status).toBe(204);
    expect(res.headers.get("set-cookie")).toMatch(/session=;.*Max-Age=0/);
    expect((await me(phone)).status).toBe(401);
    expect((await me(desktop)).status).toBe(401);
    expect((await me(bob)).status).toBe(200);
    expect(await count("passkeys WHERE user_id = 'amy'")).toBe(1);
  });

  it("deletes a user without a household together with passkeys, sessions and challenges", async () => {
    await seedUser(t.db, { id: "carl" });
    await passkey("carl");
    await t.db.prepare("INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES ('ch-carl', 'c', 'carl', '2099-01-01T00:00:00.000Z')").run();
    const other = { Cookie: `session=${await createSession(t.db, "carl")}` };
    const carl = await signedInHeaders(t.db, "carl");
    const res = await t.app.request("/api/me", { method: "DELETE", headers: carl }, t.env);
    expect(res.status).toBe(204);
    expect(res.headers.get("set-cookie")).toMatch(/session=;.*Max-Age=0/);
    for (const where of ["users WHERE id = 'carl'", "users WHERE google_sub = 'sub-carl'", "passkeys WHERE user_id = 'carl'", "sessions WHERE user_id = 'carl'", "webauthn_challenges WHERE user_id = 'carl'"]) {
      expect(await count(where), where).toBe(0);
    }
    expect((await me(other)).status).toBe(401);
    expect(await count("users WHERE id = 'bob'")).toBe(1);
  });

  it("the last member's account takes the household, its rows and invites, and marks its photos", async () => {
    const dana = await householdOf("dana");
    const erin = await householdOf("erin");
    expect((await t.app.request("/api/me", { method: "DELETE", headers: dana.headers }, t.env)).status).toBe(204);
    for (const where of ["households WHERE id = ?", "sync_rows WHERE household_id = ?", "sync_unique WHERE household_id = ?", "invites WHERE household_id = ?"]) {
      expect(await count(where, dana.hid), where).toBe(0);
    }
    expect(await count("invites WHERE created_by = 'dana'")).toBe(0);
    expect(await count("users WHERE id = 'dana'")).toBe(0);
    expect(await count("photos WHERE household_id = ? AND deleted_at IS NOT NULL", dana.hid)).toBe(1);

    // Another household is untouched.
    for (const where of ["households WHERE id = ?", "sync_rows WHERE household_id = ?", "sync_unique WHERE household_id = ?", "photos WHERE household_id = ? AND deleted_at IS NULL"]) {
      expect(await count(where, erin.hid), where).toBe(1);
    }
    expect(await count("invites WHERE created_by = 'erin'")).toBe(2);
    expect((await me(erin.headers)).status).toBe(200);
  });

  it("with other members left, only the user and the user's own invites go", async () => {
    const fay = await householdOf("fay");
    await seedUser(t.db, { id: "gus", householdId: fay.hid });
    const gus = await signedInHeaders(t.db, "gus");
    await t.db.prepare("INSERT INTO invites (token, household_id, created_by, expires_at) VALUES ('join-gus', ?, 'gus', '2099-01-01T00:00:00.000Z')").bind(fay.hid).run();

    expect((await t.app.request("/api/me", { method: "DELETE", headers: fay.headers }, t.env)).status).toBe(204);
    expect(await count("users WHERE id = 'fay'")).toBe(0);
    for (const where of ["households WHERE id = ?", "sync_rows WHERE household_id = ?", "sync_unique WHERE household_id = ?", "photos WHERE household_id = ? AND deleted_at IS NULL"]) {
      expect(await count(where, fay.hid), where).toBe(1);
    }
    const { results } = await t.db.prepare("SELECT token FROM invites WHERE household_id = ? OR created_by = 'fay'").bind(fay.hid).all<{ token: string }>();
    expect(results.map((r) => r.token)).toEqual(["join-gus"]);
    const account = (await (await me(gus)).json()) as { household: { id: string } };
    expect(account.household.id).toBe(fay.hid);
    const members = (await (await t.app.request("/api/households/members", { headers: gus }, t.env)).json()) as { id: string }[];
    expect(members.map((m) => m.id)).toEqual(["gus"]);
  });

  it("DELETE /api/households keeps its behaviour on the shared statements", async () => {
    const hal = await householdOf("hal");
    await seedUser(t.db, { id: "ivy", householdId: hal.hid });
    const refused = await t.app.request("/api/households", { method: "DELETE", headers: hal.headers }, t.env);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "not_last_member" });
    expect(await count("sync_rows WHERE household_id = ?", hal.hid)).toBe(1);

    await t.db.prepare("UPDATE users SET household_id = NULL, joined_at = NULL WHERE id = 'ivy'").run();
    expect((await t.app.request("/api/households", { method: "DELETE", headers: hal.headers }, t.env)).status).toBe(204);
    expect(await count("households WHERE id = ?", hal.hid)).toBe(0);
    expect(await count("sync_rows WHERE household_id = ?", hal.hid)).toBe(0);
    expect(await count("photos WHERE household_id = ? AND deleted_at IS NOT NULL", hal.hid)).toBe(1);
    expect(await count("invites WHERE created_by = 'hal'")).toBe(0);
    const account = (await (await me(hal.headers)).json()) as { household: unknown };
    expect(account.household).toBeNull();
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run worker/test/account.test.ts`
Expected: 前五個案例 FAIL(`/api/auth/logout-all` 與 `DELETE /api/me` 回 404);最後一個 PASS(既有行為)。

- [ ] **Step 3: `householdTeardown`**

`worker/households/model.ts` 最後加上:

```ts
/** True while `userId` is the only member left. Binds: household id, user id. */
export const SOLE_MEMBER = "NOT EXISTS (SELECT 1 FROM users WHERE household_id = ? AND id <> ?)";

/**
 * The statements that remove a household's server data, for one batch. Each takes effect only while
 * `userId` is its sole member, so someone joining between the caller's check and the batch keeps the
 * household intact. Photos are only marked; the daily sweep deletes the KV values. The last statement
 * deletes the household row: its `changes` tells whether the teardown happened.
 */
export function householdTeardown(db: D1Database, householdId: string, userId: string, now: string): D1PreparedStatement[] {
  return [
    db.prepare(`UPDATE photos SET deleted_at = ? WHERE household_id = ? AND ${SOLE_MEMBER}`).bind(now, householdId, householdId, userId),
    db.prepare(`DELETE FROM sync_rows WHERE household_id = ? AND ${SOLE_MEMBER}`).bind(householdId, householdId, userId),
    db.prepare(`DELETE FROM sync_unique WHERE household_id = ? AND ${SOLE_MEMBER}`).bind(householdId, householdId, userId),
    db.prepare(`DELETE FROM invites WHERE (household_id = ? OR (household_id IS NULL AND created_by = ?)) AND ${SOLE_MEMBER}`).bind(householdId, userId, householdId, userId),
    db.prepare(`DELETE FROM households WHERE id = ? AND ${SOLE_MEMBER}`).bind(householdId, householdId, userId),
  ];
}
```

- [ ] **Step 4: `DELETE /api/households` 改用共用語句**

`worker/households/routes.ts`:

import 改成:

```ts
import { cleanName, createHousehold, householdTeardown, SOLE_MEMBER } from "./model";
```

`householdRoutes.delete("/", ...)` 整段改成:

```ts
householdRoutes.delete("/", requireHousehold, async (c) => {
  const user = c.get("user");
  const hid = user.householdId!;
  if ((await memberCount(c.env.DB, hid)) > 1) return c.json({ error: "not_last_member" }, 409);
  const teardown = householdTeardown(c.env.DB, hid, user.id, nowIso());
  const results = await c.env.DB.batch([
    ...teardown,
    c.env.DB.prepare(`UPDATE users SET household_id = NULL, joined_at = NULL WHERE household_id = ? AND ${SOLE_MEMBER}`).bind(hid, hid, user.id),
  ]);
  // Someone joined between the count and the batch: every statement was a no-op.
  if (results[teardown.length - 1].meta.changes === 0) return c.json({ error: "not_last_member" }, 409);
  return c.body(null, 204);
});
```

Run: `npx vitest run worker/test/households.test.ts`
Expected: 既有案例全部 PASS。

- [ ] **Step 5: 帳號路由**

Create `worker/auth/account.ts`:

```ts
import type { Context } from "hono";
import type { AppEnv } from "../env";
import { householdTeardown } from "../households/model";
import { nowIso } from "../lib/ids";
import { clearSessionCookie } from "./session";

/** Every device, this one included. Passkeys stay: they are how the user signs back in. */
export async function logoutAll(c: Context<AppEnv>): Promise<Response> {
  await c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(c.get("user").id).run();
  clearSessionCookie(c);
  return c.body(null, 204);
}

/**
 * One batch: the household goes too when this user is its last member (the teardown statements are
 * no-ops otherwise), then everything that belongs to the user. Signing in with the same Google
 * account afterwards creates a new user.
 */
export async function deleteAccount(c: Context<AppEnv>): Promise<Response> {
  const user = c.get("user");
  const db = c.env.DB;
  await db.batch([
    ...(user.householdId ? householdTeardown(db, user.householdId, user.id, nowIso()) : []),
    db.prepare("DELETE FROM passkeys WHERE user_id = ?").bind(user.id),
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id),
    db.prepare("DELETE FROM webauthn_challenges WHERE user_id = ?").bind(user.id),
    db.prepare("DELETE FROM invites WHERE created_by = ?").bind(user.id),
    db.prepare("DELETE FROM users WHERE id = ?").bind(user.id),
  ]);
  clearSessionCookie(c);
  return c.body(null, 204);
}
```

`worker/app.ts`:

import 區加一行(放在 `./auth/google` 之前):

```ts
import { deleteAccount, logoutAll } from "./auth/account";
```

在 `app.get("/api/me", ...)` 之後加上:

```ts
  app.delete("/api/me", requireSession, deleteAccount);
```

在 `app.post("/api/auth/logout", ...)` 整段之後加上:

```ts
  app.post("/api/auth/logout-all", requireSession, logoutAll);
```

- [ ] **Step 6: 跑測試確認通過**

Run: `npx vitest run worker/test/account.test.ts worker/test/households.test.ts worker/test/session.test.ts`
Expected: 全部 PASS(`account.test.ts` 6 個案例)。

- [ ] **Step 7: 跑全部檢查**

Run: `npm run typecheck`、`npm run test`、`npm run build`
Expected: 全部通過。

- [ ] **Step 8: Commit**

```
git add worker/households/model.ts worker/households/routes.ts worker/auth/account.ts worker/app.ts worker/test/account.test.ts
git commit -m "feat(worker): sign out everywhere and delete the account, sharing the household teardown"
```

---

### Task 8: 建家庭政策(邀請 + `ADMIN_EMAILS`)

**Files:**
- Modify: `worker/auth/session.ts`
- Modify: `worker/app.ts`
- Modify: `worker/households/routes.ts`
- Modify: `worker/households/invites.ts`
- Modify: `worker/auth/passkey.ts`
- Modify: `worker/test/households.test.ts`
- Modify: `worker/test/session.test.ts`

**Interfaces:**
- Consumes: `Env.ADMIN_EMAILS`、`AccountUser.canCreateHousehold`、harness 預設 `ADMIN_EMAILS: "*"`(Task 1)。
- Produces:
  - `canCreateHousehold(env: Pick<Env, "ADMIN_EMAILS">, email: string): boolean`(`worker/auth/session.ts`)。
  - `loadAccount(env: Pick<Env, "DB" | "ADMIN_EMAILS">, user: SessionUser): Promise<AccountInfo>`:**第一個參數從 `db` 改成 `env`**;回傳的 `user` 一律帶 `canCreateHousehold`。
  - `POST /api/households`:不在名單內回 403 `{ error: "invite_required" }`。

- [ ] **Step 1: 寫失敗測試**

`worker/test/households.test.ts` 檔案最後(既有 `describe` 之外)加上:

```ts
describe("household creation policy", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "boss", email: "Boss@Example.com" });
    for (const id of ["g1", "g2", "g3", "g4"]) await seedUser(t.db, { id });
  });
  afterAll(() => t.dispose());

  const headers = (id: string) => signedInHeaders(t.db, id);
  const create = async (id: string) => t.app.request("/api/households", { method: "POST", headers: { ...(await headers(id)), "content-type": "application/json" }, body: JSON.stringify({ name: "家" }) }, t.env);
  const mayCreate = async (id: string) => ((await (await t.app.request("/api/me", { headers: await headers(id) }, t.env)).json()) as { user: { canCreateHousehold: boolean } }).user.canCreateHousehold;

  it("refuses a signed-in user who is not on the list and says so in /api/me", async () => {
    t.env.ADMIN_EMAILS = "boss@example.com";
    expect(await mayCreate("g1")).toBe(false);
    const res = await create("g1");
    expect(res.status).toBe(403);
    expect(await json(res)).toEqual({ error: "invite_required" });
  });

  it("nobody may create while the list is unset, empty or only separators", async () => {
    for (const value of [undefined, "", " , ,"]) {
      t.env.ADMIN_EMAILS = value;
      expect(await mayCreate("g1")).toBe(false);
      expect((await create("g1")).status).toBe(403);
    }
  });

  it("a wildcard mixed with addresses is not a wildcard", async () => {
    t.env.ADMIN_EMAILS = "*,boss@example.com";
    expect(await mayCreate("g1")).toBe(false);
    expect((await create("g1")).status).toBe(403);
  });

  it("matches the list ignoring case, blanks and empty entries", async () => {
    t.env.ADMIN_EMAILS = " someone@example.com, ,BOSS@example.COM ,";
    expect(await mayCreate("boss")).toBe(true);
    expect((await create("boss")).status).toBe(201);
  });

  it("already being in a household still answers 409 first", async () => {
    t.env.ADMIN_EMAILS = "";
    const res = await create("boss");
    expect(res.status).toBe(409);
    expect(await json(res)).toEqual({ error: "already_in_household" });
  });

  it("a new-household invite lets a user who is not on the list create one", async () => {
    t.env.ADMIN_EMAILS = "boss@example.com";
    const invite = await t.app.request("/api/households/invites", { method: "POST", headers: { ...(await headers("boss")), "content-type": "application/json" }, body: JSON.stringify({ mode: "new" }) }, t.env);
    const { token } = (await invite.json()) as { token: string };
    const res = await t.app.request(`/api/invites/${token}/accept`, { method: "POST", headers: { ...(await headers("g2")), "content-type": "application/json" }, body: JSON.stringify({ name: "朋友家" }) }, t.env);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { household: { name: string } }).household.name).toBe("朋友家");
  });

  it("a lone asterisk opens creation to everyone", async () => {
    t.env.ADMIN_EMAILS = " * ";
    expect(await mayCreate("g3")).toBe(true);
    expect((await create("g3")).status).toBe(201);
  });
});
```

`worker/test/session.test.ts`:「accepts the cookie and the Bearer header alike」裡的斷言改成(harness 預設 `ADMIN_EMAILS` 是 `*`):

```ts
    expect(await viaCookie.json()).toEqual({ user: { id: "u1", email: "a@example.com", displayName: "Amy", canCreateHousehold: true }, household: null });
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run worker/test/households.test.ts worker/test/session.test.ts`
Expected: 新 `describe` 的 7 個案例與 `session.test.ts` 改過的斷言全部 FAIL(`canCreateHousehold` 是 undefined、建立一律 201)。

- [ ] **Step 3: 實作**

`worker/auth/session.ts`:

`../env` 的 import 改成:

```ts
import type { AppEnv, Env } from "../env";
```

在 `requireHousehold` 之後、`loadAccount` 之前加上:

```ts
/**
 * Who may create a household without an invite: the addresses in ADMIN_EMAILS, or everyone when the
 * whole value is "*". Unset means nobody; an invite is then the only way in.
 */
export function canCreateHousehold(env: Pick<Env, "ADMIN_EMAILS">, email: string): boolean {
  const raw = (env.ADMIN_EMAILS ?? "").trim();
  if (raw === "*") return true;
  const allowed = raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return allowed.includes(email.trim().toLowerCase());
}
```

`loadAccount` 整段改成:

```ts
export async function loadAccount(env: Pick<Env, "DB" | "ADMIN_EMAILS">, user: SessionUser): Promise<AccountInfo> {
  const db = env.DB;
  const base = { user: { id: user.id, email: user.email, displayName: user.displayName, canCreateHousehold: canCreateHousehold(env, user.email) } };
  if (!user.householdId || !user.joinedAt) return { ...base, household: null };
  const h = await db.prepare("SELECT id, name, ics_token FROM households WHERE id = ?").bind(user.householdId).first<{ id: string; name: string; ics_token: string }>();
  if (!h) return { ...base, household: null };
  return {
    ...base,
    household: { id: h.id, name: h.name, joinedAt: user.joinedAt, icsToken: h.ics_token, photoBytesUsed: await photoBytesUsed(db, h.id), photoQuotaBytes: PHOTO_QUOTA_BYTES },
  };
}
```

三個呼叫端把第一個參數從 DB 改成 env:

`worker/app.ts`:

```ts
  app.get("/api/me", requireSession, async (c) => c.json(await loadAccount(c.env, c.get("user"))));
```

`worker/households/invites.ts`(`accept` 最後):

```ts
  const { household } = await loadAccount(c.env, { ...user, householdId, joinedAt: now });
```

`worker/auth/passkey.ts`(`/verify` 最後一行):

```ts
  return c.json(await loadAccount(c.env, { id: row.id, email: row.email, displayName: row.display_name, householdId: row.household_id, joinedAt: row.joined_at, sessionId }));
```

`worker/households/routes.ts`:

`../auth/session` 的 import 改成:

```ts
import { canCreateHousehold, requireHousehold, requireSession } from "../auth/session";
```

`householdRoutes.post("/", ...)` 內,`already_in_household` 那一行之後加上:

```ts
  if (!canCreateHousehold(c.env, user.email)) return c.json({ error: "invite_required" }, 403);
```

- [ ] **Step 4: 跑測試確認通過**

Run: `npx vitest run worker`
Expected: Worker 測試全部 PASS(政策 7 個案例;其餘測試檔靠 harness 的 `*` 維持原行為)。

- [ ] **Step 5: 跑全部檢查**

Run: `npm run typecheck`、`npm run test`、`npm run build`
Expected: 全部通過。`npm run typecheck` 若在別處報 `loadAccount` 的參數型別錯誤,表示還有呼叫端沒改:`grep -rn "loadAccount(" worker` 應只剩上面三處加定義。

- [ ] **Step 6: Commit**

```
git add worker/auth/session.ts worker/app.ts worker/households/routes.ts worker/households/invites.ts worker/auth/passkey.ts worker/test/households.test.ts worker/test/session.test.ts
git commit -m "feat(worker): only listed admins create a household without an invite"
```

---

### Task 9: 完整帳號 UI:登出所有裝置、刪除帳號、建家庭政策、隱私頁

**Files:**
- Modify: `src/sync/account.ts`
- Modify: `src/sync/account.test.ts`
- Create: `src/components/account/DeleteAccountDialog.tsx`
- Modify: `src/pages/more/AccountPage.tsx`
- Modify: `src/pages/more/PrivacyPage.tsx`
- Modify: `tests/e2e/account.spec.ts`
- (只在關卡 G4 / G5 不通過時)Modify: `src/platform/passkey.ts`、`src/platform/passkey.test.ts`、`src/components/account/PasskeyCard.tsx`

**Interfaces:**
- Consumes: 端點 `POST /api/auth/logout-all`、`DELETE /api/me`(Task 7);`/api/me` 的 `user.canCreateHousehold`、403 `invite_required`(Task 8);`GET /api/households/members`(既有,回成員陣列);`PasskeyCard`、`passkeySupported`(Task 5);`isIos`、`isStandalone`(`src/platform/standalone.ts`,既有)。
- Produces:
  - `accountStore.signOutAll(): Promise<void>`、`accountStore.deleteAccount(): Promise<void>`。
  - `<DeleteAccountDialog open onOpenChange />`。

- [ ] **Step 1:(依 Task 6 執行紀錄)G4 / G5 不通過時的調整**

先讀本檔最後「執行紀錄」的「Task 9 Step 1 要做的部分」。寫「無」就跳過整個 Step 1。

**G4 不通過**(iOS 主畫面 App 內 WebAuthn 不能用):

`src/platform/passkey.test.ts` 加一個案例:

```ts
  it("is off inside the iOS Home Screen app, where WebAuthn does not work", () => {
    vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)", maxTouchPoints: 5, platform: "iPhone", standalone: true });
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    expect(passkeySupported()).toBe(false);
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)", maxTouchPoints: 5, platform: "iPhone", standalone: false });
    expect(passkeySupported()).toBe(true);
  });
```

Run: `npx vitest run src/platform/passkey.test.ts`,Expected: 新案例 FAIL。

`src/platform/passkey.ts`:加 import 並把 `passkeySupported` 改成:

```ts
import { isIos, isStandalone } from "./standalone";
```

```ts
export function passkeySupported(): boolean {
  if (typeof window === "undefined" || typeof window.PublicKeyCredential !== "function") return false;
  // Gate G4 of the M3-C plan: WebAuthn does not work inside the iOS Home Screen web app.
  return !(isIos() && isStandalone());
}
```

Run: `npx vitest run src/platform/passkey.test.ts`,Expected: 全部 PASS。

並在本 task Step 5 改 `AccountPage.tsx` 時,於 `signedOut` 區塊「用 Google 登入」按鈕之後多加(需 `import { isIos, isStandalone } from "@/platform/standalone";`):

```tsx
              {isIos() && isStandalone() && <p className="text-center text-xs text-muted-foreground">Face ID 登入請在 Safari 使用。</p>}
```

**G5 不通過**(Safari 與主畫面的 Passkey 不互通):

`src/components/account/PasskeyCard.tsx`,在 `<h2>` 之後加一行:

```tsx
      <p className="text-xs text-muted-foreground">Safari 與主畫面要各自註冊。</p>
```

- [ ] **Step 2: `signOutAll` / `deleteAccount` 的失敗測試**

`src/sync/account.test.ts`,在 `describe("signInWithPasskey", ...)` 之後(仍在最外層 `describe` 內)加上:

```ts
  it("signOutAll posts to logout-all and ends up signed out with the cache cleared", async () => {
    const fetchMock = vi.fn(async (url: string) => (url === "/api/auth/logout-all" ? new Response(null, { status: 204 }) : json(ready)));
    vi.stubGlobal("fetch", fetchMock);
    await accountStore.refresh();
    await accountStore.signOutAll();
    expect(accountStore.get().status).toBe("signedOut");
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => url === "/api/auth/logout-all")).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("deleteAccount sends DELETE /api/me and ends up signed out without the expiry toast", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => (url === "/api/me" && init?.method === "DELETE" ? new Response(null, { status: 204 }) : json(ready)));
    vi.stubGlobal("fetch", fetchMock);
    cleanup = accountStore.init();
    await vi.waitFor(() => expect(accountStore.get().status).toBe("ready"));
    await accountStore.deleteAccount();
    expect(accountStore.get().status).toBe("signedOut");
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("deleteAccount does not report success when the session had already expired", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(ready)));
    cleanup = accountStore.init();
    await vi.waitFor(() => expect(accountStore.get().status).toBe("ready"));
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "unauthorized" }, 401)));
    await expect(accountStore.deleteAccount()).rejects.toMatchObject({ status: 401 });
    expect(accountStore.get().status).toBe("signedOut");
  });

  it("deleteAccount keeps the account when the request fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(ready)));
    await accountStore.refresh();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    await expect(accountStore.deleteAccount()).rejects.toBeInstanceOf(NetworkError);
    expect(accountStore.get().status).toBe("ready");
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toEqual(ready);
  });
```

Run: `npx vitest run src/sync/account.test.ts`
Expected: 新增 4 個案例 FAIL(方法不存在)。

- [ ] **Step 3: 實作 store 動作**

`src/sync/account.ts`:

在 `useCache` 函式之後加上:

```ts
/** Ends the session through `call`; an already-expired session (401) counts as signed out. */
async function endSession(call: () => Promise<unknown>): Promise<void> {
  signingOut = true;
  try {
    await call();
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) throw err;
  } finally {
    signingOut = false;
  }
  await settingsRepo.remove(SETTING_KEYS.account);
  set({ status: "signedOut" });
}
```

`signOut` 整段改成,並在其後加兩個動作:

```ts
  async signOut(): Promise<void> {
    await endSession(() => api.post("/api/auth/logout"));
  },

  /** Every device, this one included. Local data stays. */
  async signOutAll(): Promise<void> {
    await endSession(() => api.post("/api/auth/logout-all"));
  },

  /**
   * Deletes the server account; local data stays. Unlike signing out, a 401 is a failure: nothing
   * was deleted, so it is thrown (the store is already signedOut through the 401 handler).
   */
  async deleteAccount(): Promise<void> {
    signingOut = true; // other requests may 401 while the account disappears; that is not an expiry
    try {
      await api.delete("/api/me");
    } finally {
      signingOut = false;
    }
    await settingsRepo.remove(SETTING_KEYS.account);
    set({ status: "signedOut" });
  },
```

Run: `npx vitest run src/sync/account.test.ts`
Expected: 全部 PASS(含既有的 signOut 案例)。

- [ ] **Step 4: `DeleteAccountDialog`**

Create `src/components/account/DeleteAccountDialog.tsx`:

```tsx
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, ApiError } from "@/data/api";
import { useAccount } from "@/hooks/useAccount";
import { accountStore } from "@/sync/account";

const CONFIRM_WORD = "刪除";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DeleteAccountDialog({ open, onOpenChange }: Props) {
  const account = useAccount();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [memberCount, setMemberCount] = useState<number>();
  const [loadError, setLoadError] = useState(false);
  const inHousehold = account.status === "ready";

  // What happens to the household depends on who else is in it, so ask each time the dialog opens.
  useEffect(() => {
    if (!open || !inHousehold) return;
    let stale = false;
    setMemberCount(undefined);
    setLoadError(false);
    api
      .get<unknown[]>("/api/households/members")
      .then((members) => {
        if (!stale) setMemberCount(members.length);
      })
      .catch((err) => {
        console.error(err);
        if (!stale) setLoadError(true);
      });
    return () => {
      stale = true;
    };
  }, [open, inHousehold]);

  function close() {
    setText("");
    onOpenChange(false);
  }

  async function confirm() {
    setBusy(true);
    try {
      await accountStore.deleteAccount();
      close();
      toast.success("帳號已刪除,資料仍在這台手機上");
    } catch (err) {
      console.error(err);
      if (err instanceof ApiError && err.status === 401) {
        close();
        toast.error("登入已過期,請重新登入後再刪除");
      } else {
        toast.error("刪除失敗,請檢查連線後再試");
      }
    } finally {
      setBusy(false);
    }
  }

  let detail: string;
  if (account.status !== "ready") detail = "帳號會從伺服器刪除。";
  else if (memberCount === undefined) detail = loadError ? "需要連線才能刪除帳號。" : "讀取中…";
  else if (memberCount > 1) detail = `你會離開「${account.household.name}」,家庭的資料留給其他成員。`;
  else detail = "你是最後一名成員,雲端上的家庭資料與照片會一起刪除,家人的行事曆訂閱也會失效,無法復原。建議先匯出備份。";

  const known = !inHousehold || memberCount !== undefined;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) setText(""); onOpenChange(o); }}>
      <DialogContent className="rounded-card border border-border shadow-card">
        <DialogHeader>
          <DialogTitle className="font-heading">刪除帳號?</DialogTitle>
          <DialogDescription>{detail} 這台手機上的資料會保留。</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="delete-account-confirm" className="text-sm">輸入「{CONFIRM_WORD}」以確認</Label>
          <Input id="delete-account-confirm" className="h-12" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <DialogFooter className="flex-row justify-end gap-2">
          <Button variant="ghost" className="h-11 rounded-pill px-5" onClick={close}>取消</Button>
          <Button variant="destructive" className="h-11 rounded-pill px-5 font-semibold" disabled={!known || busy || text.trim() !== CONFIRM_WORD} onClick={confirm}>刪除帳號</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 5: 帳號頁**

`src/pages/more/AccountPage.tsx`:

import 改動:

```tsx
import { KeyRound, LogIn, LogOut, MonitorOff, Trash2, UserX, Users } from "lucide-react";
```

```tsx
import { DeleteAccountDialog } from "@/components/account/DeleteAccountDialog";
```

(放在 `ConfirmDialog` 的 import 之後)

state:在 `const [signOutOpen, setSignOutOpen] = useState(false);` 之後加上:

```tsx
  const [signOutAllOpen, setSignOutAllOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
```

`createHousehold` 的 `catch` 區塊改成:

```tsx
    } catch (err) {
      console.error(err);
      toast.error(err instanceof ApiError && err.code === "invite_required" ? "需要家人或朋友的邀請連結才能建立家庭" : "建立失敗,請再試一次");
    }
```

在 `signOut` 函式之後加上:

```tsx
  async function signOutAll() {
    try {
      await accountStore.signOutAll();
      toast.success("已登出所有裝置,資料仍在這台手機上");
    } catch (err) {
      console.error(err);
      toast.error("登出失敗,請檢查連線後再試");
    }
  }
```

在 `wipeButton` 之後加上兩個共用按鈕:

```tsx
  const signOutAllButton = (
    <Button variant="ghost" className="h-11 w-full rounded-pill" onClick={() => setSignOutAllOpen(true)}>
      <MonitorOff size={16} aria-hidden="true" />
      登出所有裝置
    </Button>
  );

  const deleteAccountCard = (
    <Card>
      <Button variant="ghost" className="h-11 w-full rounded-pill text-destructive" onClick={() => setDeleteOpen(true)}>
        <UserX size={16} aria-hidden="true" />
        刪除帳號
      </Button>
    </Card>
  );
```

`noHousehold` 區塊的第一張卡(「建立我的家庭」)整張改成:

```tsx
            <Card>
              <h2 className="font-heading text-base">建立我的家庭</h2>
              {account.user.canCreateHousehold === false ? (
                <p className="text-sm text-muted-foreground">已登入 {account.user.email}。需要家人或朋友的邀請連結才能建立家庭。</p>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">已登入 {account.user.email}。建立家庭後,這台手機的資料會上傳並開始同步。</p>
                  <HouseholdNameForm submitLabel="建立家庭" onSubmit={createHousehold} />
                </>
              )}
            </Card>
```

`noHousehold` 區塊的登出卡改成,並在其後加刪除帳號卡:

```tsx
            <Card>
              <Button variant="ghost" className="h-11 w-full rounded-pill" onClick={() => setSignOutOpen(true)}>
                <LogOut size={16} aria-hidden="true" />
                登出
              </Button>
              {signOutAllButton}
            </Card>
            {deleteAccountCard}
```

`ready` 區塊的最後一張卡改成,並在其後加刪除帳號卡:

```tsx
            <Card>
              <Button variant="ghost" className="h-11 w-full rounded-pill" onClick={() => setSignOutOpen(true)}>
                <LogOut size={16} aria-hidden="true" />
                登出這台裝置
              </Button>
              {signOutAllButton}
              {wipeButton}
            </Card>
            {deleteAccountCard}
```

頁面最下方,`<WipeLocalDialog ... />` 之前加上:

```tsx
      <ConfirmDialog
        open={signOutAllOpen}
        onOpenChange={setSignOutAllOpen}
        title="登出所有裝置?"
        description="所有裝置都會登出,包含這一台;各裝置上的資料保留。"
        confirmLabel="全部登出"
        onConfirm={signOutAll}
      />
      <DeleteAccountDialog open={deleteOpen} onOpenChange={setDeleteOpen} />
```

- [ ] **Step 6: 隱私頁文案**

`src/pages/more/PrivacyPage.tsx` 的 `SECTIONS`:

「資料存在哪裡」那一項的 `body` 改成(M3-B 之後照片已會上傳,原文「照片目前只在手機上」已不正確):

```ts
"紀錄先存在你的手機。登入並加入家庭後,文字資料會同步到 Cloudflare(亞太節點)的資料庫,照片也會上傳到 Cloudflare,讓同一個家庭的其他裝置看得到。沒有登入時,資料與照片都只在這台手機上。"
```

「誰看得到」那一項的 `body` 改成:

```ts
"只有同一個家庭的成員。維護者本人只在除錯時可能接觸到資料,不會用於其他用途。登入用 Google 帳號,只取名稱與 Email,不存密碼;也可以註冊 Face ID / Passkey,伺服器只存公鑰。"
```

「怎麼帶走或刪除」那一項的 `body` 改成:

```ts
"「備份與還原」可以匯出全部資料。「家庭與成員」可以離開家庭;最後一名成員可以刪除家庭,伺服器上的資料會一併刪除。「帳號與同步」可以清空這台手機的資料,也可以刪除帳號。"
```

- [ ] **Step 7: e2e**

`tests/e2e/account.spec.ts` 最後加上:

```ts
const USER = { id: "u1", email: "me@example.com", displayName: "我" };
const HOUSEHOLD = { id: "h1", name: "我們家", joinedAt: "2026-09-01T00:00:00.000Z", icsToken: "tok", photoBytesUsed: 0, photoQuotaBytes: 314_572_800 };

test("a user who may not create a household sees only the invite route", async ({ page }) => {
  await page.route("**/api/me", (route) => route.fulfill({ json: { user: { ...USER, canCreateHousehold: false }, household: null } }));
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: [] }));
  await page.goto("/more/account");
  await expect(page.getByText("需要家人或朋友的邀請連結才能建立家庭。")).toBeVisible();
  await expect(page.getByRole("button", { name: "建立家庭" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "前往加入" })).toBeVisible();
});

test("an account answer without the permission field keeps the create form", async ({ page }) => {
  await page.route("**/api/me", (route) => route.fulfill({ json: { user: USER, household: null } }));
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: [] }));
  await page.goto("/more/account");
  await expect(page.getByRole("button", { name: "建立家庭" })).toBeVisible();
});

test("deleting the account as the last member needs the word typed and signs out", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  let deleted = false;
  await page.route("**/api/me", (route) => {
    if (route.request().method() === "DELETE") {
      deleted = true;
      return route.fulfill({ status: 204 });
    }
    return deleted ? route.fulfill({ status: 401, json: { error: "unauthorized" } }) : route.fulfill({ json: { user: { ...USER, canCreateHousehold: true }, household: HOUSEHOLD } });
  });
  await page.route("**/api/households/members", (route) => route.fulfill({ json: [{ id: "u1", displayName: "我", email: "me@example.com", joinedAt: "2026-09-01T00:00:00.000Z" }] }));
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/sync/**", (route) => route.fulfill({ status: 503, json: { error: "retry" } }));
  await page.goto("/more/account");
  await expect(page.getByRole("button", { name: "登出所有裝置" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await page.getByRole("button", { name: "刪除帳號" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("你是最後一名成員");
  await expect(dialog).toContainText("這台手機上的資料會保留");
  await expect(dialog.getByRole("button", { name: "刪除帳號" })).toBeDisabled();
  await dialog.getByLabel("輸入「刪除」以確認").fill("刪除");
  await dialog.getByRole("button", { name: "刪除帳號" }).click();
  await expect(page.getByRole("button", { name: "用 Google 登入" })).toBeVisible();
  expect(deleted).toBe(true);
});

test("deleting the account with other members says the household stays", async ({ page }) => {
  await page.route("**/api/me", (route) => route.fulfill({ json: { user: { ...USER, canCreateHousehold: true }, household: HOUSEHOLD } }));
  await page.route("**/api/households/members", (route) =>
    route.fulfill({ json: [{ id: "u1", displayName: "我", email: "me@example.com", joinedAt: "2026-09-01T00:00:00.000Z" }, { id: "u2", displayName: "家人", email: "kin@example.com", joinedAt: "2026-09-02T00:00:00.000Z" }] }),
  );
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/sync/**", (route) => route.fulfill({ status: 503, json: { error: "retry" } }));
  await page.goto("/more/account");
  await page.getByRole("button", { name: "刪除帳號" }).click();
  await expect(page.getByRole("dialog")).toContainText("你會離開「我們家」,家庭的資料留給其他成員。");
});

test("the delete dialog cannot be confirmed while the member list is unreachable", async ({ page }) => {
  await page.route("**/api/me", (route) => route.fulfill({ json: { user: { ...USER, canCreateHousehold: true }, household: HOUSEHOLD } }));
  await page.route("**/api/households/members", (route) => route.abort());
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/sync/**", (route) => route.fulfill({ status: 503, json: { error: "retry" } }));
  await page.goto("/more/account");
  await page.getByRole("button", { name: "刪除帳號" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("需要連線才能刪除帳號");
  await dialog.getByLabel("輸入「刪除」以確認").fill("刪除");
  await expect(dialog.getByRole("button", { name: "刪除帳號" })).toBeDisabled();
});
```

- [ ] **Step 8: 跑全部檢查**

Run: `npm run typecheck`、`npm run test`、`npm run build`
Expected: 全部通過。

Run: `npm run test:e2e`
Expected: 全部 PASS(Task 5 的 3 個 + 本 task 的 5 個 + 原有案例)。

- [ ] **Step 9: Commit**

```
git add src/sync/account.ts src/sync/account.test.ts src/components/account/DeleteAccountDialog.tsx src/pages/more/AccountPage.tsx src/pages/more/PrivacyPage.tsx tests/e2e/account.spec.ts
git commit -m "feat(client): sign out everywhere, delete the account and the invite-only household notice"
```

(Step 1 有做的話,把 `src/platform/passkey.ts`、`src/platform/passkey.test.ts`、`src/components/account/PasskeyCard.tsx` 一併 `git add`。)

---

### Task 10: 文件同步、部署與驗收

**Files:**
- Modify: `docs/specs/狗狗健康記錄App-規劃文件-v3.md`
- Modify: `CLAUDE.md`
- Modify: `docs/superpowers/plans/2026-10-01-m3c-passkey-account.md`(執行紀錄)

**Interfaces:**
- Consumes: Task 1 至 9 的成果與 Task 6 的關卡結果。
- Produces: 與程式一致的文件;已部署並驗收的 M3-C。

- [ ] **Step 1: 規劃文件**

`docs/specs/狗狗健康記錄App-規劃文件-v3.md`(先 `grep -n` 找到各段再改,不要憑行號):

1. §9「M3-C Passkey 與帳號管理(另寫 spec)」整段改成:

```markdown
#### M3-C Passkey 與帳號管理(2026-10-01)

設計文件 `docs/superpowers/specs/2026-10-01-m3c-passkey-account-design.md`。範圍:Passkey / Face ID 註冊、登入與清單管理(SimpleWebAuthn,challenge 存 D1 且單次使用);登出所有裝置;刪除帳號 `DELETE /api/me`(最後一名成員時一併刪除家庭,Apple 5.1.1(v));登入與邀請路由速率限制(Workers `ratelimits` 綁定,每 IP 每 60 秒 20 次);建家庭政策(邀請 + `ADMIN_EMAILS`,設成 `*` 即開放)。

驗收:iPhone 註冊 Passkey 後能用 Face ID 登入;清單可刪除單把;登出所有裝置後另一台跳「登入已過期」;連續打登入路由會被限流。非管理者建家庭與刪除帳號兩項等第二個 Google 帳號再驗。
```

2. §16.3 資料表:`passkeys` 那一列的欄位補 `label`;新增一列 `webauthn_challenges | id, challenge, user_id, expires_at | 5 分鐘到期,驗證時即刪`;「`passkeys`、`push_subscriptions` 等到 M3-C / M6 再加 migration」改成「`push_subscriptions` 等到 M6 再加 migration;`passkeys`、`webauthn_challenges` 於 M3-C 的 `0004_passkeys.sql` 建立」。

3. §16.4 Passkey 小節:「M3 第一週確認其在 Workers 執行環境可用;不可用則…」那一點改成寫實際採用的套件與 Task 6 的 G2 結果;加一點「challenge 存 D1 `webauthn_challenges`,id 放 `wa_challenge` cookie,單次使用」。Session 小節:「登出所有裝置」那一點的「(M3-B)」改成「(M3-C,`POST /api/auth/logout-all`,包含這一台)」;加一點「刪除帳號 `DELETE /api/me`:刪除使用者的 Passkey、session、邀請與 `users` 列;最後一名成員時一併刪除家庭」。

4. §16.5 邀請制家庭:加一點「建立家庭:只有 `ADMIN_EMAILS`(Worker secret,逗號分隔)名單內的人能直接 `POST /api/households`;其他人須經『建立新家庭』邀請。整個值為 `*` 時不限制」。

5. §16.7:速率限制那一點改成「`/api/auth/*` 與 `/api/invites/*` 以 Workers Rate Limiting 綁定 `AUTH_LIMITER` 限制每 IP 每 60 秒 20 次(每機房各自計數,非精確)」。

6. §16.8:「怎麼刪除」補「刪除帳號」。

7. §16.9:第 2、3 項後面補上 Task 6 的 G2 至 G5 結果(一行)。

- [ ] **Step 2: `CLAUDE.md`**

「Worker API」那一條的公開端點清單改成:「只有 `/api/health`、`/api/auth/google/*`、`/api/auth/passkey/*`、`GET /api/invites/:token` 公開」,並在同一條最後補:「`/api/auth/*` 與 `/api/invites/*` 先過 `authRateLimit`(`AUTH_LIMITER` 綁定)」。

在「登入選配」那一條之前加一條:

```markdown
- 帳號:WebAuthn 瀏覽器 API 只在 `src/platform/passkey.ts`(`@simplewebauthn/browser` 動態 import);Worker 端在 `worker/auth/passkey.ts`,challenge 存 D1 且先刪再驗(單次使用),驗證失敗一律回 `passkey_failed`。刪家庭的 SQL 只有 `householdTeardown`(`worker/households/model.ts`)一個來源,`DELETE /api/households` 與 `DELETE /api/me` 共用。誰能不經邀請建家庭由 `canCreateHousehold` 判斷(`ADMIN_EMAILS` secret,`*` 為開放);測試 harness 預設 `*`。
```

- [ ] **Step 3: 執行紀錄**

在本檔最後「執行紀錄」補上:每個 task 的 commit hash、與計畫不同的地方(型別修正、`RETURNING` 的處理等)、測試數量(unit 與 e2e)。

- [ ] **Step 4: 檢查並 commit**

Run: `npm run typecheck`、`npm run test`、`npm run build`
Expected: 全部通過。

```
git add docs/specs/狗狗健康記錄App-規劃文件-v3.md CLAUDE.md docs/superpowers/plans/2026-10-01-m3c-passkey-account.md
git commit -m "docs: M3-C passkey and account rules, planning doc alignment and execution log"
```

- [ ] **Step 5: 部署(使用者)**

Run: `npx wrangler deployments list`,記下目前版本(Task 6 部署的那一版)當回退目標。

請使用者執行 `npm run deploy`。

部署後 controller 驗證(不要只看 exit code):

```powershell
(Invoke-WebRequest -Uri "https://pet-health.pet-health.workers.dev/api/health").StatusCode
(Invoke-WebRequest -Method Delete -Uri "https://pet-health.pet-health.workers.dev/api/me" -SkipHttpErrorCheck).StatusCode
(Invoke-WebRequest -Method Post -Uri "https://pet-health.pet-health.workers.dev/api/auth/logout-all" -SkipHttpErrorCheck).StatusCode
(Invoke-WebRequest -Uri "https://pet-health.pet-health.workers.dev/api/passkeys" -SkipHttpErrorCheck).StatusCode
```

Expected: `200`、`401`、`401`、`401`。

- [ ] **Step 6: 驗收(使用者;spec §1.3 第 1 至 4 項)**

1. iPhone 註冊 Passkey → 登出 → 用 Face ID 登入,同步恢復(在哪裡做依 G4 結果)。
2. 帳號頁清單顯示該 Passkey 與上次使用時間;刪除後無法再用它登入。
3. 桌面按「登出所有裝置」→ iPhone 下一次同步跳「登入已過期」,本機資料仍在。
4. 一分鐘內連續打登入路由超過 20 次出現「嘗試次數太多」,一分鐘後恢復。

另外確認管理者名單設對了(不必為此刪家庭來實測):請使用者在已登入的桌面瀏覽器開 `https://pet-health.pet-health.workers.dev/api/me`,回報 `user.canCreateHousehold` 的值。不是 `true` 表示 `ADMIN_EMAILS` 沒設對,重跑 `npx wrangler secret put ADMIN_EMAILS`。

第 5、6 項(非管理者建家庭、刪除帳號)延後到有第二個 Google 帳號時再驗,不擋本期完成。

把四項的結果寫進「執行紀錄」並 commit:

```
git add docs/superpowers/plans/2026-10-01-m3c-passkey-account.md
git commit -m "docs: M3-C acceptance results"
```

---

## 使用者要做的事(集中列出)

| 何時 | 做什麼 |
|---|---|
| Task 6 Step 1 | `npx wrangler secret put ADMIN_EMAILS`(填自己的 Gmail);本機 `.dev.vars` 加 `ADMIN_EMAILS=<同一個 Gmail>` |
| Task 6 Step 2 | `npm run deploy`(套用 remote migration 0004) |
| Task 6 Step 4 | 桌面 Chrome 註冊與登入各 5 次 |
| Task 6 Step 5 | iPhone:Safari 註冊與登入、主畫面用 Safari 那把登入、主畫面註冊與登入 |
| Task 10 Step 5 | `npm run deploy` |
| Task 10 Step 6 | 驗收 4 項;在桌面瀏覽器開 `/api/me` 回報 `canCreateHousehold` |
| 之後(不擋完成) | 朋友的 Google 帳號加入 OAuth 測試使用者名單後,驗第 5、6 項 |

## 執行紀錄

### 實測關卡(2026-10-02,版本 `de72807c-f7bf-4dfc-b741-b9d2d149f0b9`;部署前線上版本 `9f312701`)

- G1 `ratelimits` 綁定:通過(免費方案可部署,綁定列為 `AUTH_LIMITER (20 requests/60s)`),但限流是寬鬆的。25 次循序請求得到 25 個 200、0 個 429;60 次同時送出得到 54 個 200、6 個 429;緊接著 10 次循序得到 6 個 200、4 個 429。綁定是最終一致、偏寬容的計數,擋得住洪水式請求,不是精確的每分鐘 20 次。列為已接受的限制;精確計數的退路仍是 D1 計數表。
- G2 CPU 上限:通過。桌面 Chrome 的 tail 共 4 筆 `register/verify`(CPU 最大 10 ms)與 5 筆 `auth/passkey/verify`(最大 7 ms),outcome 全為 ok,沒有例外。註冊只做了 2 至 3 輪(Windows 端刪除憑證麻煩),登入做滿 5 次。
- G3 iPhone Safari:登入通過。註冊沒有完成:tail 只有 `register/options`,沒有 `register/verify`,D1 裡也沒有 iPhone 建立的 Passkey;iPhone 登入用的是桌面 Chrome 註冊、經密碼管理員同步過來的那一把(label `Windows`,transports `hybrid`、`internal`)。
- G4 iPhone 主畫面 App 內註冊與登入:通過。第一次按註冊時 App 顯示「這台裝置已經註冊過」(同步過來的桌面 Passkey 造成,屬正常行為);刪掉兩把 `Windows` 的 Passkey 後,在主畫面 App 內從零註冊成功(`register/verify` 201,CPU 3 ms),登出後用它登入成功(`auth/passkey/verify` 200,CPU 9 ms);D1 只剩一把,label `iPhone`。
- G5 Safari 可用的 Passkey 在主畫面可用:通過(主畫面 App 內 `auth/passkey/verify` 200,CPU 12 ms,outcome ok)。
- 未驗證:在 iPhone Safari 分頁內從零註冊(主畫面 App 內已驗證;Safari 分頁只驗了登入)。
- Task 9 Step 1 要做的部分:無。

### 各 task 的 commit 與測試數量

| Task | commit | 測試 | 與計畫不同之處 |
|---|---|---|---|
| 1 依賴、共用型別、migration 0004、env、harness | `f9a6022` | unit 368 | 無 |
| 2 速率限制 middleware | `494059b` | unit 374 | 無 |
| 3 Passkey 註冊與管理路由 | `f3bd2f7` | unit 386 | `@simplewebauthn/server` 14.0.3 沒有匯出 `AuthenticatorTransportFuture`,改用 `AuthenticatorTransport`;`userID` 包成 `new Uint8Array(...)`;測試內對 `res.json()` 加型別轉換 |
| 4 Passkey 登入路由與 `sweepChallenges` | `cee6fdc` | unit 398 | 測試內對 `res.json()` 加型別轉換 |
| 5 客戶端 Passkey(platform 層、`signInWithPasskey`、`PasskeyCard`、登入按鈕) | `9d9a7ea` | unit 409、e2e 33 | 無 |
| 6 實測關卡 | `7154c15`、`56a172f`(結果見上節) | | |
| 7 登出所有裝置、刪除帳號、`householdTeardown` | `a1b36ef` | unit 415 | 無 |
| 8 建家庭政策 | `04f3559` | unit 422 | 無 |
| 9 帳號頁 UI | `2caf23f` | unit 426、e2e 38 | Step 1 略過(G4、G5 通過,沒有要補的部分) |

- `DELETE ... RETURNING` 在 D1 上照計畫寫法可用(`takeChallenge` 使用),不需要退路。
- 實際採用的套件:`@simplewebauthn/server` 14.0.3(Worker)與 `@simplewebauthn/browser` 14.0.0(客戶端),不用 `nodejs_compat`。

### 整體審查與修正(2026-10-02)

整體審查(`8ef7aaa..f0455cf`)沒有 Critical 或 Important。使用者決定部署前先修掉其中五項,commit `9e83689`(unit 430、e2e 39):

- 每日清理多一步:家庭已不存在的照片標記為待刪,七天後連同 KV 內容清除(上傳與刪除家庭競態留下的孤兒)。
- Google ID token 必須帶 `email_verified`,否則登入失敗(Email 現在決定誰能不經邀請建家庭)。
- `endSession` 與 `deleteAccount` 等狀態變成 `signedOut` 才放掉 `signingOut`,不再誤跳「登入已過期」。
- 離線時按 Passkey 登入顯示「無法連線,請檢查連線後再試」。
- 規劃文件 §16.3 `sessions` 列的說明更正。

留作已知項目(未修):`PasskeyCard`、`DeleteAccountDialog` 沒有元件測試;有家庭的使用者用 Passkey 登入沒有 Worker 測試;公開的 `/api/auth/passkey/options` 每次請求寫一列 D1;`DeleteAccountDialog` 的成員數是開啟時的快照;`/api/auth/google/callback` 被限流時回 JSON 429;刪除請求進行中仍可關閉對話框。

以上未修項目於 M4-0 處理(`docs/superpowers/plans/2026-10-02-m4-0-m3c-hardening.md`);`DeleteAccountDialog` 成員數快照改列為已接受的限制。

### 驗收(2026-10-02,版本 `65fc3f38-0cda-47b0-b587-2f3da8f1883e`;回退目標 `de72807c`)

部署後線上確認:`/api/health` 200;未登入的 `DELETE /api/me`、`POST /api/auth/logout-all`、`GET /api/passkeys` 皆 401。

1. iPhone 用 Face ID 登入,同步恢復:通過。
2. 帳號頁清單顯示 Passkey 與上次使用時間:通過(刪除後不能再登入已在關卡時驗過)。
3. 桌面按「登出所有裝置」後,iPhone 下一次同步跳「登入已過期」,可再用 Face ID 登入:通過。
4. 限流:同時 80 個 `POST /api/auth/passkey/options` 得到 66 個 200、14 個 429,下一個請求回 429 `rate_limited`;計數偏寬鬆(同一時間 Google 登入起始請求仍通過),列為已接受的限制。
- Google 登入(含 `email_verified` 檢查):通過。
- `/api/me` 的 `canCreateHousehold`:`true`(`ADMIN_EMAILS` 設定正確)。
- 第 5、6 項(非管理者建家庭、刪除帳號)延後到有第二個 Google 帳號時再驗。
