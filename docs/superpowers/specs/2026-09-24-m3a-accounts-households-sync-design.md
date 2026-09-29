# M3-A 帳號、家庭與同步 設計文件

日期:2026-09-24
規劃文件依據:`docs/specs/狗狗健康記錄App-規劃文件-v3.md` 第 6.7、7.2、8.4、9(M3)、16 章。
前置狀態:M0、M1、M2 已完成並部署(main 分支 HEAD `bd85443`);M2 手機驗收只剩「隔天早上的逾期群組」未測。

## 1. 目標與範圍

讓家人(與受邀的朋友)在各自的手機上看到同一批寵物紀錄、排程與待辦打勾;使用者 iPhone 上 M1、M2 累積的本機資料整批上傳,不重打。App 維持本機優先:Dexie 仍是主要資料庫,伺服器只做同步;**不登入時 App 與現在完全相同**。

M3 依 2026-09-24 的決定拆成兩段。本文件只涵蓋 **M3-A**;M3-B(第 14 章)另寫 spec。

### 1.1 做

- Worker API 骨架:Hono、D1 migration、session 中介層;部署流程加 remote migration。
- Google 登入(授權碼流程)、session cookie、登出這台裝置、`GET /api/me`。
- 家庭:建立、兩種邀請連結(加入我的家庭 / 建立新家庭)、待接受邀請與撤銷、成員列表、離開家庭、刪除家庭(最後一名成員)。
- 同步:`pets`、`records`、`schedules` 三張表的 dirty 追蹤、push / pull、`rev` 游標、last-writer-wins、`occurrenceKey` 伺服器端去重、首次整批上傳、加入既有家庭時「併入 / 先清空本機」。
- 同步狀態指示(已同步 / 待上傳 N 筆 / 離線 / 同步失敗)、「立即同步」。
- 清空本機資料(新功能)。
- 固定訂閱網址 `/ics/<家庭代碼>`,由 Worker 從 D1 即時產生;「重設訂閱網址」。
- 頁面:帳號與同步、家庭與成員、加入頁 `/join/:token`、關於與隱私。
- 上架預留兩項:session 同時接受 cookie 與 `Authorization: Bearer`;OAuth `state` 帶回程欄位。

### 1.2 不做(M3-B 或更晚)

- 照片 blob 的上傳與下載、R2、照片配額(M3-B)。
- Passkey / Face ID 登入、登出所有裝置、刪除帳號 `DELETE /api/me`(M3-B)。
- 登入路由的速率限制(M3-B)。
- `settings` 表同步(目前所有鍵都是裝置層級)。
- 移除其他成員、角色權限、多家庭。
- Web Push(M6)。

### 1.3 驗收(規劃文件 S5,外加三項)

1. 兩端(iPhone + 桌面瀏覽器)登入同一家庭,互相看得到對方的紀錄與待辦打勾。
2. 飛航模式下記錄 5 筆,恢復連線後 30 秒內出現在另一端。
3. 用邀請連結讓第二個 Google 帳號建立自己的家庭,兩個家庭互不可見。
4. iPhone 上既有測試資料在建立家庭後整批上傳,桌面端看得到。
5. 固定訂閱網址在 iOS 行事曆訂閱後,改一個排程的時間,行事曆重抓後更新,不需重訂。
6. 刪除家庭後,兩端清空本機,再建新家庭可從零開始。

## 2. 已確認的決定(2026-09-24)

| 決定 | 內容 |
|---|---|
| 拆段 | M3-A(本文件)先做可獨立上線的主線;M3-B 做照片、Passkey、刪除帳號、速率限制 |
| 登入選配 | 未登入時 App 與現在完全相同;「更多 → 帳號與同步」登入後才啟用同步與固定訂閱網址 |
| 測試資料 | iPhone 上的本機資料為測試資料,可上傳;事後用「刪除家庭」與「清空本機資料」全部清掉 |
| 伺服器測試 | `@cloudflare/vitest-pool-workers`,在 workerd 內跑 Hono app 與本機 D1(實作改用 Miniflare 函式庫,見 11.1) |
| 待上傳追蹤 | 每列加 `dirty`、`rev`(Dexie v5),不另開 outbox 表 |
| Google 登入 | 自己寫授權碼流程,不裝 OAuth 套件;ID token 由 Worker 經 TLS 直接向 Google 取得,只驗 `iss`、`aud`、`exp` 不驗簽章(這個省略**只**適用於伺服器直取;日後原生 App 送來的 ID token 必須以 JWKS 驗簽) |
| 上架預留 | `requireSession` 接受 cookie 或 Bearer;所有前端 API 呼叫走 `src/data/api.ts`;`state` 帶 `return` 欄位 |
| 目錄 | 沿用 `worker/`,不改成規劃文件寫的 `server/`;共用型別放 `src/domain/sync/types.ts` |
| 成員表 | 一人一家庭,以 `users.household_id` + `users.joined_at` 取代規劃文件 16.3 的 `members` 表 |
| 訂閱代碼 | 家庭層級,同家庭成員共用一條網址;任何成員重設都讓全家的訂閱失效 |
| 時鐘 | last-writer-wins 依各裝置 `updatedAt`;家人的手機都走網路校時,接受此風險 |

## 3. 伺服器端

### 3.1 目錄

```
worker/
  index.ts              Hono app:/api/* 與 /ics/:token 自己處理,其餘交給 ASSETS
  env.ts                Env:DB(D1Database)、ASSETS、GOOGLE_CLIENT_ID、GOOGLE_CLIENT_SECRET、APP_ORIGIN
  auth/google.ts        start / callback
  auth/session.ts       requireSession 中介層、建立與刪除 session
  households/routes.ts  建立、邀請、加入、成員、離開、刪除、重設訂閱代碼
  sync/routes.ts        push、pull
  sync/merge.ts         純函式:比較 updatedAt、去重判定
  ics/routes.ts         GET /ics/:token
  migrations/0001_init.sql
  test/                 vitest(workers pool)測試
```

`worker/` 只以相對路徑引用 `src/domain/` 的純函式與型別(`ics/buildIcs`、`sync/types`)。M2 的 `/ics?d=` 路由保留給未登入的使用者。

### 3.2 D1 資料表(`0001_init.sql`)

| 表 | 欄位 | 備註 |
|---|---|---|
| users | id TEXT PK, google_sub TEXT UNIQUE, email TEXT, display_name TEXT, household_id TEXT NULL, joined_at TEXT NULL, created_at TEXT | `household_id` 為空 = 尚未加入家庭 |
| households | id TEXT PK, name TEXT, last_rev INTEGER DEFAULT 0, ics_token TEXT UNIQUE, created_at TEXT | `ics_token` 32 bytes 隨機值 base64url |
| invites | token TEXT PK, household_id TEXT NULL, created_by TEXT, expires_at TEXT, used_by TEXT NULL, used_at TEXT NULL, revoked_at TEXT NULL | `household_id` 空 = 邀請對方建立新家庭;7 天;一次性 |
| sessions | id TEXT PK, user_id TEXT, expires_at TEXT, created_at TEXT, last_seen_at TEXT | 索引 user_id |
| sync_rows | household_id TEXT, table_name TEXT, id TEXT, rev INTEGER, updated_at TEXT, deleted_at TEXT NULL, data TEXT | PK (household_id, table_name, id);索引 (household_id, rev) |
| sync_unique | household_id TEXT, key TEXT, table_name TEXT, id TEXT | PK (household_id, key) |

所有 id 與 token 用 `crypto.getRandomValues` 32 bytes → base64url;時間一律 ISO 字串。passkeys、push_subscriptions、照片配額欄位等到該期再加 migration。伺服器不解讀 `data`。

### 3.3 Session 與中介層

- `requireSession`:先讀 cookie `session`,沒有再讀 `Authorization: Bearer <id>`;查 sessions 表,`expires_at` 已過 → 刪列並回 401 `{ error: "unauthorized" }`;有效 → 更新 `last_seen_at` 與 `expires_at = now + 30 天`,把 `user`(含 `household_id`)放進 context。
- `requireHousehold`:在 `requireSession` 之後,`household_id` 為空 → 403 `{ error: "no_household" }`。
- cookie:`session=<id>; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`。本機開發(`APP_ORIGIN` 為 http)不加 `Secure`。
- 錯誤格式統一 `{ error: string, message?: string }`;`ApiError` 型別在 `src/domain/sync/types.ts`。

### 3.4 Google 登入

`GET /api/auth/google/start?return=<path>`(公開)
1. `return` 必須以 `/` 開頭且不以 `//` 開頭,否則用 `/`。
2. 產生 `state` = 32 bytes 隨機值;設 cookie `oauth_state=<state>|<return>`,`HttpOnly; Secure; SameSite=Lax; Max-Age=600`。
3. 302 到 `https://accounts.google.com/o/oauth2/v2/auth`,參數 `client_id`、`redirect_uri=${APP_ORIGIN}/api/auth/google/callback`、`response_type=code`、`scope=openid email profile`、`state`、`prompt=select_account`。

`GET /api/auth/google/callback?code=&state=`(公開)
1. `state` 與 cookie 不符或 cookie 不存在 → 302 到 `${APP_ORIGIN}/more/account?login=error`。
2. `POST https://oauth2.googleapis.com/token` 換 token;失敗 → 同上。
3. 解析 `id_token` payload:`iss` 為 `https://accounts.google.com` 或 `accounts.google.com`、`aud` 等於 client id、`exp` 未過;取 `sub`、`email`、`name`。
4. 以 `google_sub` 找或建 users 列(每次登入更新 `email`、`display_name`);建 session;清 `oauth_state` cookie;設 session cookie;302 到 `${APP_ORIGIN}${return}?login=ok`。

`POST /api/auth/logout`:刪這個 session 列、清 cookie。
`GET /api/me`:`{ user: { id, email, displayName }, household: { id, name, joinedAt } | null }`。

### 3.5 家庭與邀請

- `POST /api/households { name }`:需登入且 `household_id` 為空,否則 409 `already_in_household`。建 households 列(含新 `ics_token`),設 `users.household_id`、`joined_at`。回 `{ household }`。
- `GET /api/households/members`:`[{ id, displayName, email, joinedAt }]`。
- `POST /api/households/invites { mode: "join" | "new" }`:`join` 帶自己的 `household_id`,`new` 為空;`expires_at = now + 7 天`。回 `{ token, url: "${APP_ORIGIN}/join/${token}", expiresAt }`。
- `GET /api/households/invites`:本家庭成員建立、未使用、未撤銷、未過期的邀請(含 `new` 模式)。
- `DELETE /api/households/invites/:token`:設 `revoked_at`;只能撤銷本家庭成員建立的邀請。
- `GET /api/invites/:token`(公開):`{ mode, inviterName, householdName?, status: "valid" | "expired" | "used" | "revoked" | "not_found" }`。不回 token 以外的識別資訊。
- `POST /api/invites/:token/accept { name? }`:需登入;`status` 非 `valid` → 410;使用者已有家庭 → 409 `already_in_household`。`join` 模式:設 `users.household_id` 為邀請的家庭;`new` 模式:`name` 必填,建家庭。兩者都寫 `used_by`、`used_at`。回 `{ household }`。
- `POST /api/households/leave`:清 `users.household_id`、`joined_at`;若自己是最後一名成員 → 409 `last_member`(前端改顯示刪除家庭)。
- `DELETE /api/households`:只有最後一名成員可呼叫,否則 409 `not_last_member`。單一 batch 刪 sync_rows、sync_unique、invites、households 列,並清 `users.household_id`。
- `POST /api/households/ics-token/reset`:換新 `ics_token`,回 `{ icsToken }`。`GET /api/me` 的 `household` 也帶 `icsToken`。

### 3.6 同步

**`POST /api/sync/push`**(需家庭)

請求 `{ rows: SyncRow[] }`,`SyncRow = { table: "pets" | "records" | "schedules", id, updatedAt, deletedAt?, data }`,最多 500 列,超過回 400。

處理(`sync/merge.ts` 純函式決定,`sync/routes.ts` 讀寫 D1):
1. 一次查出這批 `(table, id)` 的現有列,以及 `records` 列 `data.occurrenceKey` 對應的 `sync_unique` 列。
2. 每列判定:
   - 伺服器沒有,或請求 `updatedAt` 較新 → `write`
   - `updatedAt` 相同 → `accepted`(回既有 `rev`),不寫
   - 伺服器較新 → `replaced`(回伺服器整列)
   - `records` 且 `data.occurrenceKey` 有值,`sync_unique` 已有**不同 id** → `deduped { localId: id, serverId }`,不寫
3. 所有 `write` 以單一 D1 batch 執行:第一句 `UPDATE households SET last_rev = last_rev + n WHERE id = ?`;之後第 k 列(1 起算)的 `rev` 以子查詢 `(SELECT last_rev FROM households WHERE id = ?) - n + k` 寫入(`INSERT … ON CONFLICT DO UPDATE`)。同一 batch 內維護 `sync_unique`:列帶 key → upsert (household, key) → (table, id);列被軟刪除或不帶 key → 刪掉該 (table, id) 原本的 key 列。
4. 回應 `{ accepted: [{ table, id, rev }], replaced: SyncRow[], deduped: [{ table, localId, serverId }] }`;`accepted` 包含 `write` 與 `updatedAt` 相同兩種。

**`GET /api/sync/pull?since=<rev>&limit=<n>`**(需家庭)

`limit` 預設 500、上限 500。回 `{ rows: (SyncRow & { rev })[], nextCursor, done }`:`rev > since` 依 `rev` 升冪,`nextCursor` 為本頁最後一列的 `rev`(沒有列則等於 `since`),`done = rows.length < limit`。

### 3.7 固定訂閱網址

`GET /ics/:token?pet=<petId>`(公開,憑代碼)
- 以 `ics_token` 找家庭,查無 → 404 純文字。
- 取該家庭 `sync_rows` 中 `table_name IN ('pets','schedules')` 且 `deleted_at IS NULL` 的列,`JSON.parse(data)`;`pet` 有值時只留該寵物與其排程。
- 呼叫 `buildIcs({ schedules, pets, now: new Date(), calendarName })`,`calendarName` 單一寵物為「寵物名 提醒」,全部為「寵物健康記錄」。
- 回 `text/calendar; charset=utf-8`、`Content-Disposition: inline; filename="pet-health.ics"`、`Cache-Control: no-store`。

## 4. 客戶端資料模型

### 4.1 Dexie v5(`SCHEMA_VERSION` 5)

`pets`、`records`、`schedules` 各加 `dirty: 0 | 1` 與 `rev?: number`;索引加 `dirty`:

```
pets:      "id, archivedAt, updatedAt, dirty"
records:   "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey, dirty"
schedules: "id, petId, updatedAt, dirty"
```

`version(5).upgrade` 把三張表既有列的 `dirty` 設為 1。`photos` 與 `settings` 不加欄位。

新的 settings 鍵:`syncCursor: number`(pull 游標)、`account`(`GET /api/me` 的快取,離線顯示用)、`lastSyncedAt: string`。

### 4.2 repo 規則

- `petRepo`、`recordRepo`、`scheduleRepo`、`todoRepo` 的每次寫入(新增、修改、軟刪除、打勾、取消打勾)都設 `dirty: 1`;新增列 `dirty: 1`、不帶 `rev`。
- 型別 `Pet`、`PetRecord`、`Schedule` 加 `dirty: 0 | 1` 與 `rev?: number`;`NewPet` 等 Omit 型別也排除這兩欄。
- `records` 另一台裝置拉回時 `photoIds` 可能指向本機沒有的照片:`usePhotoUrl` 找不到列時回 `undefined`,`RecordCard`/相簿顯示「照片在另一台裝置」佔位(不下載;M3-B 才做)。

### 4.3 備份格式

`schema.ts` 的 `SCHEMA_VERSION` 升到 5,`backupDataSchema` 不加 `dirty`、`rev`:匯出時 `pack.ts` 剝掉兩欄;還原時 `unpack.ts`/`backupRepo.restore` 把三張表全部標 `dirty = 1`,`syncCursor` 歸零(還原的資料視為本機新寫入,下次同步整批上傳;伺服器較新的列會被 `replaced` 回來)。版本 4 以前的備份仍可還原。

## 5. 純函式層 `src/domain/sync/`

- `types.ts`:`SyncTable`、`SyncRow`、`PushRequest`、`PushResponse`、`PullResponse`、`ApiError`、`AccountInfo`。前後端共用。
- `merge.ts`(客戶端 pull 套用規則):

```ts
type ApplyDecision = "insert" | "overwrite" | "keepLocal";
decideApply(local: { dirty: 0 | 1; updatedAt: string } | undefined, remote: { updatedAt: string }): ApplyDecision
// 無 local → insert;local.dirty=0 → overwrite;local.dirty=1 且 local.updatedAt > remote.updatedAt → keepLocal;否則 overwrite
```

- `worker/sync/merge.ts`(伺服器 push 判定):`decidePush(existing | undefined, incoming, uniqueOwnerId | undefined) → "write" | "accepted" | "replaced" | "deduped"`,規則見 3.6。
- `updatedAt` 比較一律轉 `Date.parse` 後比數值。

## 6. 資料層

### 6.1 `src/data/api.ts`

唯一的 fetch 包裝:`api.get(path)`、`api.post(path, body)`、`api.delete(path)`;`credentials: "same-origin"`、JSON 編解碼;預留一個 `setBearerToken(token | undefined)`(PWA 期間不呼叫)。非 2xx 丟 `ApiError { status, error, message }`;401 時額外呼叫 `onUnauthorized` 回呼(由 `useAccount` 註冊)。網路錯誤丟 `NetworkError`。

### 6.2 `src/data/repos/syncRepo.ts`

- `countDirty(): Promise<number>`(三表加總,供 `liveQuery`)。
- `collectDirty(limit): Promise<SyncRow[]>`:三表 `where("dirty").equals(1)`,合併到 `limit` 列;`data` 為整列去掉 `dirty`、`rev`。
- `markClean(rows: { table, id, rev, updatedAt }[])`:單一交易;只在該列目前的 `updatedAt` 仍等於送出時的值才設 `dirty = 0`、`rev`。
- `applyPulled(rows: (SyncRow & { rev })[], cursor: number)`:單一交易;每列讀本機、呼叫 `decideApply`、寫入(`dirty = 0`、`rev`);`records` 若本機有**不同 id** 的列持有相同 `occurrenceKey`,先實體刪除那筆;交易最後寫 `settings.syncCursor = cursor`。
- `deleteLocal(table, id)`:實體刪除(deduped 用)。
- `markAllDirty()`:三表全部 `dirty = 1`,`syncCursor = 0`。
- `wipeLocal()`:沿用 `backupRepo.restore` 的清表方式清空 `pets`、`records`、`photos`、`schedules`,`settings` 只保留 `account`;`syncCursor` 歸零。

## 7. 同步引擎 `src/sync/engine.ts`

- 狀態:`{ phase: "idle" | "syncing" | "offline" | "error", pendingCount, lastSyncedAt?, errorMessage? }`,以 `useSyncExternalStore` 發布;`src/hooks/useSyncStatus.ts`。
- `start()` 在帳號狀態變 `ready` 時呼叫,`stop()` 在 `signedOut`、`noHousehold`、登出、離開家庭時呼叫。
- 觸發:`start()` 當下;`liveQuery(countDirty)` 的值從 0 變正 → 3 秒 debounce;`online` 事件;`visibilitychange` 變可見;可見時每 5 分鐘。
- `syncNow()`:單飛;進行中再觸發只設 `runAgain` 旗標,結束後再跑一次。
- 一次同步:
  1. push 迴圈:`collectDirty(500)` → `POST push` → `markClean(accepted)`、`applyPulled(replaced)`(不推進游標)、`deleteLocal(deduped.localId)`;直到 `collectDirty` 為空。
  2. pull 迴圈:`GET pull?since=syncCursor` → `applyPulled(rows, nextCursor)`;直到 `done`。
  3. `lastSyncedAt = now`,`phase = idle`。
- `NetworkError` 或 `navigator.onLine === false` → `phase = offline`,不提示;`ApiError` 401 → 交給 `useAccount`(狀態變 `signedOut`,引擎 `stop()`);其他錯誤 → `phase = error`,`errorMessage` 顯示在帳號頁,`console.error` 留原始錯誤。

## 8. UI

### 8.1 `useAccount`(`src/hooks/useAccount.ts`)

狀態 `unknown | signedOut | noHousehold | ready`,含 `user`、`household`。App 啟動與 `visibilitychange` 可見時打 `GET /api/me`;成功寫入 `settings.account`;網路錯誤時用快取(沒有快取 → `signedOut`);401 → `signedOut` 並清快取,第一次時 toast「登入已過期,請重新登入」。提供 `signIn(returnPath)`(整頁導向 start)、`signOut()`、`refresh()`。以 `useSyncExternalStore` 發布,由 `AppShell` 在啟動時初始化;`ready` ↔ 其他狀態的轉換呼叫引擎 `start()`/`stop()`。

### 8.2 更多頁

新增三列(放在「備份與還原」之前):
- 「帳號與同步」→ `/more/account`;副標:`signedOut` 「未登入,資料只在這台手機」、`noHousehold` 「尚未加入家庭」、`ready` 依同步狀態「已同步 hh:mm」「待上傳 N 筆」「離線」「同步失敗」。
- 「家庭與成員」→ `/more/household`;只在 `ready` 顯示。
- 「關於與隱私」→ `/more/privacy`。

### 8.3 帳號與同步 `/more/account`

- `signedOut`:三行說明(資料仍在手機上;登入後可與家人共用;用 Google 帳號,只取名稱與 Email)、「用 Google 登入」、「清空本機資料」、「關於與隱私」連結。網址帶 `login=error` 時顯示「登入失敗,請再試一次」。
- `noHousehold`:「建立我的家庭」(表單:家庭名稱,必填,20 字內)、「我有邀請連結」(貼上網址或 token,取出 `/join/` 後的 token 後導向 `/join/<token>`)、「登出」。
- `ready`:家庭名稱、Email、同步狀態卡(狀態、`lastSyncedAt`、待上傳數、錯誤訊息)、「立即同步」(`syncNow`)、「登出」(對話框說明:只登出這台,本機資料保留,同步停止)、「清空本機資料」。
- 「清空本機資料」:對話框先提示「建議先匯出備份」並附「去備份」連結,二段確認(輸入「清空」或勾選確認)後 `wipeLocal()`,回首頁。未登入與已登入都可用。

### 8.4 家庭與成員 `/more/household`

- 成員列表:名稱、Email、加入日期;自己標「你」。
- 「邀請加入我的家庭」「邀請對方建立新家庭」:各呼叫 invites API,拿到網址後開 Web Share(文字:「<名稱> 邀請你加入寵物健康記錄:<url>(7 天內有效)」),不支援時複製到剪貼簿並 toast。
- 「待接受的邀請」:模式、建立時間、到期時間、「撤銷」。
- 「離開家庭」:二段確認;成功後 `stop()`、狀態改 `noHousehold`、問「要清空本機資料嗎?」(否 → 保留)。API 回 `last_member` 時改顯示「刪除家庭」。
- 「刪除家庭」(只在自己是最後一名成員時顯示):先提示匯出備份,二段確認後 `DELETE /api/households`,成功後同「離開家庭」的後續。

### 8.5 加入頁 `/join/:token`

SPA 路由,在 `AppShell` 之外(沒有 Tab 列),不需登入即可開。
- 進頁先 `GET /api/invites/:token`;`status` 非 `valid` 時顯示對應文案(無效、已過期、已使用、已撤銷)與「回首頁」。
- 標題:「<邀請者> 邀請你加入『<家庭名>』」或「<邀請者> 邀請你建立自己的家庭」。
- `unknown` → 讀取中;`signedOut` → 「用 Google 登入後繼續」(`signIn("/join/<token>")`);`ready` → 「你已在『<家庭名>』,需先離開才能加入」與「家庭與成員」連結;`noHousehold` → 下列流程。
- `join` 模式:本機有任何寵物(含封存)時先選「併入這個家庭」(預設)或「先清空本機再加入」;按「加入」→ accept → 併入:`markAllDirty()`;清空:`wipeLocal()` → `useAccount.refresh()` → 回首頁,toast「已加入『<家庭名>』」。
- `new` 模式:家庭名稱表單 → accept → `markAllDirty()` → 回首頁。
- 「建立我的家庭」(帳號頁)成功後同樣 `markAllDirty()`。

### 8.6 關於與隱私 `/more/privacy`

規劃文件 16.8 的四段:個人專案由「維護者名稱」維護(常數 `MAINTAINER_NAME` 在 `src/app/config.ts`)、資料存在 Cloudflare 與誰看得到、怎麼帶走與刪除、建議定期備份。加入頁底部連到這一頁。

### 8.7 提醒設定頁

- `ready` 且有 `household.icsToken`:「加入行事曆(訂閱)」開 `webcal://<host>/ics/<token>`(單一寵物加 `?pet=<petId>`);「訂閱網址」欄位顯示 https 版本;移除「修改排程後要重新加入」文案,改為「排程修改後行事曆會自動更新」;新增「重設訂閱網址」按鈕,對話框說明「舊網址會失效,家人也要重新訂閱」,確認後呼叫 reset API 並 `useAccount.refresh()`。
- 其他狀態:維持 M2 行為(`/ics?d=` 與其文案)。
- 三步教學(尋找 → 訂閱詳細資訊 → 關掉移除提示)兩種狀態都保留。

## 9. 錯誤處理

| 情境 | 行為 |
|---|---|
| Google 登入失敗或 state 不符 | 302 回帳號頁帶 `login=error`,顯示「登入失敗,請再試一次」 |
| 主畫面 App 內登入後回不到 App(實測 1 失敗) | 帳號頁文案改為「請在 Safari 開啟本頁登入,登入後回到主畫面 App」;spec 不變,只換文案 |
| session 過期(401) | 狀態 `signedOut`、引擎停止、toast 一次;本機功能照常 |
| 離線 | `phase = offline`,更多頁副標「離線」,不 toast;`online` 後自動同步 |
| push 超過 500 列 | 客戶端分頁,不會發生;伺服器仍回 400 防護 |
| 邀請無效 / 過期 / 已用 / 撤銷 | 加入頁各自文案;accept 回 410 時重新載入狀態 |
| 已有家庭卻開邀請連結 | 提示需先離開 |
| 最後一名成員按離開 | 409 `last_member` → 改顯示刪除家庭 |
| 飛行中修改 | `markClean` 比對 `updatedAt`,不清 dirty,下次再推 |
| 同 `occurrenceKey` 兩筆 | push:`deduped` 刪本機;pull:刪本機另一筆 |
| `/ics/:token` 查無 | 404;行事曆 App 顯示無法更新 |

## 10. 開發流程與設定

- `wrangler.jsonc`:加 `d1_databases: [{ binding: "DB", database_name: "pet-health", database_id: "<使用者填>", migrations_dir: "worker/migrations" }]`、`vars: { APP_ORIGIN: "https://pet-health.pet-health.workers.dev", GOOGLE_CLIENT_ID: "<使用者填>" }`。
- `.dev.vars`(gitignore):`APP_ORIGIN=http://localhost:5173`、`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`;附 `.dev.vars.example`。
- 正式 secret:`wrangler secret put GOOGLE_CLIENT_SECRET`。
- `npm run dev`:先 `wrangler d1 migrations apply pet-health --local`,再以 `concurrently` 同時起 `vite` 與 `wrangler dev --port 8787`(本機 D1);Vite `server.proxy` 把 `/api` 與 `/ics` 轉到 8787。
- `npm run deploy`:`npm run build && wrangler d1 migrations apply pet-health --remote && wrangler deploy`。
- Google OAuth Client 登記兩個 redirect URI:`http://localhost:8787/api/auth/google/callback` 與 `https://pet-health.pet-health.workers.dev/api/auth/google/callback`。本機 callback 落在 8787 後 302 到 `APP_ORIGIN`(5173),cookie 以 host 為準(localhost 不分 port),可用。

## 11. 測試

### 11.1 Worker(`@cloudflare/vitest-pool-workers`)

> **實作註記**:`@cloudflare/vitest-pool-workers` 0.22 需要 vitest `^4.1`,專案是 vitest 5,所以也不採下段「獨立 vitest 版本」的備案,改為在 vitest 5 內把 Miniflare 當函式庫使用(`worker/test/harness.ts`,真的 D1),Hono app 以 `app.request` 呼叫;下列測試項目不變。

根 `vitest.config.ts` 改為 `test.projects`:既有 `src/**`(jsdom + fake-indexeddb)與 `worker/**`(`defineWorkersProject`,`wrangler.configPath`,`miniflare.d1Databases`);setup 用 `applyD1Migrations`。計畫第一個 Worker 任務先確認套件支援專案的 vitest 5;不支援時 worker 專案改用獨立設定與相容的 vitest 版本,以 `npm run test:worker` 執行並納入 `npm run test`。用 Hono `app.request` 打完整路由,Google 端點以 fetch mock 取代:
- 登入:state 不符 → error 重導;成功 → users 列、session cookie、`GET /api/me`。
- 邀請:兩種模式、過期、已用、撤銷、已有家庭的人 accept → 409。
- 家庭:建立、成員列表、離開、最後一名離開 → 409、刪除家庭清光四張表。
- push:四種結果各一;同 batch 內 `rev` 連號;兩個家庭各自 `last_rev`;`sync_unique` 在軟刪除後釋放。
- pull:分頁、`done`、`nextCursor`;A 家庭 session 拉不到 B 家庭列。
- `/ics/:token`:正確、404、`?pet=` 過濾、重設後舊 token 404。
- Bearer:`Authorization` header 與 cookie 等價。

### 11.2 客戶端(vitest + fake-indexeddb)

- `domain/sync/merge.ts`:`decideApply` 四種。
- `syncRepo`:`collectDirty` 剝欄、`markClean` 的 `updatedAt` 守衛、`applyPulled` 的游標與 `occurrenceKey` 衝突刪除、`markAllDirty`、`wipeLocal` 保留 `account`。
- 引擎(fetch mock):先 push 後 pull、分頁到空、`deduped` 刪本機、`replaced` 覆蓋、401 停止、離線不報錯。
- 備份:匯出無 `dirty`/`rev`;還原後全 dirty、游標 0;v4 備份可還原。
- Dexie v5 升級後既有列 `dirty = 1`。

### 11.3 e2e(Playwright,維持 build + preview,不起 Worker)

- 未登入時既有 25 條全部不變;`/more/account` 顯示 `signedOut` 畫面;`/join/abc` 在 API 不可用時顯示錯誤而非白畫面;更多頁三列存在。

## 12. 計畫順序(給 writing-plans 的骨架)

1. **實測 1(規劃文件 16.9)**:Worker 骨架 + Google 登入 + `GET /api/me` 先做,部署後在 iPhone 主畫面 App 內測登入能否回到 App 且 cookie 有效。結果只影響帳號頁文案(第 9 章)。
2. D1 migration、session、家庭與邀請 API 與測試。
3. 同步 API 與測試(push 任務內量 500 列 batch 的 CPU 時間;超過 10 ms 就把上限降到 100 列,前端常數同步改)。
4. Dexie v5、repo dirty、備份格式、`syncRepo`、`merge.ts`。
5. `api.ts`、`useAccount`、引擎、`useSyncStatus`。
6. 頁面:帳號、家庭、加入、隱私、更多頁三列、提醒設定頁改動。
7. `/ics/:token`。
8. e2e、文件(規劃文件 §7.2、§16 對齊本 spec;CLAUDE.md 加 M3 規則)。

## 13. 使用者要做的事(執行時不停下來等,集中列出)

1. Google Cloud 主控台:建專案 → OAuth 同意畫面(外部、測試中,加入家人的 Gmail 為測試使用者)→ 建 OAuth Client(Web 應用程式)填第 10 章兩個 redirect URI → 把 client id 填進 `wrangler.jsonc` 與 `.dev.vars`,secret 填 `.dev.vars` 並 `wrangler secret put GOOGLE_CLIENT_SECRET`。免費、不綁卡。
2. `npx wrangler d1 create pet-health` → `database_id` 填進 `wrangler.jsonc`。
3. 部署後在 iPhone 主畫面 App 做實測 1。
4. 準備第二個 Google 帳號與桌面瀏覽器做第 1.3 章驗收。

## 14. M3-B(下一份 spec 的範圍)

照片 blob 上傳/下載佇列與 R2、照片配額與用量顯示、Passkey / Face ID(含 WebAuthn 套件在 Workers 上的實測)、登出所有裝置、刪除帳號 `DELETE /api/me`(Apple 5.1.1(v))、登入路由速率限制、R2 延遲實測。
