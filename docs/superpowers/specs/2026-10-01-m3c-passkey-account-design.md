# M3-C Passkey 與帳號管理 設計文件

日期:2026-10-01
規劃文件依據:`docs/specs/狗狗健康記錄App-規劃文件-v3.md` 第 9(M3-C)、16.4、16.5、16.7、16.9 章。
前置狀態:M3-B 已部署(版本 `9f312701`,main 分支 HEAD `1f14acb`),驗收 6 項過 5 項;第 4 項(2026-10-02 03:17 Cron 後用量下降)待使用者回報,不影響本期。第二家庭隔離(M3-A 驗收第 4 項)仍延後給朋友測。

## 1. 目標與範圍

把帳號這一塊補齊到可以對外開放的程度:用 Face ID 登入、能一次登出所有裝置、能自己刪除帳號、登入路由有速率限制、沒有邀請的人不能自己建家庭。Google 登入仍是身分錨點;**不登入時 App 與現在完全相同**,Passkey 不可用時功能不減。

### 1.1 做

- Passkey(WebAuthn):已登入狀態下註冊;未登入時用 Passkey 登入(discoverable credential,不輸入 Email);帳號頁列出已註冊的 Passkey 並可單筆刪除。
- 登出所有裝置:`POST /api/auth/logout-all`。
- 刪除帳號:`DELETE /api/me`;最後一名成員時一併刪除家庭與照片。
- 登入路由速率限制:`/api/auth/*` 與 `/api/invites/*`,每 IP 每 60 秒 20 次。
- 建家庭政策:沒有家庭的人只能經「建立新家庭」邀請建立;`ADMIN_EMAILS` 名單內的人可直接建。
- 實測關卡(第 8 章):WebAuthn 套件在正式 Worker 的 CPU 耗時、免費方案是否接受 `ratelimits` 綁定、iOS 主畫面 Web App 內 Passkey 是否可用。

### 1.2 不做

- Passkey 自動填入(conditional UI)、Passkey 改名。
- 開 App 就要求 Face ID 的 App 鎖(上架版功能)。
- 列出與個別撤銷 session(只有「這台」與「全部」)。
- 刪除帳號時清空本機資料(本機資料保留,可另按「清空本機資料」)。
- 請求數額度提示(規劃文件 16.7 最後一點)。

### 1.3 驗收

1. iPhone 註冊 Passkey → 登出 → 用 Face ID 登入,同步恢復(主畫面或 Safari,依關卡 G4 結果)。
2. 帳號頁清單顯示該 Passkey 與上次使用時間;刪除後無法再用它登入。
3. 桌面按「登出所有裝置」→ iPhone 下一次同步跳「登入已過期」,本機資料仍在。
4. 一分鐘內連續打登入路由超過 20 次出現「嘗試次數太多」,一分鐘後恢復。

**延後(需要第二個 Google 帳號,等朋友測;功能照做,由 Worker 測試涵蓋):**

5. 非管理者帳號登入後看不到「建立我的家庭」;用「建立新家庭」邀請可以建。
6. 刪除帳號:有其他成員時家庭保留;最後一名成員時伺服器上的家庭資料清空;再登入是全新帳號。

## 2. 已確認的決定(2026-10-01)

| 題目 | 決定 |
|---|---|
| 這一期包多大 | 五項全做:Passkey、登出所有裝置、刪除帳號、速率限制、建家庭政策 |
| 建家庭政策 | 邀請 + 管理者名單:`POST /api/households` 只允許 Email 在 `ADMIN_EMAILS` 內的人;其他人走「建立新家庭」邀請。`ADMIN_EMAILS` 設成 `*` 代表任何登入者都能建(日後上架開放時只改設定) |
| 刪除帳號、最後一名成員 | 一併刪除家庭與照片;對話框明講並要求輸入「刪除」;本機資料保留 |
| Passkey 管理 | 清單 + 單筆刪除;名稱由 User-Agent 自動推出,不可改 |
| WebAuthn 驗證 | `@simplewebauthn/server` 與 `@simplewebauthn/browser` 14.x,不加 `nodejs_compat`;退路是自寫 WebCrypto ES256 驗證(關卡 G2) |
| 速率限制 | Workers `ratelimits` 綁定;退路是 D1 計數表(關卡 G1)。KV 不用(每天 1,000 次寫入,與照片上傳共用) |
| Challenge 存放 | D1 表 `webauthn_challenges`,5 分鐘到期、驗證時即刪;challenge 的 id 放短效 HttpOnly cookie |
| 登出所有裝置 | 包含這一台;Passkey 不清 |
| 刪除帳號連帶 | 該使用者的 Passkey、session、challenge、他建立的全部邀請一併刪除 |
| 需要第二個 Google 帳號的驗收 | 先不驗,功能照做 |
| 執行順序 | 伺服器 Passkey 與速率限制先做並部署成實測關卡,通過後才做完整 UI |

查證來源(2026-10-01):SimpleWebAuthn 14.0.3 的 `generate*Options` 在專案的 Miniflare(`compatibilityDate 2026-09-17`、無 `nodejs_compat`)實測可跑,完整簽章驗證與 CPU 耗時未驗;`ratelimits` 綁定 2025-09-19 GA,Miniflare 選項同名且實測可用,免費方案是否可用官方文件未寫;`workers.dev` 在 Public Suffix List 上;iOS 主畫面 Web App 內的 WebAuthn 沒有官方說法。

## 3. 資料模型

### 3.1 伺服器:D1 migration `0004_passkeys.sql`

```sql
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

- `credential_id`、`public_key` 為 base64url 字串;`transports` 為 JSON 陣列字串或 NULL。
- `webauthn_challenges.user_id`:註冊時是發起者的 `users.id`,登入時 NULL。
- userHandle 用 `users.id` 的 UTF-8 位元組(隨機值、不含個資、小於 64 bytes),不加欄位。
- 客戶端 Dexie 不變,備份格式不變。

### 3.2 共用常數與型別(`src/domain/sync/types.ts`)

```ts
export const PASSKEY_MAX = 10; // per user
export interface PasskeyInfo { id: string; label: string; createdAt: string; lastUsedAt?: string }
// AccountUser 加:
canCreateHousehold?: boolean; // absent only in an account cache written before M3-C
```

`src/domain/sync/deviceLabel.ts`:`deviceLabel(userAgent: string | undefined): string`,純函式,回 `iPhone`、`iPad`、`Mac`、`Windows`、`Android` 或 `其他裝置`;Worker 以相對路徑引用。

### 3.3 Worker 環境

- `Env` 加 `AUTH_LIMITER: RateLimit`(`@cloudflare/workers-types` 的型別)與 `ADMIN_EMAILS?: string`。
- `wrangler.jsonc` 加:

```jsonc
"ratelimits": [{ "name": "AUTH_LIMITER", "namespace_id": "1001", "simple": { "limit": 20, "period": 60 } }]
```

- `ADMIN_EMAILS` 是逗號分隔的 Email,以 `wrangler secret put ADMIN_EMAILS` 設定(Email 不進 git);本機放 `.dev.vars`,`.dev.vars.example` 加一行範本。比對時去空白、轉小寫;未設定視為空名單。整個值(去空白後)等於 `*` 時代表不限制:任何登入者都可直接建家庭;`*` 只在單獨出現時有效,與 Email 混寫時當成一般項目(不會比對成功)。
- RP ID = `new URL(APP_ORIGIN).hostname`(正式環境是完整 hostname `pet-health.pet-health.workers.dev`);`expectedOrigin` = `APP_ORIGIN`;`rpName` = `寵物健康記錄`。本機 `http://localhost:5173` 是安全環境,WebAuthn 可用。

## 4. Worker API

### 4.1 目錄

```
worker/
  auth/
    passkey.ts      # passkeyRoutes (session required), passkeyAuthRoutes (public)
    rateLimit.ts    # authRateLimit middleware
    account.ts      # logout-all, DELETE /api/me
    session.ts      # existing; adds canCreateHousehold
  households/
    model.ts        # existing; adds householdTeardown (shared delete-household statements)
    routes.ts       # existing; POST / gains the policy check, DELETE / uses householdTeardown
  migrations/0004_passkeys.sql
  index.ts          # existing; the daily cron also calls sweepChallenges (exported by auth/passkey.ts)
```

`worker/app.ts` 只加掛載;公開端點清單多 `/api/auth/passkey/*`。

### 4.2 Challenge(`worker/auth/passkey.ts` 內部)

- `CHALLENGE_TTL_MS = 5 * 60 * 1000`;cookie 名稱 `wa_challenge`,`HttpOnly`、`SameSite=Lax`、`secure` 規則同 session cookie、`path=/api`、`maxAge` 300。
- 產生:`INSERT INTO webauthn_challenges`,id 用 `randomToken()`,把 id 寫進 cookie。
- 取用(verify 時):以 cookie 的 id 執行 `DELETE ... WHERE id = ? RETURNING challenge, user_id, expires_at`,**先刪再驗**;沒有列、已過期、或 `user_id` 與預期不符(註冊要等於 session 使用者,登入要是 NULL)一律失敗。無論成敗都清 cookie。
- 每日 Cron:`sweepChallenges(db, now)`(`worker/auth/passkey.ts` 匯出,`worker/index.ts` 的 `scheduled` 與 `sweepPhotos` 一起呼叫)執行 `DELETE FROM webauthn_challenges WHERE expires_at < ?`。

### 4.3 Passkey 註冊與管理(`/api/passkeys`,全部 `requireSession`)

| 端點 | 行為 |
|---|---|
| `POST /register/options` | 已有 `PASSKEY_MAX` 把 → 409 `passkey_limit`。呼叫 `generateRegistrationOptions`:`rpName`、`rpID`、`userName` = Email、`userDisplayName`、`userID` = `users.id` 的位元組、`attestationType: "none"`、`excludeCredentials` = 該使用者既有的、`authenticatorSelection: { residentKey: "required", userVerification: "preferred" }`;存 challenge;回 options JSON |
| `POST /register/verify` | body 是瀏覽器的註冊回應。取用 challenge → `verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin, expectedRPID, requireUserVerification: false })`;寫入 `passkeys`(`label = deviceLabel(User-Agent)`),INSERT 語句自帶「該使用者少於 `PASSKEY_MAX` 把」的條件;回 201 與 `PasskeyInfo` |
| `GET /` | 該使用者的 `PasskeyInfo[]`,依 `created_at` 排序 |
| `DELETE /:id` | `DELETE FROM passkeys WHERE credential_id = ? AND user_id = ?`;0 列 → 404 `not_found`;否則 204 |

### 4.4 Passkey 登入(`/api/auth/passkey`,公開、有速率限制)

| 端點 | 行為 |
|---|---|
| `POST /options` | `generateAuthenticationOptions({ rpID, allowCredentials: [], userVerification: "preferred" })`;存 challenge(`user_id` NULL);回 options JSON |
| `POST /verify` | 取用 challenge → 以 `response.id` 查 `passkeys` → `verifyAuthenticationResponse({ response, expectedChallenge, expectedOrigin, expectedRPID, credential: { id, publicKey, counter, transports }, requireUserVerification: false })` → 更新 `counter`、`last_used_at` → `createSession` + `setSessionCookie` → 回 `AccountInfo`(同 `GET /api/me`) |

任何一步失敗(沒有 challenge、查不到 credential、驗證丟例外或 `verified` 為 false)一律回 400 `passkey_failed`,不區分原因;細節只進 `console.error`。counter 的 0 → 0 由套件容忍,不另寫邏輯。

### 4.5 登出所有裝置與刪除帳號(`worker/auth/account.ts`,`requireSession`)

- `POST /api/auth/logout-all`:`DELETE FROM sessions WHERE user_id = ?`、清 cookie、204。
- `DELETE /api/me`:單一 D1 batch,依序:
  1. 若使用者有家庭:`householdTeardown(db, householdId, userId, now)` 的語句。
  2. `DELETE FROM passkeys WHERE user_id = ?`
  3. `DELETE FROM sessions WHERE user_id = ?`
  4. `DELETE FROM webauthn_challenges WHERE user_id = ?`
  5. `DELETE FROM invites WHERE created_by = ?`
  6. `DELETE FROM users WHERE id = ?`

  然後清 cookie、204。之後同一個 Google 帳號登入會建立新的 `users` 列。

**`householdTeardown`(`worker/households/model.ts`)** 回傳一組語句:標記照片 `deleted_at`、刪 `sync_rows`、`sync_unique`、家庭的邀請、`households` 列。每一句都帶同一個 guard:

```sql
NOT EXISTS (SELECT 1 FROM users WHERE household_id = ? AND id <> ?)
```

也就是「除了這個使用者之外沒有別的成員」才生效。家庭還有別人時這些語句全部不動,使用者列照樣被刪(等於離開);檢查與刪除之間有人剛加入也不會誤刪家庭。

`DELETE /api/households` 改用同一組語句,再加原有的 `UPDATE users SET household_id = NULL ...`(同樣帶 guard);既有的 409 `not_last_member` 預檢保留,batch 後若 `households` 那句 `changes === 0` 也回 409。對外行為不變。

### 4.6 建家庭政策

- `canCreateHousehold(env, email)`:Email(去空白、轉小寫)在 `ADMIN_EMAILS` 內,或 `ADMIN_EMAILS` 為 `*`。
- `POST /api/households`:不符合 → 403 `invite_required`(在 `already_in_household` 檢查之後)。
- `loadAccount` 多一個參數帶入結果,`user.canCreateHousehold` 一律回傳。
- `POST /api/invites/:token/accept` 不變:發邀請本來就要求發的人在家庭裡(`inviteManageRoutes` 的 `requireHousehold`)。

### 4.7 速率限制(`worker/auth/rateLimit.ts`)

```ts
export const authRateLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  const key = c.req.header("CF-Connecting-IP") ?? "unknown";
  const { success } = await c.env.AUTH_LIMITER.limit({ key });
  if (success) return next();
  if (c.req.path === "/api/auth/google/start") return c.redirect("/more/account?login=rate");
  return c.json({ error: "rate_limited" }, 429);
};
```

- 掛在 `/api/auth/*` 與 `/api/invites/*`,在 `requireSession` 之前。
- 一個 IP 一個計數(不分路由)。一次 Google 登入用 2 次、一次 Passkey 登入用 2 次,20 次 / 60 秒對家用足夠。
- 綁定的計數是每個 Cloudflare 機房各一份、最終一致,不是精確計數;目的只是擋暴力嘗試。

### 4.8 錯誤碼一覽(新增)

| HTTP | `error` | 何時 |
|---|---|---|
| 400 | `passkey_failed` | Passkey 註冊或登入驗證失敗(不區分原因) |
| 403 | `invite_required` | 非管理者呼叫 `POST /api/households` |
| 409 | `passkey_limit` | 已有 `PASSKEY_MAX` 把 |
| 429 | `rate_limited` | 超過速率限制 |

## 5. 客戶端

### 5.1 `src/platform/passkey.ts`

- `passkeySupported(): boolean`:`window.PublicKeyCredential` 是否存在。
- `createPasskey(optionsJSON)`、`getPasskey(optionsJSON)`:動態 import `@simplewebauthn/browser`,呼叫 `startRegistration({ optionsJSON })` / `startAuthentication({ optionsJSON })`。
- 使用者取消或逾時(`NotAllowedError`、`AbortError`)回 `null`;其他例外照丟。

### 5.2 `accountStore`(`src/sync/account.ts`)

| 動作 | 行為 |
|---|---|
| `signInWithPasskey()` | `POST /api/auth/passkey/options` → `getPasskey` → 取消則回 `false`;否則 `POST /api/auth/passkey/verify`,把回來的 `AccountInfo` 寫進帳號快取並 `set(fromInfo(info))`,回 `true`。同步引擎經既有訂閱啟動 |
| `signOutAll()` | 與 `signOut()` 相同,端點換成 `/api/auth/logout-all`(共用一個內部函式,沿用 `signingOut` 旗標) |
| `deleteAccount()` | `api.delete("/api/me")`(包在 `signingOut` 內,過程中其他請求的 401 不跳「登入已過期」)→ 清帳號快取 → `signedOut`。與登出不同,刪除請求本身拿到 401 不算成功:照丟給對話框,提示「登入已過期,請重新登入後再刪除」。本機資料與 `syncHouseholdId` 不動 |

Passkey 的註冊、清單、刪除不是帳號狀態,由 `PasskeyCard` 直接經 `api` 與 `platform/passkey` 呼叫。

### 5.3 帳號頁 `src/pages/more/AccountPage.tsx`

| 狀態 | 改動 |
|---|---|
| 共通 | `?login=rate` 顯示「嘗試次數太多,請一分鐘後再試。」 |
| `signedOut` | 「用 Google 登入」下方加「用 Face ID / Passkey 登入」(`passkeySupported()` 為真才顯示)。失敗 toast「Face ID 登入失敗,請改用 Google 登入」;429 toast「嘗試次數太多,請一分鐘後再試」;取消不提示 |
| `noHousehold` | `user.canCreateHousehold === false` 時不顯示「建立我的家庭」表單,改顯示「需要家人或朋友的邀請連結才能建立家庭。」。欄位不存在(舊快取)時照舊顯示;伺服器回 403 `invite_required` 時 toast 同一句 |
| `noHousehold`、`ready` | 加 `PasskeyCard`;登出卡多「登出所有裝置」(`ConfirmDialog`:「所有裝置都會登出,包含這一台;各裝置上的資料保留。」);最下方多「刪除帳號」開 `DeleteAccountDialog` |

### 5.4 新元件(`src/components/account/`)

**`PasskeyCard.tsx`**

```
+-- Face ID / Passkey ---------------+
| iPhone                             |
| 10/05 註冊 · 上次使用 10/12  [刪除] |
| Windows                            |
| 10/06 註冊 · 尚未使用        [刪除] |
|                                    |
| [ 用 Face ID 登入這台裝置 ]        |
+------------------------------------+
```

- 掛載時 `GET /api/passkeys`;失敗(離線或錯誤)顯示「需要連線才能管理 Passkey」,不擋頁面其他部分。
- 註冊:`POST /api/passkeys/register/options` → `createPasskey` → `POST /register/verify` → 重新載入清單,toast「已註冊,下次可用 Face ID 登入」。409 `passkey_limit` toast「最多 10 把,請先刪除不用的」。
- 刪除經 `ConfirmDialog`(「刪除後不能再用它登入;裝置上的 Passkey 要到系統的密碼設定裡另外移除。」)。
- `passkeySupported()` 為假時整張卡不顯示。關卡 G4 不通過時,`isStandalone() && isIos()` 也不顯示(見第 8 章)。
- 刪除鈕與註冊鈕觸控目標 ≥ 44px;圖示用 lucide-react;375px 寬不水平捲動。

**`DeleteAccountDialog.tsx`**(做法比照 `WipeLocalDialog`)

- `ready` 狀態打開時查 `GET /api/households/members`;`noHousehold` 不查。
- 文案:
  - 沒有家庭:「帳號會從伺服器刪除。」
  - 還有其他成員:「你會離開『<家庭名>』,家庭的資料留給其他成員。」
  - 最後一名成員:「你是最後一名成員,雲端上的家庭資料與照片會一起刪除,家人的行事曆訂閱也會失效,無法復原。建議先匯出備份。」
  - 共通:「這台手機上的資料會保留。」
- 輸入框要打「刪除」才能按確認;成員數查不到(離線)時不能送出並顯示「需要連線才能刪除帳號」。
- 成功 toast「帳號已刪除,資料仍在這台手機上」。

### 5.5 其他裝置

登出所有裝置或刪除帳號後,其他裝置下一次請求拿到 401,走既有的 `accountStore.expire()`:toast「登入已過期,請重新登入」、同步停止、本機資料保留。不加程式。

### 5.6 文案

`src/pages/more/PrivacyPage.tsx`:「資料存在哪裡」更正為照片也會上傳到 Cloudflare(原文「照片目前只在手機上」自 M3-B 起已不正確;2026-10-01 使用者確認一併更正);登入方式補「也可以註冊 Face ID / Passkey,伺服器只存公鑰」;「怎麼帶走或刪除」補「『帳號與同步』可以刪除帳號」。

## 6. 錯誤處理與邊界

| 情境 | 行為 |
|---|---|
| 裝置上沒有這個網站的 Passkey 就按登入 | 系統面板由使用者取消 → `getPasskey` 回 `null` → 不提示 |
| 同一個 challenge 用兩次 | 第二次查不到列 → 400 `passkey_failed` |
| 註冊中途換了登入帳號 | challenge 的 `user_id` 與 session 不符 → 400 `passkey_failed` |
| 同一台重複註冊 | `excludeCredentials` 讓瀏覽器擋下;iOS 17.4 起有已知問題可能擋不住(WebKit bug 270553),此時多一列,使用者可自行刪除。瀏覽器擋下時(`InvalidStateError`)toast「這台裝置已經註冊過了」 |
| 伺服器已刪除的 Passkey 仍留在裝置上 | 登入時查不到 credential → 400 → toast 引導改用 Google |
| 刪除帳號後,另一台裝置還有舊 session | session 列已刪 → 401 → 既有的過期流程 |
| 刪除帳號當下有 push 在進行 | 家庭被刪時 `households` 列不存在,push 的 nonce guard 不成立,不會寫入孤兒列(既有機制) |
| 管理者名單內的人刪除家庭後 | 仍可自己重建 |
| 非管理者刪除家庭後 | 回到 `noHousehold`,要等別人的邀請;刪除家庭的對話框不另加警語(本期只有使用者一人是最後一名成員) |
| `ADMIN_EMAILS` 未設定 | 沒有人能直接建家庭;部署前由使用者設定(第 10 章) |
| `ADMIN_EMAILS` 為 `*` | 任何登入者都能直接建家庭;用於日後開放,本期正式環境不這樣設 |
| 沒有 `CF-Connecting-IP` | 用固定 key `unknown`(測試與本機) |
| 換自訂網域 | RP ID 改變,所有 Passkey 失效,需重新註冊;Google 登入不受影響(接受的限制) |

## 7. 測試

### 7.1 Worker(Miniflare-as-library,`worker/test/`)

- `harness.ts` 加 `ratelimits` 綁定 `AUTH_LIMITER`(預設上限調高到 1000,避免同一測試檔的多次登入請求互相影響;速率限制測試以 `createTestEnv({ authLimit: 3 })` 壓低上限,正式的 20 只存在於 `wrangler.jsonc`)與 `ADMIN_EMAILS`(預設 `*`,政策測試逐案覆寫)。
- `softAuthenticator.ts`(測試 helper):用 WebCrypto 產 ES256 金鑰,組出 `fmt: "none"` 的註冊回應與登入回應(含一個只夠用的最小 CBOR 編碼)。真正的 SimpleWebAuthn 驗證路徑因此在測試裡執行(已於 2026-10-01 以 14.0.3 實跑確認)。Worker 測試在 Node 執行,Miniflare 只提供 D1、KV 與速率限制綁定,所以這不能證明套件在 Workers 執行環境可用;那由關卡 G2 回答。
- `passkey.test.ts`:註冊成功;challenge 重放被拒;過期 challenge;別人 session 的 challenge;origin 不符;RP ID 不符;登入成功並更新 `counter` 與 `last_used_at`、拿到可用的 session;未知 credential;第 11 把被拒;刪除別人的 Passkey 回 404;未登入打 `/api/passkeys/*` 回 401。
- `rate-limit.test.ts`:第 21 次回 429;`/api/auth/google/start` 超限重導向 `?login=rate`;沒有 header 時用 fallback key;`/api/sync/*`、`/api/me` 不受限。
- `account.test.ts`:logout-all 讓同一使用者的兩個 session 都失效、別人的不受影響;刪除帳號(無家庭 / 有其他成員 / 最後一名成員)三種情況的表內容;Passkey、session、邀請、`users` 列都不見;重新登入得到新使用者;另一個家庭的資料完全不變。
- `households.test.ts` 增補:非管理者 403 `invite_required`;管理者 201;經「建立新家庭」邀請仍可建;`/api/me` 的 `canCreateHousehold`;`ADMIN_EMAILS` 的大小寫與空白;`ADMIN_EMAILS` 為 `*` 時任何登入者 201 且 `canCreateHousehold` 為 true,`*` 與 Email 混寫時名單外的人仍是 403;`DELETE /api/households` 既有案例照過。
- `passkey-login.test.ts` 含 `sweepChallenges`:過期 challenge 被清、未過期的保留。

### 7.2 客戶端(vitest)

- `src/domain/sync/deviceLabel.test.ts`:各平台 UA 與未知 UA。
- `src/platform/passkey.test.ts`:取消轉 `null`、其他例外照丟、`passkeySupported`。
- `src/sync/account.test.ts` 增補:`signInWithPasskey`(成功、取消、400、429、離線)、`signOutAll`、`deleteAccount`(不跳「登入已過期」)。

### 7.3 e2e(Playwright,build + preview,無 Worker)

未登入的帳號頁:375px 無水平捲動;`PublicKeyCredential` 存在時顯示 Passkey 登入鈕。

### 7.4 每個 task 的關卡

`npm run typecheck`、`npm run test`、`npm run build` 全過才 commit;動到 UI 的 task 另跑 `npm run test:e2e`。

## 8. 實測關卡

伺服器的 Passkey 與速率限制(含測試)以及前端的 `PasskeyCard` 與登入鈕完成後,部署到正式環境實測。這些是正式程式碼,不是用完即丟的 spike。回退目標:版本 `9f312701`(migration 0004 只新增表,回退不需要動 D1)。

| # | 實測 | 做法 | 通過 | 不通過 |
|---|---|---|---|---|
| G1 | 免費方案接受 `ratelimits` 綁定 | `npm run deploy` 成功;連打 `/api/auth/passkey/options` 25 次出現 429 | 維持綁定 | 改 D1 計數表(新 migration + Cron 清理) |
| G2 | SimpleWebAuthn 驗證不超過免費方案 CPU 上限 | 桌面 Chrome 註冊與登入各 5 次,`wrangler tail` 沒有 exceeded CPU 的失敗 | 維持套件 | 改自寫 WebCrypto ES256 驗證 |
| G3 | iPhone Safari 分頁註冊與登入 | 使用者操作,同時看 `wrangler tail` | 繼續 | 停下來查原因、重新規劃 |
| G4 | iPhone 主畫面 Web App 內註冊與登入 | 同上,在主畫面 App 內 | Passkey UI 照常顯示 | `isStandalone() && isIos()` 時隱藏 `PasskeyCard` 與登入鈕,帳號頁加一行「Face ID 登入請在 Safari 使用」 |
| G5 | Safari 註冊的 Passkey 能否在主畫面登入 | G3 註冊後到主畫面登入 | 文案不提差異 | `PasskeyCard` 加一行「Safari 與主畫面要各自註冊」 |

G1 或 G2 不通過屬於本 spec 的假設不成立:停下來,把退路補進本文件並經使用者確認後再繼續。G4、G5 的兩種結果都已在本文件定義,照表處理即可。

## 9. 計畫順序(給 writing-plans 的骨架)

1. 相依與設定:安裝 `@simplewebauthn/server`、`@simplewebauthn/browser`;migration 0004;`Env`、`wrangler.jsonc` 的 `ratelimits`、`.dev.vars.example`;harness;共用型別與 `deviceLabel`。
2. `authRateLimit` middleware 與掛載。
3. Passkey 註冊與管理路由(含 `softAuthenticator` helper)。
4. Passkey 登入路由;Cron 清 challenge。
5. `platform/passkey.ts`、`accountStore.signInWithPasskey`、`PasskeyCard`(清單、註冊、刪除)與帳號頁的 Passkey 登入鈕。
6. **實測關卡 G1 至 G5**(部署;使用者操作)。
7. `householdTeardown`、logout-all、`DELETE /api/me`。
8. 建家庭政策與 `canCreateHousehold`。
9. 其餘 UI:`DeleteAccountDialog`、登出所有裝置、建家庭政策的帳號頁狀態、隱私頁文案;關卡 G4 / G5 不通過時的調整;e2e。
10. 文件同步(第 11 章);部署與驗收。

## 10. 使用者要做的事(集中列出)

- 實測關卡前:`npx wrangler secret put ADMIN_EMAILS`(填自己的 Gmail);本機 `.dev.vars` 加同一行。
- 關卡 G3 至 G5:iPhone 在 Safari 分頁與主畫面 App 各操作一次註冊與登入。
- 兩次 `npm run deploy`(關卡一次、完成後一次)。
- 驗收第 1 至 4 項。第 5、6 項等朋友的 Google 帳號(需先加進 OAuth 測試使用者名單)。

## 11. 文件同步

- 規劃文件:§9 M3-C 段改成本 spec 的範圍與驗收;§16.4 的 Passkey 與 Session 小節(「登出所有裝置」標成 M3-C、補 challenge 與 `DELETE /api/me`);§16.3 資料表補 `webauthn_challenges`、`passkeys.label`;§16.5 補管理者名單;§16.7 速率限制的實際路徑;§16.8 刪除方式補刪除帳號;§16.9 第 2、3 項填實測結果。
- `CLAUDE.md`:公開端點清單加 `/api/auth/passkey/*`;加一條 Passkey 規則(WebAuthn 只經 `src/platform/passkey.ts`;challenge 單次使用;`householdTeardown` 是刪家庭語句的唯一來源);`ADMIN_EMAILS` 與 `AUTH_LIMITER`。
- 計畫檔結尾的執行紀錄。

## 12. 接受的限制

- 速率限制不是精確計數(每機房各一份、最終一致)。
- Passkey 名稱只有裝置類別,同類型兩台裝置靠註冊日期分辨。
- 伺服器刪除 Passkey 不會移除裝置上的那一把。
- 換網域後 Passkey 全部失效。
- 刪除帳號不清本機資料;重新登入後若加入別的家庭,由既有的 `householdChanged` 流程處理。
- 驗收第 5、6 項延後,這段期間只靠 Worker 測試保證。

## 13. 下一步

M3 到此結束。接下來是 M4(報告與記帳),另寫 spec。
