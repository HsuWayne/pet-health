# M4-0 M3-C 遺留問題補強 設計文件

日期:2026-10-02
依據:`docs/superpowers/plans/2026-10-01-m3c-passkey-account.md` 執行紀錄的「整體審查與修正」所列未修項目。
前置狀態:M3-C 已部署(版本 `65fc3f38`,main 分支 HEAD `e8204a6`),驗收 1 到 4 項通過。

## 1. 目標與範圍

M4(報告與記帳)拆成三段:M4-0 補強、M4-A 補齊型別與記帳、M4-B 報告。本文件只涵蓋 M4-0:清掉 M3-C 留下的七項程式問題。**不加新功能、不動資料表、不加相依**。

### 1.1 做

| # | 項目 | 性質 |
|---|---|---|
| 1 | `PasskeyCard`、`DeleteAccountDialog` 的 UI 行為測試;`signOutAll` 離線測試 | 補測試 |
| 2 | Worker 測試:有家庭的使用者用 passkey 登入、登入驗證 RP ID 不符、每日 cron 的接線 | 補測試 |
| 3 | 公開的 `POST /api/auth/passkey/options` 加未過期登入 challenge 的總量上限 | 行為修正 |
| 4 | `/api/auth/google/callback` 被限流時導回帳號頁,不回 JSON | 行為修正 |
| 5 | `DeleteAccountDialog` 刪除進行中不可關閉 | 行為修正 |
| 6 | 帳號頁 passkey 登入鈕忙碌防護;`PasskeyCard` 清單載入失敗時註冊鈕停用 | 行為修正 |
| 7 | passkey 登入計數器的 `UPDATE` 加條件 | 加固 |

### 1.2 不做

- M4 的任何功能(型別、記帳、報告)。
- 已接受的限制(M3-C spec 第 12 章)不重新討論:限流偏鬆、登出所有裝置不刪 passkey、`DELETE /api/me` 不需重新驗證、`userVerification: "preferred"`。
- `DeleteAccountDialog` 的成員數快照(見第 5 章)。
- 引入 `@testing-library`。

### 1.3 驗收

1. `npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e` 全過。
2. 部署後連打 `POST /api/auth/passkey/options`,未過期登入 challenge 達 50 筆後回 429(由控制者以 curl 驗證;被 `AUTH_LIMITER` 先擋下的 429 不算,要以 remote D1 的列數停在 50 為準)。
3. iPhone 上 Face ID 登入仍正常,帳號頁「上次使用」時間有更新(使用者驗一次;要在第 2 項的 challenge 過期之後,即 5 分鐘後)。

## 2. 已確認的決定(2026-10-02)

- 分三段,M4-0 先做;依分支政策走 `fix/m3c-hardening` 分支,做完合併回 main 並部署一次。
- 第 3 項採「總量上限」:保留「challenge 存 D1、先刪再驗」的規則,不改成簽章 cookie,不新增 secret。代價是被灌爆時 Face ID 登入暫時不能用;Google 登入與已登入的裝置不受影響。
- 前端 UI 行為測試用 Playwright 加 `page.route` 攔 `/api`,與現有 e2e 一致。

## 3. Worker 端

### 3.1 登入 challenge 總量上限(`worker/auth/passkey.ts`)

- 新常數 `SIGN_IN_CHALLENGE_MAX = 50`(export,測試引用)。
- `passkeyAuthRoutes.post("/options")` 在產生選項前查:

  ```sql
  SELECT count(*) AS n FROM webauthn_challenges WHERE user_id IS NULL AND expires_at > ?
  ```

  `n >= SIGN_IN_CHALLENGE_MAX` 時回 `429 { error: "rate_limited" }`,不寫入、不設 cookie。
- 只算登入 challenge(`user_id IS NULL`);註冊 challenge 需要 session,不受影響也不佔名額。
- 先數再寫不是原子操作,併發時可能略超過 50;這是額度煞車,不需要精確。
- 上限效果:TTL 5 分鐘,每 5 分鐘最多 50 筆,一天最多約 14,400 次寫入(D1 免費額度每天 100,000 列)。
- 查詢走全表掃描;表內列數受上限與每日清理約束,不加索引、不加 migration。
- 前端不改:`AccountPage.passkeySignIn` 已把 429 顯示成「嘗試次數太多,請一分鐘後再試」。

### 3.2 Google callback 限流(`worker/auth/rateLimit.ts`)

常數改為前綴 `GOOGLE_PREFIX = "/api/auth/google/"`,判斷改成 `c.req.path.startsWith(GOOGLE_PREFIX)`。`start` 與 `callback` 都是瀏覽器導航到的路由,被限流時一律 302 到 `${APP_ORIGIN}/more/account?login=rate`。

### 3.3 計數器條件(`worker/auth/passkey.ts`)

```sql
UPDATE passkeys SET counter = ?, last_used_at = ? WHERE credential_id = ? AND counter <= ?
```

第四個參數與第一個同為 `newCounter`。用 `<=` 而非 `<`:同步型 passkey(iCloud 鑰匙圈)的計數器恆為 0,用 `<` 會讓 `last_used_at` 永遠不更新。效果是兩個登入併發時,較舊的計數不會蓋掉較新的。`UPDATE` 沒有改到列時不視為失敗(驗證已通過,照常發 session)。

### 3.4 cron 接線(新檔 `worker/cron.ts`)

把 `scheduled` 內的兩個清理抽到新檔 `worker/cron.ts`(不放在 `worker/index.ts`:入口檔的具名匯出會被 Workers 執行環境當成入口點檢查):

```ts
export function runDailySweeps(env: Env, now: Date): Promise<unknown> {
  return Promise.allSettled([sweepPhotos(env, now), sweepChallenges(env.DB, now)]);
}
```

`worker/index.ts` 的 `scheduled` 改成 `ctx.waitUntil(runDailySweeps(env, new Date()))`。這是唯一為了可測而動的結構。用 `allSettled` 保留現有行為:兩個清理並行,其中一個失敗時另一個仍會被等到跑完。

## 4. 客戶端

### 4.1 `DeleteAccountDialog`(`src/components/account/DeleteAccountDialog.tsx`)

- `busy` 時「取消」鈕 `disabled`。
- `Dialog` 的 `onOpenChange` 在 `busy` 且要關閉時直接 return(Esc 與點外面都走這條)。
- 成功或 401 時 `confirm()` 內部呼叫的 `close()` 不經 `onOpenChange` 的防護,照常關閉。

### 4.2 `AccountPage`(`src/pages/more/AccountPage.tsx`)

`passkeySignIn` 加 `passkeyBusy` state:進入時設 true,`finally` 設 false;按鈕 `disabled={passkeyBusy}`。

### 4.3 `PasskeyCard`(`src/components/account/PasskeyCard.tsx`)

註冊鈕 `disabled={busy || loadError}`。清單載入失敗代表離線或 session 有問題,此時註冊必然失敗;既有的「需要連線才能管理 Passkey」文字已說明原因。

## 5. 接受的限制(新增)

`DeleteAccountDialog` 的成員數是開啟對話框時的快照。要不要連家庭一起刪由伺服器在刪除當下判定;對話框文字只在「開著對話框的期間有人加入或離開」時過時。不加輪詢。

## 6. 測試

### 6.1 Worker(`worker/test/`,沿用 `harness.ts` 與 `softAuthenticator.ts`)

`passkey-login.test.ts` 新增:
- 有家庭的使用者用 passkey 登入,回傳的 account 帶該家庭。
- RP ID 不符的 assertion → 400 `passkey_failed`。
- 未過期登入 challenge 達 `SIGN_IN_CHALLENGE_MAX` → 429 `rate_limited`,列數不增加,回應不帶 challenge cookie;已過期的列與註冊 challenge(`user_id` 非空)不計入。
- 計數器:counter 為 0 的 passkey 登入後 `last_used_at` 有更新(守住 `<=`)。併發時較舊計數不覆蓋的分支只在兩個請求交錯時出現,測試內無法穩定重現,不寫單元測試。

`rate-limit.test.ts` 新增:Google callback 被限流 → 302 到 `/more/account?login=rate`。

新檔 `cron.test.ts`:`runDailySweeps` 清掉過期 challenge、保留未過期的(證明接線)。

### 6.2 客戶端單元(`src/sync/account.test.ts`)

`signOutAll` 離線:`endSession` 只吞 401,網路錯誤往外丟;斷言丟出 `NetworkError`、狀態仍為 `ready`、快取保留。

### 6.3 e2e(`tests/e2e/`,`page.route` 攔 `/api`)

`PasskeyCard`:
- 清單顯示兩把;刪除一把後清單更新。
- `register/options` 回 409 `passkey_limit` → 「最多 10 把,請先刪除不用的」。
- 已註冊過:`addInitScript` 讓 `navigator.credentials.create` 丟 `InvalidStateError` → 「這台裝置已經註冊過了」。
- `GET /api/passkeys` 失敗 → 顯示「需要連線才能管理 Passkey」且註冊鈕停用。

`DeleteAccountDialog`:
- `DELETE /api/me` 延遲回應期間:取消鈕停用、按 Esc 對話框仍在;回應後關閉並出現成功提示。
- `DELETE /api/me` 回 401 → 「登入已過期,請重新登入後再刪除」。
- `DELETE /api/me` 斷線失敗 → 對話框留著,取消鈕恢復可按。

passkey 登入鈕:`/api/auth/passkey/options` 延遲回應期間按鈕停用。

e2e 環境若 `passkeySupported()` 為 false(preview 是 http://localhost,屬安全環境,預期為 true),實作時先確認;為 false 則以 `addInitScript` 補 `PublicKeyCredential`。

### 6.4 每個任務的關卡

typecheck、unit、build 過了才 commit;動到 UI 的任務再加 e2e。

## 7. 計畫順序(給 writing-plans 的骨架)

1. Worker:challenge 上限 + 測試。
2. Worker:Google callback 限流、計數器條件 + 測試。
3. Worker:`runDailySweeps` 與測試(有家庭登入、RP ID 不符兩個補測併入第 2 項)。
4. 客戶端:e2e 先行,三個元件修正 + `signOutAll` 離線測試。
5. 文件、合併、部署、驗收。

## 8. 使用者要做的事

- `npm run deploy`(或由控制者執行,視當時授權)。
- iPhone:更新 PWA 後用 Face ID 登入一次,確認成功且「上次使用」更新。

仍欠的人工驗收(不屬本期,列此備忘):M3-C 驗收 5、6(需第二個 Google 帳號);M3-B 驗收 4(2026-10-03 03:17 cron 後照片用量應降到約 0.3 MB);第二家庭隔離(朋友測)。

## 9. 文件同步

- `CLAUDE.md` 帳號規則補一句:公開的登入 challenge 有總量上限 `SIGN_IN_CHALLENGE_MAX`;每日清理由 `worker/cron.ts` 的 `runDailySweeps` 統一啟動,新增清理項目加在這裡。
- 規劃文件 v3 第 9 章 M4 加上三段拆分說明。
- M3-C 計畫執行紀錄的未修項目標註「於 M4-0 處理」。

## 10. 下一步

M4-0 計畫定案後,另開討論 M4-A(補齊型別與記帳),再 M4-B(報告)。
