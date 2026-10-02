# M4-0 M3-C 遺留問題補強 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 清掉 M3-C 留下的七項程式問題:三項 Worker 行為修正、兩項前端行為修正、兩批補測試。

**Architecture:** 不加功能、不動資料表、不加相依。Worker 的修正都在 `worker/auth/`,每日清理的啟動抽到新檔 `worker/cron.ts` 以便測試;前端修正限於帳號頁的三個元件,UI 行為用 Playwright 加 `page.route` 驗證。

**Tech Stack:** Hono + Cloudflare D1(測試用 Miniflare,`worker/test/harness.ts`)、SimpleWebAuthn 14、React 19、Vitest 5、Playwright。

**Spec:** `docs/superpowers/specs/2026-10-02-m4-0-m3c-hardening-design.md`

## Global Constraints

- 分支:`fix/m3c-hardening`(從 `main` 開);全部任務完成後合併回 `main` 並部署一次。
- 不新增 npm 相依(不引入 `@testing-library`)、不新增 migration、不新增 Worker secret。
- 介面文字繁體中文;程式碼、註解、commit 訊息英文。
- 每個任務 commit 前必過:`npm run typecheck`、`npm run test`、`npm run build`;動到 `src/` 或 `tests/e2e/` 的任務再加 `npm run test:e2e`。
- 跑 e2e 前確認 4173 埠沒有舊的 preview 伺服器(`playwright.config.ts` 設了 `reuseExistingServer`,舊伺服器會提供舊的 build)。
- 每一行改動都要對得上本計畫;不順手重構、不改排版。
- commit 訊息結尾加上執行當下 session 提供的 attribution 行(`Co-Authored-By: …`)。
- 驗證失敗一律回 `passkey_failed`;challenge 仍存 D1 且先刪再驗(既有規則,不可改)。
- 已接受的限制不修:限流偏鬆、登出所有裝置不刪 passkey、`DELETE /api/me` 不需重新驗證、`DeleteAccountDialog` 成員數是快照。

## Review Focus

1. 過期的登入 challenge 把名額佔滿:過期列不該計入上限,否則每日清理之前沒人能用 Face ID 登入。→ Task 1 測試(`expired` 列)。
2. 登入名額滿的時候註冊 passkey:已登入者的註冊不該被擋。→ Task 1 測試(滿額時 `register/options` 仍 200)。
3. 計數器恆為 0 的同步型 passkey(iCloud 鑰匙圈):登入後「上次使用」要更新。→ Task 2 測試(Bo 的 passkey)。
4. 刪除帳號因斷線失敗後:對話框要恢復可取消,不能卡在停用狀態。→ Task 4 e2e。
5. Face ID 登入失敗或取消後:按鈕要恢復可按,不能永久停用。→ Task 4 e2e。

## File Structure

| 檔案 | 動作 | 責任 |
|---|---|---|
| `worker/auth/passkey.ts` | 改 | 登入 challenge 上限;計數器 `UPDATE` 條件 |
| `worker/auth/rateLimit.ts` | 改 | Google 兩條路由被限流時都導回帳號頁 |
| `worker/cron.ts` | 新增 | `runDailySweeps`:每日 cron 要跑的清理 |
| `worker/index.ts` | 改 | `scheduled` 改呼叫 `runDailySweeps` |
| `worker/test/softAuthenticator.ts` | 改 | `authenticate` 可指定另一個 RP ID |
| `worker/test/passkey-login.test.ts` | 改 | 上限、有家庭的登入、RP ID 不符 |
| `worker/test/rate-limit.test.ts` | 改 | callback 被限流 |
| `worker/test/cron.test.ts` | 新增 | cron 接線 |
| `src/components/account/DeleteAccountDialog.tsx` | 改 | 進行中不可關閉 |
| `src/components/account/PasskeyCard.tsx` | 改 | 清單載入失敗時註冊鈕停用 |
| `src/pages/more/AccountPage.tsx` | 改 | passkey 登入鈕忙碌防護 |
| `src/sync/account.test.ts` | 改 | `signOutAll` 離線 |
| `tests/e2e/account.spec.ts` | 改 | 帳號頁 UI 行為 |
| `CLAUDE.md`、規劃文件 v3、M3-C 計畫 | 改 | 文件同步 |

---

### Task 0: 開分支

- [ ] **Step 1: 確認工作目錄乾淨並開分支**

```bash
git status --short   # expect no output
git switch -c fix/m3c-hardening
```

---

### Task 1: 登入 challenge 總量上限

**Files:**
- Modify: `worker/auth/passkey.ts`(`CHALLENGE_TTL_MS` 常數附近、`passkeyAuthRoutes.post("/options")`)
- Test: `worker/test/passkey-login.test.ts`

**Interfaces:**
- Produces: `export const SIGN_IN_CHALLENGE_MAX = 50`(`worker/auth/passkey.ts`)。達上限時 `POST /api/auth/passkey/options` 回 `429 { error: "rate_limited" }`,不寫入、不設 cookie。

- [ ] **Step 1: 寫失敗的測試**

`worker/test/passkey-login.test.ts` 的 import 改成:

```ts
import { CHALLENGE_COOKIE, SIGN_IN_CHALLENGE_MAX, sweepChallenges } from "../auth/passkey";
```

在 `it("sweepChallenges removes only expired rows", …)` **之前**插入:

```ts
  it("stops handing out sign-in challenges once the live ones reach the cap", async () => {
    await t.db.prepare("DELETE FROM webauthn_challenges").run();
    const row = (id: string, userId: string | null, expiresAt: string) =>
      t.db.prepare("INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES (?, 'c', ?, ?)").bind(id, userId, expiresAt);
    await t.db.batch([
      ...Array.from({ length: SIGN_IN_CHALLENGE_MAX - 1 }, (_, i) => row(`live-${i}`, null, "2999-01-01T00:00:00.000Z")),
      row("expired", null, "2000-01-01T00:00:00.000Z"), // expired rows do not hold a slot
      row("registration", "amy", "2999-01-01T00:00:00.000Z"), // neither do registration challenges
    ]);
    const rows = async () => (await t.db.prepare("SELECT count(*) AS n FROM webauthn_challenges").first<{ n: number }>())!.n;

    await begin(); // takes the last free slot
    const full = await rows();
    expect(full).toBe(SIGN_IN_CHALLENGE_MAX + 2);

    const res = await post("/api/auth/passkey/options", {});
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "rate_limited" });
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await rows()).toBe(full);

    // A signed-in user can still register while sign-in is capped.
    expect((await post("/api/passkeys/register/options", amy)).status).toBe(200);

    await t.db.prepare("DELETE FROM webauthn_challenges").run();
  });
```

注意:這個測試排在 `it("a deleted passkey no longer signs in", …)` 之後,Amy 此時沒有 passkey,`register/options` 仍會回 200(只檢查數量未達 10 把)。

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run worker/test/passkey-login.test.ts`
Expected: FAIL。`SIGN_IN_CHALLENGE_MAX` 未匯出(值為 `undefined`),`expect(full).toBe(SIGN_IN_CHALLENGE_MAX + 2)` 失敗;`npm run typecheck` 也會報找不到匯出。

- [ ] **Step 3: 實作**

`worker/auth/passkey.ts`,在 `export const CHALLENGE_TTL_MS = 5 * 60 * 1000;` 下一行加:

```ts
/** Live sign-in challenges across all callers; the route is public, so this bounds the D1 rows a signed-out caller can write. */
export const SIGN_IN_CHALLENGE_MAX = 50;
```

`passkeyAuthRoutes.post("/options", …)` 改成:

```ts
passkeyAuthRoutes.post("/options", async (c) => {
  // Counted, then written: concurrent requests may pass the cap by a few, which is fine for a write brake.
  const live = await c.env.DB.prepare("SELECT count(*) AS n FROM webauthn_challenges WHERE user_id IS NULL AND expires_at > ?").bind(nowIso()).first<{ n: number }>();
  if ((live?.n ?? 0) >= SIGN_IN_CHALLENGE_MAX) return c.json({ error: "rate_limited" }, 429);
  // No allow list: the authenticator offers whatever discoverable credential it holds for this RP.
  const options = await generateAuthenticationOptions({ rpID: rpId(c), allowCredentials: [], userVerification: "preferred" });
  await saveChallenge(c, options.challenge, null);
  return c.json(options);
});
```

- [ ] **Step 4: 跑測試確認通過**

Run: `npx vitest run worker/test/passkey-login.test.ts`
Expected: PASS(全部,含原有 12 個)。

- [ ] **Step 5: 全部關卡並 commit**

```bash
npm run typecheck && npm run test && npm run build
git add worker/auth/passkey.ts worker/test/passkey-login.test.ts
git commit -m "fix(worker): cap the live sign-in challenges a signed-out caller can leave in D1"
```

---

### Task 2: Google callback 限流導回、計數器條件、補兩個登入測試

**Files:**
- Modify: `worker/auth/rateLimit.ts`
- Modify: `worker/auth/passkey.ts`(`passkeyAuthRoutes.post("/verify")` 內的 `UPDATE passkeys`)
- Modify: `worker/test/softAuthenticator.ts`
- Test: `worker/test/rate-limit.test.ts`、`worker/test/passkey-login.test.ts`

**Interfaces:**
- Produces: `SoftAuthenticator.authenticate(options, counter?, rpId?)`:第三個參數指定時,authenticator data 改用該 RP ID 的雜湊(只給測試用)。

- [ ] **Step 1: 寫 callback 的失敗測試**

`worker/test/rate-limit.test.ts`,在 `it("covers the invite routes", …)` 之前插入:

```ts
  it("redirects the Google callback as well, since the browser lands on it", async () => {
    const callback = () => t.app.request("/api/auth/google/callback", { headers: from("198.51.100.5") }, t.env);
    for (let i = 0; i < LIMIT; i++) {
      const ok = await callback();
      expect(ok.status).toBe(302);
      expect(ok.headers.get("location")).toBe("http://localhost:5173/more/account?login=error"); // no code or state
    }
    const limited = await callback();
    expect(limited.status).toBe(302);
    expect(limited.headers.get("location")).toBe("http://localhost:5173/more/account?login=rate");
  });
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run worker/test/rate-limit.test.ts`
Expected: FAIL,`limited.status` 是 429 而不是 302。

- [ ] **Step 3: 實作 callback 導回**

`worker/auth/rateLimit.ts`:把

```ts
const GOOGLE_START = "/api/auth/google/start";
```

改成

```ts
const GOOGLE_PREFIX = "/api/auth/google/";
```

把

```ts
  // The browser navigates to this route, so it must not land on raw JSON.
  if (c.req.path === GOOGLE_START) return c.redirect(`${c.env.APP_ORIGIN}/more/account?login=rate`, 302);
```

改成

```ts
  // The browser navigates to the Google routes (start and callback), so they must not land on raw JSON.
  if (c.req.path.startsWith(GOOGLE_PREFIX)) return c.redirect(`${c.env.APP_ORIGIN}/more/account?login=rate`, 302);
```

- [ ] **Step 4: 跑測試確認通過**

Run: `npx vitest run worker/test/rate-limit.test.ts`
Expected: PASS(7 個)。

- [ ] **Step 5: 讓軟體 authenticator 可以指定 RP ID**

`worker/test/softAuthenticator.ts`,介面內的

```ts
  authenticate(options: PublicKeyCredentialRequestOptionsJSON, counter?: number): Promise<AuthenticationResponseJSON>;
```

改成

```ts
  /** `rpId` signs for another relying party than the one the credential was made for. */
  authenticate(options: PublicKeyCredentialRequestOptionsJSON, counter?: number, rpId?: string): Promise<AuthenticationResponseJSON>;
```

實作內的

```ts
    async authenticate(options, counter = 0) {
      const clientDataJSON = clientData("webauthn.get", options.challenge);
      // flags 0x05: user present | user verified
      const authData = concat(rpIdHash, Uint8Array.of(0x05), counterBytes(counter));
```

改成

```ts
    async authenticate(options, counter = 0, rpId) {
      const clientDataJSON = clientData("webauthn.get", options.challenge);
      // flags 0x05: user present | user verified
      const authData = concat(rpId ? await sha256(enc.encode(rpId)) : rpIdHash, Uint8Array.of(0x05), counterBytes(counter));
```

- [ ] **Step 6: 寫兩個登入測試**

`worker/test/passkey-login.test.ts`,在 `it("a deleted passkey no longer signs in", …)` **之前**插入:

```ts
  it("rejects an assertion signed for another relying party", async () => {
    const { options, challenge } = await begin();
    await expectFailed(await verify(challenge, JSON.stringify(await amyKey.authenticate(options, 20, "evil.example"))));
    // The same counter passes for the right RP, so the RP ID was the only thing wrong.
    expect((await signIn(amyKey, 20)).status).toBe(200);
  });

  it("signs in a household member with a passkey whose counter stays at zero", async () => {
    await seedUser(t.db, { id: "bo", name: "Bo" });
    const bo = await signedInHeaders(t.db, "bo");
    expect((await post("/api/households", bo, JSON.stringify({ name: "Bo 家" }))).status).toBe(201);
    const boKey = await createSoftAuthenticator(RP);
    const opt = await post("/api/passkeys/register/options", bo);
    const reg = await post("/api/passkeys/register/verify", { Cookie: `${bo.Cookie}; ${CHALLENGE_COOKIE}=${cookieFrom(opt, CHALLENGE_COOKIE)}` }, JSON.stringify(await boKey.register(await opt.json())));
    expect(reg.status).toBe(201);

    const res = await signIn(boKey); // counter 0, like a synced passkey
    expect(res.status).toBe(200);
    const info = (await res.json()) as AccountInfo;
    expect(info.user.id).toBe("bo");
    expect(info.household).toMatchObject({ name: "Bo 家" });
    const row = await t.db.prepare("SELECT counter, last_used_at FROM passkeys WHERE credential_id = ?").bind(boKey.id).first<{ counter: number; last_used_at: string | null }>();
    expect(row!.counter).toBe(0);
    expect(row!.last_used_at).toMatch(/^\d{4}-/);
  });
```

- [ ] **Step 7: 跑測試**

Run: `npx vitest run worker/test/passkey-login.test.ts`
Expected: PASS。這兩個是補測試,現有程式碼已經符合,預期直接通過;它們的作用是在 Step 8 改 `UPDATE` 時守住行為(把 `<=` 誤寫成 `<`,第二個測試的 `last_used_at` 會是 null 而失敗)。若任一失敗,先讀錯誤訊息找原因,不要改產品程式碼去遷就測試。

- [ ] **Step 8: 計數器條件**

`worker/auth/passkey.ts`,`/verify` 內的

```ts
  await c.env.DB.prepare("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE credential_id = ?").bind(newCounter, nowIso(), row.credential_id).run();
```

改成

```ts
  // `<=`, not `<`: synced passkeys report 0 for ever. Of two concurrent sign-ins, the older counter never overwrites the newer.
  await c.env.DB.prepare("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE credential_id = ? AND counter <= ?").bind(newCounter, nowIso(), row.credential_id, newCounter).run();
```

併發分支(另一個登入先寫入較大的計數)沒有單元測試:它只在兩個請求交錯時出現,測試內無法穩定重現。沒有改到列時不視為失敗,照常發 session。

- [ ] **Step 9: 跑測試確認仍通過**

Run: `npx vitest run worker/test/passkey-login.test.ts`
Expected: PASS(含 `records the counter and the time of use` 與 Step 6 的兩個)。

- [ ] **Step 10: 全部關卡並 commit**

```bash
npm run typecheck && npm run test && npm run build
git add worker/auth/rateLimit.ts worker/auth/passkey.ts worker/test/softAuthenticator.ts worker/test/rate-limit.test.ts worker/test/passkey-login.test.ts
git commit -m "fix(worker): redirect a rate-limited Google callback, guard the passkey counter update"
```

---

### Task 3: 每日清理的接線可測

**Files:**
- Create: `worker/cron.ts`
- Modify: `worker/index.ts`
- Test: `worker/test/cron.test.ts`(新增)

**Interfaces:**
- Consumes: `sweepPhotos(env: Env, now: Date)`(`worker/photos/sweep.ts`)、`sweepChallenges(db: D1Database, now: Date)`(`worker/auth/passkey.ts`)。
- Produces: `runDailySweeps(env: Env, now: Date): Promise<unknown>`(`worker/cron.ts`)。

- [ ] **Step 1: 寫失敗的測試**

新增 `worker/test/cron.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runDailySweeps } from "../cron";
import { photoKey } from "../photos/store";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const NOW = new Date("2026-09-30T19:17:00.000Z");
const OLD = "2026-09-28T00:00:00.000Z"; // more than 24 h before NOW

describe("runDailySweeps", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv();
  });
  afterAll(() => t.dispose());

  it("runs the photo sweep and the challenge sweep", async () => {
    await seedUser(t.db, { id: "amy" });
    const amy = await signedInHeaders(t.db, "amy");
    await t.app.request("/api/households", { method: "POST", headers: { ...amy, "content-type": "application/json" }, body: JSON.stringify({ name: "amy" }) }, t.env);
    const hid = (await t.db.prepare("SELECT household_id FROM users WHERE id = 'amy'").first<{ household_id: string }>())!.household_id;
    await t.db.prepare("INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at) VALUES (?, 'orphan', 1, 1, 1, ?, ?)").bind(hid, OLD, OLD).run();
    await t.env.PHOTOS.put(photoKey(hid, "orphan"), new Uint8Array([1]).buffer);
    await t.db.batch([
      t.db.prepare("INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES ('old', 'c', NULL, '2026-09-30T19:00:00.000Z')"),
      t.db.prepare("INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES ('live', 'c', NULL, '2026-09-30T19:20:00.000Z')"),
    ]);

    await runDailySweeps(t.env, NOW);

    const photo = await t.db.prepare("SELECT deleted_at FROM photos WHERE household_id = ? AND id = 'orphan'").bind(hid).first<{ deleted_at: string | null }>();
    expect(photo!.deleted_at).toBe(NOW.toISOString());
    const { results } = await t.db.prepare("SELECT id FROM webauthn_challenges").all<{ id: string }>();
    expect(results).toEqual([{ id: "live" }]);
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run worker/test/cron.test.ts`
Expected: FAIL,找不到模組 `../cron`。

- [ ] **Step 3: 實作**

新增 `worker/cron.ts`:

```ts
import { sweepChallenges } from "./auth/passkey";
import type { Env } from "./env";
import { sweepPhotos } from "./photos/sweep";

/** Everything the daily cron runs. Settled, not all: one sweep failing must not cut the other short. */
export function runDailySweeps(env: Env, now: Date): Promise<unknown> {
  return Promise.allSettled([sweepPhotos(env, now), sweepChallenges(env.DB, now)]);
}
```

`worker/index.ts` 整個檔案改成:

```ts
// Cloudflare Worker: Hono handles /api/* and the calendar feeds, everything else is a static asset;
// the daily cron sweeps photos nothing references any more and WebAuthn challenges nobody used.
import { createApp } from "./app";
import { runDailySweeps } from "./cron";
import type { Env } from "./env";

const app = createApp();

export default {
  fetch: app.fetch,
  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(runDailySweeps(env, new Date()));
  },
};
```

- [ ] **Step 4: 跑測試確認通過**

Run: `npx vitest run worker/test/cron.test.ts`
Expected: PASS(1 個)。

- [ ] **Step 5: 全部關卡並 commit**

```bash
npm run typecheck && npm run test && npm run build
git add worker/cron.ts worker/index.ts worker/test/cron.test.ts
git commit -m "refactor(worker): daily sweeps start from one tested function"
```

---

### Task 4: 帳號頁三個元件的修正與 UI 行為測試

**Files:**
- Modify: `src/components/account/DeleteAccountDialog.tsx`
- Modify: `src/components/account/PasskeyCard.tsx`
- Modify: `src/pages/more/AccountPage.tsx`
- Test: `tests/e2e/account.spec.ts`、`src/sync/account.test.ts`

**Interfaces:**
- Consumes: 無(不依賴 Task 1 到 3)。
- Produces: 無新介面;只有按鈕停用狀態與對話框關閉行為改變。

- [ ] **Step 1: 寫 e2e 測試**

`tests/e2e/account.spec.ts` 第一行改成:

```ts
import { expect, test, type Page } from "@playwright/test";
```

在檔案最後加上(`USER`、`HOUSEHOLD` 是檔案內既有的常數):

```ts
/** A signed-in member of a one-person household; each test adds the routes it is about. */
async function signedIn(page: Page) {
  await page.route("**/api/me", (route) => route.fulfill({ json: { user: { ...USER, canCreateHousehold: true }, household: HOUSEHOLD } }));
  await page.route("**/api/households/members", (route) => route.fulfill({ json: [{ id: "u1", displayName: "我", email: "me@example.com", joinedAt: "2026-09-01T00:00:00.000Z" }] }));
  await page.route("**/api/sync/**", (route) => route.fulfill({ status: 503, json: { error: "retry" } }));
}

test("deleting a passkey removes it from the list", async ({ page }) => {
  let list = [
    { id: "a", label: "iPhone", createdAt: "2026-10-05T04:00:00.000Z" },
    { id: "b", label: "Windows", createdAt: "2026-10-06T04:00:00.000Z" },
  ];
  await signedIn(page);
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: list }));
  await page.route("**/api/passkeys/b", (route) => {
    list = list.filter((p) => p.id !== "b");
    return route.fulfill({ status: 204 });
  });
  await page.goto("/more/account");
  const card = page.getByRole("region", { name: "Face ID 與 Passkey" });
  await card.getByRole("button", { name: "刪除 Windows 的 Passkey" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "刪除" }).click();
  await expect(page.getByText("已刪除", { exact: true })).toBeVisible();
  await expect(card.getByText("Windows")).toHaveCount(0);
  await expect(card.getByText("iPhone")).toBeVisible();
});

test("registering an eleventh passkey says to delete one first", async ({ page }) => {
  await signedIn(page);
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/passkeys/register/options", (route) => route.fulfill({ status: 409, json: { error: "passkey_limit" } }));
  await page.goto("/more/account");
  await page.getByRole("button", { name: "用 Face ID 登入這台裝置" }).click();
  await expect(page.getByText("最多 10 把,請先刪除不用的")).toBeVisible();
});

test("registering on a device that already holds a passkey says so", async ({ page }) => {
  await page.addInitScript(() => {
    CredentialsContainer.prototype.create = () => Promise.reject(new DOMException("already registered", "InvalidStateError"));
  });
  await signedIn(page);
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/passkeys/register/options", (route) =>
    route.fulfill({
      json: {
        challenge: "Y2hhbGxlbmdl",
        rp: { name: "寵物健康記錄", id: "localhost" },
        user: { id: "dTE", name: "me@example.com", displayName: "我" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        excludeCredentials: [],
      },
    }),
  );
  await page.goto("/more/account");
  await page.getByRole("button", { name: "用 Face ID 登入這台裝置" }).click();
  await expect(page.getByText("這台裝置已經註冊過了")).toBeVisible();
});

test("the register button is disabled while the passkey list cannot be loaded", async ({ page }) => {
  await signedIn(page);
  await page.route("**/api/passkeys", (route) => route.abort("failed"));
  await page.goto("/more/account");
  await expect(page.getByText("需要連線才能管理 Passkey")).toBeVisible();
  await expect(page.getByRole("button", { name: "用 Face ID 登入這台裝置" })).toBeDisabled();
});

test("the delete dialog cannot be closed while the request is in flight", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let deleted = false;
  await signedIn(page);
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/me", async (route) => {
    if (route.request().method() === "DELETE") {
      await held;
      deleted = true;
      return route.fulfill({ status: 204 });
    }
    return deleted ? route.fulfill({ status: 401, json: { error: "unauthorized" } }) : route.fulfill({ json: { user: { ...USER, canCreateHousehold: true }, household: HOUSEHOLD } });
  });
  await page.goto("/more/account");
  await page.getByRole("button", { name: "刪除帳號" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("輸入「刪除」以確認").fill("刪除");
  await dialog.getByRole("button", { name: "刪除帳號" }).click();

  await expect(dialog.getByRole("button", { name: "取消" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();

  release();
  await expect(page.getByText("帳號已刪除,資料仍在這台手機上")).toBeVisible();
  await expect(page.getByRole("button", { name: "用 Google 登入" })).toBeVisible();
});

test("a failed delete leaves the dialog open and closable again", async ({ page }) => {
  await signedIn(page);
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/me", (route) =>
    route.request().method() === "DELETE" ? route.abort("failed") : route.fulfill({ json: { user: { ...USER, canCreateHousehold: true }, household: HOUSEHOLD } }),
  );
  await page.goto("/more/account");
  await page.getByRole("button", { name: "刪除帳號" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("輸入「刪除」以確認").fill("刪除");
  await dialog.getByRole("button", { name: "刪除帳號" }).click();
  await expect(page.getByText("刪除失敗,請檢查連線後再試")).toBeVisible();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(dialog).toHaveCount(0);
});

test("deleting with an expired session says to sign in again", async ({ page }) => {
  await signedIn(page);
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: [] }));
  let expired = false;
  await page.route("**/api/me", (route) => {
    if (route.request().method() === "DELETE") expired = true;
    return expired ? route.fulfill({ status: 401, json: { error: "unauthorized" } }) : route.fulfill({ json: { user: { ...USER, canCreateHousehold: true }, household: HOUSEHOLD } });
  });
  await page.goto("/more/account");
  await page.getByRole("button", { name: "刪除帳號" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("輸入「刪除」以確認").fill("刪除");
  await dialog.getByRole("button", { name: "刪除帳號" }).click();
  await expect(page.getByText("登入已過期,請重新登入後再刪除")).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

test("the passkey sign-in button is disabled while a sign-in is running and comes back after a failure", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/auth/passkey/options", async (route) => {
    await held;
    return route.abort("failed");
  });
  await page.goto("/more/account");
  const button = page.getByRole("button", { name: "用 Face ID / Passkey 登入" });
  await button.click();
  await expect(button).toBeDisabled();
  release();
  await expect(page.getByText("無法連線,請檢查連線後再試")).toBeVisible();
  await expect(button).toBeEnabled();
});
```

- [ ] **Step 2: 跑 e2e 確認該失敗的失敗**

先確認 4173 埠沒有舊的 preview 伺服器。

Run: `npx playwright test tests/e2e/account.spec.ts`
Expected: 新增的 8 個裡 **3 個失敗、5 個通過**,原有的全部通過。
- 失敗(待修的行為):`the register button is disabled while the passkey list cannot be loaded`、`the delete dialog cannot be closed while the request is in flight`、`the passkey sign-in button is disabled while a sign-in is running…`。
- 通過(補測試,現有行為已符合):其餘 5 個。

若「補測試」那 5 個有失敗,先讀錯誤找原因並修**測試**(例如 `registering on a device that already holds a passkey` 若是函式庫在呼叫 `navigator.credentials.create` 之前就拒絕了選項,依錯誤訊息補齊攔截回應的欄位),不要為了讓它通過而改產品程式碼。同一種修法失敗兩次就停下來回報。

- [ ] **Step 3: 修 `PasskeyCard`**

`src/components/account/PasskeyCard.tsx`,把

```tsx
      <Button variant="outline" className="h-11 w-full rounded-pill" disabled={busy} onClick={register}>
```

改成

```tsx
      <Button variant="outline" className="h-11 w-full rounded-pill" disabled={busy || loadError} onClick={register}>
```

- [ ] **Step 4: 修 `DeleteAccountDialog`**

`src/components/account/DeleteAccountDialog.tsx`,把

```tsx
    <Dialog open={open} onOpenChange={(o) => { if (!o) setText(""); onOpenChange(o); }}>
```

改成

```tsx
    <Dialog open={open} onOpenChange={(o) => { if (!o && busy) return; if (!o) setText(""); onOpenChange(o); }}>
```

把

```tsx
          <Button variant="ghost" className="h-11 rounded-pill px-5" onClick={close}>取消</Button>
```

改成

```tsx
          <Button variant="ghost" className="h-11 rounded-pill px-5" disabled={busy} onClick={close}>取消</Button>
```

`confirm()` 內成功與 401 時呼叫的 `close()` 直接呼叫 props 的 `onOpenChange(false)`,不經上面的防護,所以請求結束後照常關閉;不要改 `close()`。

- [ ] **Step 5: 修 `AccountPage` 的 passkey 登入鈕**

`src/pages/more/AccountPage.tsx`,在

```tsx
  const [inviteError, setInviteError] = useState<string>();
```

下一行加

```tsx
  const [passkeyBusy, setPasskeyBusy] = useState(false);
```

把

```tsx
  async function passkeySignIn() {
    try {
      await accountStore.signInWithPasskey();
    } catch (err) {
      console.error(err);
      if (err instanceof ApiError && err.status === 429) toast.error("嘗試次數太多,請一分鐘後再試");
      else if (isOffline(err)) toast.error("無法連線,請檢查連線後再試");
      else toast.error("Face ID 登入失敗,請改用 Google 登入");
    }
  }
```

改成

```tsx
  async function passkeySignIn() {
    setPasskeyBusy(true);
    try {
      await accountStore.signInWithPasskey();
    } catch (err) {
      console.error(err);
      if (err instanceof ApiError && err.status === 429) toast.error("嘗試次數太多,請一分鐘後再試");
      else if (isOffline(err)) toast.error("無法連線,請檢查連線後再試");
      else toast.error("Face ID 登入失敗,請改用 Google 登入");
    } finally {
      setPasskeyBusy(false);
    }
  }
```

把

```tsx
                <Button variant="outline" className="h-12 w-full rounded-pill text-base" onClick={passkeySignIn}>
```

改成

```tsx
                <Button variant="outline" className="h-12 w-full rounded-pill text-base" disabled={passkeyBusy} onClick={passkeySignIn}>
```

- [ ] **Step 6: `signOutAll` 離線的單元測試**

`src/sync/account.test.ts`,在 `it("deleteAccount sends DELETE /api/me and ends up signed out without the expiry toast", …)` 之前插入:

```ts
  it("signOutAll keeps the account when the request cannot be sent", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(ready)));
    await accountStore.refresh();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    await expect(accountStore.signOutAll()).rejects.toBeInstanceOf(NetworkError);
    expect(accountStore.get().status).toBe("ready");
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toEqual(ready);
  });
```

Run: `npx vitest run src/sync/account.test.ts`
Expected: PASS。這是補測試(`endSession` 只吞 401,其他錯誤往外丟,帳號頁會顯示「登出失敗,請檢查連線後再試」),預期直接通過。

- [ ] **Step 7: 跑 e2e 確認全部通過**

先確認 4173 埠沒有舊的 preview 伺服器(否則跑到的是修正前的 build)。

Run: `npm run test:e2e`
Expected: PASS,共 47 個(原有 39 + 新增 8)。

- [ ] **Step 8: 全部關卡並 commit**

```bash
npm run typecheck && npm run test && npm run build
git add src/components/account/DeleteAccountDialog.tsx src/components/account/PasskeyCard.tsx src/pages/more/AccountPage.tsx src/sync/account.test.ts tests/e2e/account.spec.ts
git commit -m "fix(client): busy guards on the account page, UI tests for passkeys and account deletion"
```

---

### Task 5: 文件、合併、部署與驗收

這個任務由控制者(主 session)與使用者一起做,不派給子代理。

**Files:**
- Modify: `CLAUDE.md`
- Modify: `docs/specs/狗狗健康記錄App-規劃文件-v3.md`(第 9 章 M4)
- Modify: `docs/superpowers/plans/2026-10-01-m3c-passkey-account.md`(執行紀錄「整體審查與修正」)
- Modify: 本計畫(加「執行紀錄」)

- [ ] **Step 1: `CLAUDE.md`**

在帳號規則那一條內,`驗證失敗一律回 `passkey_failed`。` 之後加一句:

```
公開的登入 challenge 有總量上限 `SIGN_IN_CHALLENGE_MAX`(未過期達上限回 429)。
```

在照片規則那一條內,`每日 Cron `sweepPhotos` 清孤兒` 之後加:

```
(每日清理由 `worker/cron.ts` 的 `runDailySweeps` 統一啟動,新增清理項目加在那裡)
```

- [ ] **Step 2: 規劃文件 v3**

`### M4 報告與記帳(約 2 週)` 標題下、「範圍:」之前加一段:

```
2026-10-02 拆成三段,各自有設計文件與計畫:M4-0 補強 M3-C 遺留問題(`docs/superpowers/specs/2026-10-02-m4-0-m3c-hardening-design.md`);M4-A 補齊型別與記帳;M4-B 報告頁與長圖。
```

- [ ] **Step 3: M3-C 計畫執行紀錄**

在「整體審查與修正(2026-10-02)」段落內列出未修項目的清單之後加一行:

```
以上未修項目於 M4-0 處理(`docs/superpowers/plans/2026-10-02-m4-0-m3c-hardening.md`);`DeleteAccountDialog` 成員數快照改列為已接受的限制。
```

- [ ] **Step 4: 整體審查**

對 `main..fix/m3c-hardening` 做一次整體 code review(superpowers:requesting-code-review)。有 Critical 或 Important 就修掉並重跑關卡。

- [ ] **Step 5: 最終關卡**

```bash
npm run typecheck && npm run test && npm run build && npm run test:e2e
```

Expected: 全過;把四個指令的結尾輸出貼進本計畫的「執行紀錄」。

- [ ] **Step 6: commit 文件並合併**

```bash
git add CLAUDE.md "docs/specs/狗狗健康記錄App-規劃文件-v3.md" docs/superpowers/plans/2026-10-01-m3c-passkey-account.md docs/superpowers/plans/2026-10-02-m4-0-m3c-hardening.md
git commit -m "docs: M4-0 rules, M4 split and execution log"
git switch main
git merge --no-ff fix/m3c-hardening -m "Merge fix/m3c-hardening: M3-C leftovers"
```

- [ ] **Step 7: 部署(需要使用者同意)**

部署前記下回滾目標:目前線上版本 `65fc3f38`(回滾指令 `npx wrangler rollback 65fc3f38`)。

```bash
npm run deploy
```

Expected: 沒有新的 migration 要套;輸出新的 Version ID。記進執行紀錄。

- [ ] **Step 8: 控制者驗證線上服務**

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://pet-health.pet-health.workers.dev/api/health          # expect 200
curl -s -o /dev/null -w "%{http_code}\n" https://pet-health.pet-health.workers.dev/api/me              # expect 401
for i in $(seq 1 70); do curl -s -o /dev/null -w "%{http_code} " -X POST https://pet-health.pet-health.workers.dev/api/auth/passkey/options; sleep 1; done; echo
npx wrangler d1 execute pet-health --remote --command "SELECT count(*) AS live FROM webauthn_challenges WHERE user_id IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')"
```

Expected: 前 50 個左右是 200,之後是 429;D1 查詢的 `live` 是 50(併發極少,允許 50 到 52)。`AUTH_LIMITER` 也可能先回 429,所以以 D1 的列數為準:若 `live` 小於 50,等一分鐘再補打,直到列數停在 50 且之後的請求都是 429。記下時間 T。

- [ ] **Step 9: 使用者驗收(T + 5 分鐘之後)**

請使用者在 iPhone 上:完全關閉 App 再開(更新到新版)→ 登出 → 用 Face ID 登入 → 帳號頁確認該 Passkey 的「上次使用」是剛才的時間。

通過後把結果記進執行紀錄,並更新記憶檔(`pet-health-progress`、`pet-health-known-issues`:七項標為已處理,成員數快照移到已接受的限制)。

---

## 執行紀錄

### 實作(2026-10-02,inline 執行,分支 `fix/m3c-hardening`)

| Task | commit | 備註 |
|---|---|---|
| 1 challenge 上限 | `49e0999` | RED:`expected 3 to be NaN`(常數未匯出)→ GREEN 13/13 |
| 2 callback 導回、計數器條件 | `d5eb1a5` | RED:`expected 429 to be 302` → GREEN;兩個補測直接通過;把 `<=` 暫改成 `<` 時 Bo 的測試失敗,確認測試有效 |
| 3 `runDailySweeps` | `41f30d4` | RED:找不到 `../cron` → GREEN |
| 4 帳號頁修正與 e2e | `575fb46` | RED:新增 8 個 e2e 中 3 個失敗(三個 `toBeDisabled`)、5 個補測通過,與預期一致 → GREEN 47/47 |

計畫照寫執行,沒有偏離(無 Ruling)。

### 整體審查與修正

新 context 的審查(`de6b885..575fb46`):沒有 Critical;Important 一項,已修:

- `runDailySweeps` 用 `allSettled` 後清理失敗不再出現在 Workers log(改動前 `waitUntil` 的 promise reject 會留紀錄)。改成對每個 rejected 結果 `console.error("daily sweep failed:", reason)`;新測試 `logs a sweep that fails and still finishes the other one` RED → GREEN。

使用者決定合併前先修兩項 Minor(各一個 e2e,RED → GREEN):

- Passkey 登入的 429 提示改成「嘗試次數太多,請稍後再試」(上限的名額最久要 5 分鐘才釋出,不再寫死一分鐘;Google 登入被限流的橫幅仍是一分鐘)。
- `PasskeyCard` 清單載入失敗時,錯誤文字旁多一個「重試」鈕,不必離開帳號頁。

留作已知項目(Minor,未修):

- e2e 對「進行中按 Esc 關不掉」的斷言偏弱(緊接著 `toBeVisible`);真正守住的是取消鈕停用那一行。
- 沒有「取消 Face ID 系統視窗」「verify 失敗」後按鈕恢復的 e2e(三條路徑共用同一個 `finally`)。
- `DELETE /api/me` 沒有逾時;請求掛住期間對話框關不掉,要等瀏覽器逾時。
- `/api/auth/google/` 前綴下不存在的子路徑被限流時也回 302(目前只有 start 與 callback)。

已接受(spec 已載明):持續灌爆可讓 Face ID 登入長期不可用(Google 登入不受影響);上限先數再寫非原子;併發登入的計數器分支沒有測試。

### 最終關卡(兩項 Minor 修正後)

```
npm run typecheck   → 兩個 tsc 專案無錯誤
npm run test        → Test Files 78 passed (78) / Tests 437 passed (437)
npm run build       → ✓ built in 455ms
npm run test:e2e    → 49 passed (32.2s)
```

### 部署與驗收

2026-10-02 合併回 main。使用者決定**先不部署**:線上仍是 `65fc3f38`(M3-C)。下次部署時補做 Task 5 的 Step 7 到 9(上限的線上驗證、iPhone Face ID 驗收)。
