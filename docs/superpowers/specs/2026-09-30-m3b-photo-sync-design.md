# M3-B 照片同步 設計文件

日期:2026-09-30
規劃文件依據:`docs/specs/狗狗健康記錄App-規劃文件-v3.md` 第 9(M3-B)、16.3、16.6、16.7 章。
前置狀態:M3-A 已完成、部署並通過驗收(main 分支 HEAD `bd75648`);第二家庭隔離(M3-A 驗收第 4 項)依使用者決定延後給朋友測。M3-A 執行紀錄列出的「併發 push race」修法在本期處理。

## 1. 目標與範圍

同一家庭的另一台裝置看得到照片:紀錄照片與寵物頭像上傳到伺服器,其他裝置在顯示時下載並快取。本機仍是主要資料庫;**不登入時 App 與現在完全相同**(照片只在本機)。

2026-09-30 的決定:原規劃的 M3-B(照片、Passkey、登出所有裝置、刪除帳號、速率限制)拆成兩段。本文件只涵蓋 **照片同步 + 配額 + push race 修法**;其餘移到 M3-C(第 13 章)。

### 1.1 做

- 照片 blob 上傳 / 下載:`PUT /api/photos/:id`、`GET /api/photos/:id`,值存 Workers KV,metadata 與配額存 D1 `photos` 表。
- 本機 `photos` 表加 `dirty`(Dexie v6);同步引擎在 push 文字列之前先上傳 dirty 照片。
- 顯示時才下載:縮圖或頭像出現在畫面而本機沒有 blob → 下載 → 存進本機 `photos` 表當快取。
- 每家庭照片配額(常數,先設 300 MB)與家庭頁用量顯示;超額時上傳停止並提示。
- 伺服器端每日 Cron 清理:沒有任何 live 列引用的照片標記後刪除;刪除家庭時全部標記。
- push race 修法:`households.last_rev` 當樂觀鎖,批次寫入條件化,衝突時重跑。
- 儲存後端包在 `worker/photos/store.ts` 一個檔案,日後換 R2 只改它與 `wrangler.jsonc`。

### 1.2 不做

- 第二種尺寸的縮圖;預先下載整個家庭的照片。
- Passkey / Face ID、登出所有裝置、刪除帳號 `DELETE /api/me`、登入路由速率限制(→ M3-C)。
- R2(需要在 Cloudflare 帳號綁信用卡,使用者決定不綁)。
- 下載中的轉圈動畫(圖通常一秒內進來)。

### 1.3 驗收

1. iPhone 更新 App 後,帳號頁顯示「照片 N 張待上傳」並歸零;家庭頁出現用量數字。
2. 桌面時間軸與寵物頭像原本的相機圖示變成照片;桌面離線後再開仍看得到(已快取)。
3. 桌面新增一筆帶照片的紀錄 → iPhone 30 秒內看到照片。
4. 刪掉該筆紀錄 → 隔天家庭頁用量下降(Cron)。
5. 「清空本機資料」後,照片在顯示時重新出現。
6. 兩支裝置同時打勾同一待辦(各自飛航模式打勾,再同時恢復連線)→ 只留一筆。

## 2. 已確認的決定(2026-09-30)

| 題目 | 決定 |
|---|---|
| 這一期包多大 | 只做照片同步、配額、push race;Passkey 等拆到 M3-C |
| 縮圖 | 只有一種尺寸(現有 1600px / ≤300 KB JPEG),縮圖出現在畫面時才抓完整檔並快取 |
| blob 放哪裡 | Workers KV(免綁卡;帳號共 1 GB;寫、刪各 1,000 次/天,讀 10 萬次/天;值最終一致,最多 60 秒) |
| 日後換 R2 | 儲存後端只在 `worker/photos/store.ts`;照片 id 清單在 D1,搬家不需要 KV list |
| 照片 metadata 是否走 `sync_rows` | 否。只同步 blob;`records.photoIds` / `pets.photoId` 已隨文字列同步,就是引用關係 |
| 每家庭配額 | 常數 `PHOTO_QUOTA_BYTES = 300 MB`(KV 總共 1 GB);換 R2 時調回 1 GB |
| 單張上限 | `PHOTO_MAX_BYTES = 400 KB`(客戶端壓到 300 KB,留餘裕) |
| 孤兒清理 | 伺服器 Cron 每天一次,24 小時緩衝;刪除家庭時標記後由 Cron 慢慢刪 |
| push race | `households.last_rev` 樂觀鎖,不用 Durable Object(會破壞 Miniflare-as-library 的測試方式) |

## 3. 資料模型

### 3.1 客戶端:Dexie v6(`SCHEMA_VERSION` 6)

```ts
this.version(6)
  .stores({
    settings: "key",
    pets: "id, archivedAt, updatedAt, dirty",
    records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey, dirty",
    photos: "id, dirty",
    schedules: "id, petId, updatedAt, dirty",
  })
  .upgrade(async (tx) => {
    // Every photo that exists before this version is one the server has never seen.
    await tx.table("photos").toCollection().modify({ dirty: 1 });
  });
```

- `Photo` 型別加 `dirty: 0 | 1`(數字,不用 boolean)。`photoRepo.add()` 寫 `dirty: 1`;從伺服器下載進來的列 `dirty: 0`。
- `settings` 不新增 key。未登入的使用者只是多一個永遠不會用到的欄位。
- `SYNC_TABLES` 不變(仍是 `pets`、`records`、`schedules`);照片不是同步表。

### 3.2 備份格式

- 匯出時 `photos` 的 `dirty` 剝掉(與 `pets` / `records` 剝 `dirty` / `rev` 同一處);`photoMetaSchema` 不變。
- 還原時 `photoRepo.rowFromBytes` 產生的列 `dirty: 1`。
- `schema.ts` 不需要新欄位;`SCHEMA_VERSION` 升到 6 讓舊版 App 拒絕新備份(現有規則)。

### 3.3 伺服器:D1 migration `0002_photos.sql`

```sql
-- M3-B: photo metadata and quota accounting. Bytes live in the PHOTOS KV namespace.
CREATE TABLE photos (
  household_id TEXT NOT NULL,
  id TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  created_at TEXT NOT NULL,   -- the client's createdAt
  uploaded_at TEXT NOT NULL,
  deleted_at TEXT,            -- marked by the sweep or by household deletion; the cron deletes the KV value, then the row
  PRIMARY KEY (household_id, id)
);
CREATE INDEX photos_deleted ON photos (deleted_at);
```

另有 migration `0003_push_nonce.sql`(執行時加入,見 §4.6):`ALTER TABLE households ADD COLUMN push_nonce TEXT`。

- 用量 = `SELECT COALESCE(SUM(byte_size), 0) FROM photos WHERE household_id = ? AND deleted_at IS NULL`。
- 沒有外鍵:刪除家庭後 `photos` 列要留著等 Cron 刪 KV。

### 3.4 KV

- binding `PHOTOS`;key = `photo/<household_id>/<photo_id>`;值為 JPEG bytes;不放 KV metadata(尺寸從 D1 讀)。
- `wrangler.jsonc` 加 `"kv_namespaces": [{ "binding": "PHOTOS", "id": "<使用者建立>" }]`;`worker/env.ts` 加 `PHOTOS: KVNamespace`。
- `worker/photos/store.ts`:

```ts
export interface PhotoStore {
  put(key: string, bytes: ArrayBuffer): Promise<void>;
  get(key: string): Promise<ArrayBuffer | null>;
  delete(key: string): Promise<void>;
}
export function kvPhotoStore(kv: KVNamespace): PhotoStore
export function photoKey(householdId: string, photoId: string): string
```

  其他 Worker 程式碼只用 `PhotoStore`,不直接碰 `env.PHOTOS`。

### 3.5 共用常數(`src/domain/sync/types.ts` 旁,兩端共用)

```ts
export const PHOTO_MAX_BYTES = 400 * 1024;
export const PHOTO_QUOTA_BYTES = 300 * 1024 * 1024;
```

`AccountHousehold` 加 `photoBytesUsed: number` 與 `photoQuotaBytes: number`(`GET /api/me` 一起回)。

### 3.6 照片與家庭的關係

照片只屬於上傳時 session 的家庭。離開家庭再加入別的家庭時,本機照片 `dirty` 仍是 0 但新家庭的伺服器沒有 → 現有「併入並上傳」的 `syncRepo.markAllDirty()` 一併把 `photos` 全部標 `dirty: 1`。「清空本機資料」的 `wipeLocal()` 已經清 `photos`,不變。

## 4. Worker API

### 4.1 目錄

```
worker/photos/store.ts    PhotoStore 介面與 KV 實作
worker/photos/routes.ts   PUT / GET /api/photos/:id
worker/photos/sweep.ts    sweepPhotos(env, now):標記孤兒、刪除已標記
worker/migrations/0002_photos.sql
```

`worker/app.ts` 掛 `app.route("/api/photos", photoRoutes)`;`worker/index.ts` 改成:

```ts
const app = createApp();
export default {
  fetch: app.fetch,
  scheduled: (_ctrl: ScheduledController, env: Env, ctx: ExecutionContext) => ctx.waitUntil(sweepPhotos(env, new Date())),
};
```

`wrangler.jsonc` 加 `"triggers": { "crons": ["17 19 * * *"] }`(UTC 19:17 = 台灣 03:17)。

### 4.2 `PUT /api/photos/:id`

`requireSession` + `requireHousehold`。

輸入:
- `:id` 必須符合 UUID 格式(`/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/`)。
- header `content-type: image/jpeg`;`x-photo-width`、`x-photo-height` 為 1 ~ 10000 的整數;`x-photo-created-at` 用現有的 ISO 日期時間驗證(接受時區位移)。
- body 為 bytes,長度 1 ~ `PHOTO_MAX_BYTES`;用 `await c.req.arrayBuffer()` 的實際長度判斷,不信 `content-length`。
- 任一不合 → 400 `bad_request`(message 說明欄位);超長 → 413 `too_large`。

流程:
1. `SELECT byte_size, deleted_at FROM photos WHERE household_id = ? AND id = ?`。
2. 列不存在,或存在但 `deleted_at` 不是 NULL 時做配額檢查:用量 + 這張 > `PHOTO_QUOTA_BYTES` → 413 `quota_exceeded`,不寫 KV。列存在且未刪 → 跳過配額(重傳是冪等的)。
3. `store.put(key, bytes)`;拋錯(含 KV 每日寫入上限)→ 503 `storage_unavailable`。
4. `INSERT INTO photos (...) VALUES (...) ON CONFLICT(household_id, id) DO UPDATE SET byte_size = excluded.byte_size, width = excluded.width, height = excluded.height, created_at = excluded.created_at, uploaded_at = excluded.uploaded_at, deleted_at = NULL`。
5. 回 200 `{ bytesUsed }`(寫入後的用量)。

先寫 KV 再寫 D1 的理由:D1 沒寫成功時客戶端會重傳,重傳再 put 一次 KV 只是覆蓋相同內容;反過來會出現「有列沒值」而客戶端以為已傳完。

### 4.3 `GET /api/photos/:id`

`requireSession` + `requireHousehold`。

1. `SELECT width, height, created_at FROM photos WHERE household_id = ? AND id = ? AND deleted_at IS NULL`;沒有 → 404 `not_found`。跨家庭永遠是 404,不洩漏存在與否。
2. `store.get(key)` 回 null(最終一致或前次 put 失敗)→ 404 `not_ready`。
3. 回 200,body 為 bytes,header:`content-type: image/jpeg`、`x-photo-width`、`x-photo-height`、`x-photo-created-at`、`cache-control: private, max-age=31536000, immutable`。

### 4.4 `GET /api/me`

`household` 物件加 `photoBytesUsed`(3.3 的 SUM)與 `photoQuotaBytes`(常數)。沒有家庭時不變。

### 4.5 清理 `sweepPhotos(env, now)`

每天一次,純函式(測試直接呼叫,不經 Cron):

下面的「live 引用」子查詢(`<referenced>`)在第 0、1 步共用:

```sql
SELECT je.value FROM sync_rows sr, json_each(json_extract(sr.data, '$.photoIds')) je
 WHERE sr.household_id = ?hid AND sr.table_name = 'records' AND sr.deleted_at IS NULL AND je.value IS NOT NULL
UNION
SELECT json_extract(sr.data, '$.photoId') FROM sync_rows sr
 WHERE sr.household_id = ?hid AND sr.table_name = 'pets' AND sr.deleted_at IS NULL
   AND json_extract(sr.data, '$.photoId') IS NOT NULL
```

兩個分支都明確濾掉 NULL:`photoIds` 陣列裡若有 JSON `null`,`NOT IN` 碰到 NULL 會什麼都不符合,整個家庭的孤兒就永遠標不到。

0. **復活**:對每個 `households` 列執行 `UPDATE photos SET deleted_at = NULL WHERE household_id = ?hid AND deleted_at IS NOT NULL AND id IN (<referenced>)`。標記之後才 push 上來的紀錄(例如裝置離線好幾天)會把照片救回來;筆數記為 `revived`。
1. **標記孤兒**:對每個 `households` 列執行

   ```sql
   UPDATE photos SET deleted_at = ?now
   WHERE household_id = ?hid AND deleted_at IS NULL AND uploaded_at < ?now_minus_24h
     AND id NOT IN (<referenced>)
   ```

   24 小時緩衝讓「照片已上傳、紀錄還沒 push」的間隙不會被誤標。封存的寵物仍是 live 列,其照片保留。
2. **刪除標記滿七天的**(`SWEEP_DELETE_AFTER_MS` = 7 天):`SELECT household_id, id FROM photos WHERE deleted_at IS NOT NULL AND deleted_at < ?now_minus_7d ORDER BY deleted_at, id LIMIT 200` → 逐張 `store.delete(key)` → 成功的 `DELETE FROM photos WHERE household_id = ? AND id = ?`。單張 delete 拋錯就停止這一輪(留到明天);200 的上限確保一天用不到 KV 的 1,000 次刪除額度。標記到刪除之間的七天內,第 0 步都能讓照片復活。
3. 回 `{ marked, revived, deleted }` 供測試與 `console.log`。

`DELETE /api/households`(刪除家庭)的 batch 多一句 `UPDATE photos SET deleted_at = ? WHERE household_id = ?`;`households` 列已刪,所以用量不會再顯示。這個家庭已沒有 `sync_rows`,照片不會復活,標記七天後由 Cron 清完。

### 4.6 Push race 修法(`worker/sync/routes.ts`,協定不變)

現況:handler 先讀 existing / owners,再一個 batch 寫入;兩個 push 幾乎同時到達時,兩者都在對方寫入前讀取,可能兩筆都寫入或較舊的覆蓋較新的。

修法:`households.last_rev` 當版本號。

1. handler 一開始 `SELECT last_rev FROM households WHERE id = ?` → `expected`。之後才讀 existing / owners,判定邏輯(`decidePush`、同批 key 釋放)完全不變。
2. `writePhase` 每批產生一個隨機 nonce(`randomToken()`),batch 裡每一句都以它當 guard(migration `0003_push_nonce.sql` 為 `households` 加 `push_nonce TEXT`):
   - bump(第一句):`UPDATE households SET last_rev = last_rev + ?n, push_nonce = ?nonce WHERE id = ? AND last_rev = ?expected`
   - 每個 `sync_rows` upsert 改成 `INSERT INTO sync_rows (...) SELECT ?, ?, ... WHERE (SELECT push_nonce FROM households WHERE id = ?) = ?nonce ON CONFLICT(...) DO UPDATE SET ... RETURNING rev`(SQLite 的 upsert 接在 `INSERT ... SELECT` 後面時 `SELECT` 必須有 `WHERE`,這裡本來就有);第 i 列的 `rev` 為 `expected + i + 1`
   - `sync_unique` 的 release 與 claim 各加 `AND (SELECT push_nonce FROM households WHERE id = ?) = ?nonce`
   - 不用「`last_rev = expected + n`」當 guard:若並行的 push 剛好也讓 `last_rev` 前進 n,該述詞仍成立,過期的批次就不是 no-op;nonce 只有本批的 bump 成功時才會寫入,其他批次無法滿足。
3. 期間若有別的 push 先 commit,bump 的 `last_rev = expected` 不成立 → bump 不改任何列,nonce 也沒寫入 → 整批全部 no-op。以第一句結果的 `meta.changes === 0` 判斷,handler 用新的讀取從第 1 步重跑,最多 3 次;仍失敗回 503 `retry`(客戶端下一輪自然重試,狀態顯示「伺服器錯誤(503)」一次)。
4. `rev` 不會出現空洞(失敗的批次沒有 bump);`writes.length === 0` 時沒有 batch,也沒有 race。
5. 為了可測,push 邏輯拆成 `readPhase(db, hid, rows)` 與 `writePhase(db, hid, plan)` 兩個匯出的函式,handler 只是迴圈;測試可以控制兩個 push 的交錯順序。

伺服器修好後,M3-A 執行紀錄「remote-deleted 列跳過 twin 檢查會留孤兒打勾」的成因消失(twins 不會再同時進伺服器);客戶端 `applyPulled` 現有的 twin 去重保留當保險,不動。

### 4.7 錯誤碼一覽(新增)

| 狀態 | `error` | 何時 | 客戶端反應 |
|---|---|---|---|
| 400 | `bad_request` | header / id 不合 | 這張標為已上傳並 `console.warn`(不再重試) |
| 413 | `too_large` | bytes > `PHOTO_MAX_BYTES` | 同上 |
| 413 | `quota_exceeded` | 家庭配額滿 | `photoQuotaExceeded: true`,停止這輪照片上傳 |
| 503 | `storage_unavailable` | KV 拋錯 | 10 分鐘後再試 |
| 503 | `retry` | push 樂觀鎖重試 3 次仍衝突 | 現有錯誤分支,下一輪重試 |
| 404 | `not_found` / `not_ready` | GET 找不到列 / KV 還沒有值 | 下載端負快取 60 秒 |

## 5. 客戶端

### 5.1 `src/data/api.ts`

加兩個 raw 方法,沿用 `request()` 的錯誤處理(fetch 失敗 → `NetworkError`;非 2xx JSON → `ApiError`;401 → `onUnauthorized`;Bearer header 一樣帶):

```ts
api.putBytes<T>(path: string, bytes: ArrayBuffer, headers: Record<string, string>): Promise<T>
api.getBytes(path: string): Promise<{ bytes: ArrayBuffer; headers: Headers }>
```

`getBytes` 只有 200 且 `content-type` 含 `image/jpeg` 才算成功;200 但不是 JPEG 視為 SPA fallback → `NetworkError`。

### 5.2 `photoRepo`

```ts
add(blob, width, height)            // dirty: 1(現有簽章不變)
listDirty(limit: number): Promise<Photo[]>
countDirty(): Promise<number>
listPending(limit: number): Promise<Photo[]>      // dirty 且被寵物或 live 紀錄引用(引擎用這組)
countPending(): Promise<number>
markUploaded(id: string): Promise<void>            // dirty: 0
putRemote(meta: Omit<Photo, "blob" | "dirty">, bytes: ArrayBuffer): Promise<void>  // put, dirty: 0, 冪等
rowFromBytes(meta, bytes)           // dirty: 1(備份還原)
sweepOrphans(olderThanMs)           // 不變;對下載回來的快取同樣適用
```

UI 仍不直接 import `@/data/db`。

### 5.3 上傳:`src/sync/engine.ts`

`run()` 順序改為 `pushPhotos()` → `pushAll()` → `pullAll()`。

`pushPhotos()`:
- 若 `photoRetryAfter` 在未來 → 直接 return。
- 迴圈:`photoRepo.listPending(1)` 取一張 → `api.putBytes("/api/photos/<id>", bytes, { "content-type": "image/jpeg", "x-photo-width", "x-photo-height", "x-photo-created-at" })` → `markUploaded(id)`;沒有待上傳的照片時結束。循序上傳,不併發。
- 只上傳「本機寵物或 live 紀錄引用」的 dirty 照片(`listPending` / `countPending` 以 `referencedPhotoIds(pets, records)` 過濾)。表單還開著時挑的照片,要等紀錄存檔後才上傳,所以伺服器上不會有「照片到了、紀錄超過一輪同步還沒到」的情況;取消表單的照片也不會花掉 KV 寫入次數與配額。
- 錯誤:
  - `ApiError 413 quota_exceeded` → `set({ photoQuotaExceeded: true })`,並設 `photoRetryAfter = Date.now() + 10 分鐘`,結束 `pushPhotos`(文字照常 push)。配額滿時每 10 分鐘才重試一次,不會每 30 秒重傳整張照片。
  - `ApiError 413 too_large` 或 `400` → `markUploaded(id)` + `console.warn`,繼續下一張。
  - `ApiError 503 storage_unavailable` → `photoRetryAfter = Date.now() + 10 分鐘`,結束 `pushPhotos`。
  - 其他(含 `NetworkError`、401、403)→ 往外丟,由 `run()` 現有分支處理。
- 成功上傳任一張時把 `photoQuotaExceeded` 清掉。

`SyncStatus` 加 `pendingPhotos: number`(= `photoRepo.countPending()`)與 `photoQuotaExceeded?: boolean`。`start()` 多訂一個 `liveQuery(() => photoRepo.countPending())`,數字上升時同樣觸發 debounced sync;`stop()` 一併取消。

每輪 `run()` 成功結束(pull 完)呼叫 `photoDownloader.reset()`:pull 進來的新紀錄可能指到剛上傳好的照片。

`resolveHouseholdChange("merge")` → `syncRepo.markAllDirty()` 也把 `photos` 全部 `dirty: 1`(3.6)。

### 5.4 下載:`src/sync/photoDownloader.ts`(單例)

```ts
photoDownloader.ensure(id: string): void
photoDownloader.reset(): void
```

- `ensure(id)`:帳號狀態不是「已登入且有家庭」→ 直接 return(未登入永遠不發請求)。同一 id 進行中只發一次;`retryAt` 在未來的 id 略過。否則排進佇列(併發上限 4)。
- 工作:`api.getBytes("/api/photos/<id>")` → 從 header 取寬高與 createdAt → `photoRepo.putRemote({ id, width, height, byteSize: bytes.byteLength, createdAt }, bytes)`。現有的 `useLiveQuery` 讓 `usePhotoUrl` 自動拿到 blob。
- 任何失敗(404、`NetworkError`、其他)→ `retryAt = Date.now() + 60 秒`;不拋出、不 toast。
- `reset()` 清掉整張 retry 表(不中斷進行中的請求),並把表裡每個 id 重新 `ensure`:`usePhotoUrl` 對同一個「本機沒有」的狀態只問一次,掛著的佔位圖不會再問,所以同步成功後的重試由 downloader 負責。成功過的 id 不在表裡,不會重抓。
- 帳號狀態從 `accountStore.getState()` 讀,不訂閱。

### 5.5 `usePhotoUrl`

`useLiveQuery` 傳一個 sentinel 預設值(例如 `LOADING = Symbol()`),分辨「查詢還沒回來」與「本機真的沒有」;後者在 effect 裡呼叫 `photoDownloader.ensure(id)`。回傳型別仍是 `string | undefined`,四個使用者(`PhotoThumb`、`PetAvatar`、`PhotoViewer`、`PhotoFocusEditor`)不用改。

### 5.6 UI

- `PhotoThumb` / `PetAvatar` 沒圖時的 title 改成「照片尚未下載」。
- `WipeLocalDialog`:「照片不會回來」改成「照片會在顯示時重新下載」。
- 家庭頁 `/more/household` 加「照片用量」一列:`12.3 MB / 300 MB` 加一條進度條(`bg-primary`;≥ 100% 用 `destructive` token),數字來自 `useAccount().household`。
- `SyncStatusCard`:`pendingPhotos > 0` 時多一行「照片 N 張待上傳」;`photoQuotaExceeded` 時顯示「家庭照片空間已滿,N 張未上傳」。
- `useSyncStatus` 型別跟著 `SyncStatus` 變,其餘不動。

### 5.7 本機清理

`photoRepo.sweepOrphans`(1 小時、未被引用)對下載回來的快取同樣適用:遠端刪掉的紀錄拉回來標 `deletedAt` 後,其照片下次 sweep 就消失。不需要新機制。

## 6. 錯誤處理與邊界

- 另一台裝置還沒上傳:`GET` 回 404 `not_found` → 負快取 60 秒;元件重新掛載,或下一輪同步成功後 `reset()` 重新排入時再試。
- KV 最終一致:PUT 後 60 秒內別的節點 `GET` 可能 404 `not_ready` → 同上。
- 首次整批上傳超過 KV 每日 1,000 次寫入:503 → 10 分鐘後再試,隔天(UTC 00:00 重設)續傳;狀態顯示「照片 N 張待上傳」。iOS 沒有背景 JS,上傳只在 App 開著時進行(與文字同步相同的平台限制)。
- 配額滿:上傳停止,每 10 分鐘重試一次,文字照常同步;家庭頁顯示紅色用量;刪紀錄後隔天 Cron 標記,七天後回收。
- 使用者挑了照片又取消表單:照片沒有被引用,不會上傳;本機 dirty 照片 1 小時後被 `sweepOrphans` 清掉。
- 照片已上傳、紀錄晚了好幾天才 push(存完就把 App 收到背景):Cron 滿 24 小時會標記照片,但七天內紀錄到了就在下一輪復活,不會被刪。
- 備份時有被引用、但這台裝置沒有的照片(拍照的裝置還沒上傳,或這台還沒下載):匯出照常產生檔案,成功提示改成「…但有 N 張照片尚未下載,沒有包含在備份裡」;還原時這不是錯誤,只在檔案摘要下以灰字提示「有 N 張照片不在備份檔裡…還原後登入同步會自動取回」,還原鈕照常可按。備份檔列出、但 zip 裡缺檔的照片仍是錯誤。
- 網址列直接開 `/api/photos/:id`:同 session 有家庭就能看到自己家庭的照片,跨家庭 404。
- 未登入:`photoDownloader.ensure` 不發請求;`pushPhotos` 不會執行(引擎沒 start)。

## 7. 測試

### 7.1 Worker(Miniflare-as-library,`worker/test/`)

harness:Miniflare 選項加 `kvNamespaces: ["PHOTOS"]`,`env.PHOTOS = await mf.getKVNamespace("PHOTOS")`;migration 改成讀 `worker/migrations/*.sql` 全部依檔名排序套用(目前寫死 `0001_init.sql`)。

- `photos.test.ts`:PUT 成功並更新用量;同 id 重傳冪等(用量不加倍);跨家庭 GET 404;超過 `PHOTO_MAX_BYTES` 413 `too_large`;配額滿 413 `quota_exceeded` 且 KV 沒有值;缺 header / id 格式錯 400;`store.put` 拋錯 503 且 D1 沒列;GET 有列但 KV 空 404 `not_ready`;GET header 帶寬高與 cache-control;`/api/me` 回 `photoBytesUsed`。
- `sweep.test.ts`:被 records `photoIds` 引用不標;被 pets `photoId` 引用不標;被已刪除紀錄引用且滿 24 小時 → 標;未滿 24 小時不標;標記後 KV 值與列都被刪;單次最多 200;刪除家庭後全部標記;`store.delete` 拋錯停止但已刪的列已清。
- `sync-push.test.ts` 加:兩個 push 交錯(A 讀完 → B 完整跑完 → A 寫)→ A 的 batch no-op、重跑後回 deduped / replaced;連續 3 次衝突 → 503 `retry`;`rev` 沒有空洞。

### 7.2 客戶端(vitest + fake-indexeddb)

- `db` v6 upgrade:既有照片 → `dirty: 1`;`photoRepo.add` 寫 `dirty: 1`;`putRemote` 冪等且 `dirty: 0`;`listDirty` / `countDirty` / `markUploaded`。
- `engine.test.ts`:`pushPhotos` 在 `pushAll` 之前;四種錯誤分支(quota / too_large / storage_unavailable / offline);`pendingPhotos` 隨 liveQuery 變動;成功後 `reset()` 被呼叫。
- `photoDownloader.test.ts`:同 id 去重;負快取 60 秒與 `reset`;併發上限 4;未登入不發請求;成功寫入 `photos` 表。
- `usePhotoUrl.test.tsx`:沒列時呼叫 `ensure` 恰好一次;有列時不呼叫。
- `api.test.ts`:`putBytes` / `getBytes` 的錯誤對應(非 JPEG 200 → `NetworkError`;JSON 4xx → `ApiError`)。
- 備份:匯出剝 `dirty`;還原 `dirty: 1`;`markAllDirty` 包含 photos。

### 7.3 e2e(Playwright,build + preview,無 Worker)

- 未登入時照片流程與現況相同(拍照 → 縮圖 → 看圖)。
- 家庭頁在 `page.route` mock `/api/me` 下顯示用量列。
- 上傳 / 下載本身不在 e2e。

## 8. 計畫順序(給 writing-plans 的骨架)

1. 共用常數、`0002_photos.sql`、harness 支援 KV 與多個 migration、`store.ts`。
2. `PUT` / `GET /api/photos/:id`、`/api/me` 用量。
3. `sweepPhotos` + Cron + 刪除家庭標記。
4. Push race 樂觀鎖(readPhase / writePhase 拆分 + 交錯測試)。
5. Dexie v6、`Photo.dirty`、`photoRepo` 新方法、備份剝 / 補 dirty、`markAllDirty` 含 photos。
6. `api.putBytes` / `getBytes`。
7. 引擎 `pushPhotos` + `SyncStatus` 欄位。
8. `photoDownloader` + `usePhotoUrl`。
9. UI:文案、家庭頁用量、`SyncStatusCard`。
10. 文件同步(規劃文件 §9 / §16.3 / §16.6 / §16.7、`CLAUDE.md` 兩條規則)、使用者步驟與實測清單。

## 9. 使用者要做的事(執行時不停下來等,集中列出)

1. `npx wrangler kv namespace create PHOTOS` → 把 id 填進 `wrangler.jsonc`(不需要綁卡)。
2. `npm run deploy`(先套 remote migration 0002,再上傳 Worker)。
3. 1.3 的六項實測。
4. 第二家庭隔離(M3-A 第 4 項)仍延後給朋友測。

## 10. 文件同步

- 規劃文件 §9:M3-B 範圍改成本 spec 內容;新增 M3-C(Passkey、登出所有裝置、刪除帳號、速率限制)。
- 規劃文件 §16.3 加 `photos` 表;§16.6「照片(M3-B)」段落改成 KV、顯示時下載、Cron 清理;§16.7 配額改成「每家庭 300 MB(KV 免費額度 1 GB 內),換 R2 後 1 GB」。
- `CLAUDE.md` 加:「照片 blob 只經 `photoRepo` 與 `src/sync/photoDownloader.ts`;Worker 端儲存後端只在 `worker/photos/store.ts` 出現,其他程式碼只用 `PhotoStore` 介面」。

## 11. 接受的限制

- iOS 沒有背景 JS:上傳與下載只在 App 開著時進行。
- KV 免費額度是整個帳號共用的 1 GB;300 MB/家庭的常數在家庭數多起來時要調低或換 R2。
- 沒有轉圈動畫;照片下載失敗只會在 60 秒後、重新掛載時,或下一輪同步成功後默默重試。
- `too_large` / `400` 的照片會被標為已上傳而永遠不同步(實務上不會發生:所有照片都經過 `compressToJpeg`)。
- 伺服器上沒被引用的照片標記後保留七天才刪,這段期間 KV 值仍佔空間(不計入配額);刪除家庭後的照片也是七天後才開始清(每天 200 張)。
- 紀錄離線超過七天(照片已上傳)才 push:照片已被刪除,其他裝置只看到佔位圖;原裝置的照片已是 `dirty: 0`,不會重傳。
- 備份只含這台裝置上已有的照片;缺的照片要靠還原後登入同步取回,若照片從未上傳過則取不回。

## 12. 換 R2 的路徑(備忘)

改 `worker/photos/store.ts` 為 R2 實作、`wrangler.jsonc` 的 `kv_namespaces` 換 `r2_buckets`、`PHOTO_QUOTA_BYTES` 調回 1 GB。既有資料:照片 id 都在 D1 `photos` 表,寫一個一次性端點逐張 KV get → R2 put,或 `get` 先讀 R2 沒有再讀 KV 並順手寫回 R2(懶搬)。客戶端與 API 不變。

## 13. M3-C(下一份 spec 的範圍)

Passkey / Face ID(含 WebAuthn 套件在 Workers 上的實測)、登出所有裝置、刪除帳號 `DELETE /api/me`(Apple 5.1.1(v))、登入路由速率限制;以及政策問題:能登入的人目前不經邀請就能建家庭,是否要改成只有受邀者能建。
