# M3-B 照片同步 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 同一家庭的另一台裝置看得到照片:本機照片上傳到 Workers KV,其他裝置在顯示時下載並快取;加上每家庭配額、伺服器孤兒清理,以及 push 併發 race 的樂觀鎖修法。

**Architecture:** 照片 blob 不走 `sync_rows`。本機 `photos` 表加 `dirty`(Dexie v6),同步引擎在 push 文字列前先逐張 `PUT /api/photos/:id`;Worker 把 bytes 放 KV(只在 `worker/photos/store.ts` 出現)、metadata 與配額放 D1 `photos` 表。`usePhotoUrl` 找不到本機列時呼叫 `photoDownloader.ensure(id)` 下載進本機表,`liveQuery` 讓畫面自己刷新。每日 Cron `sweepPhotos` 用 `json_each` 找出沒被 live 列引用的照片,標記後刪 KV。push 用 `households.last_rev` 當樂觀鎖,batch 每句都加述詞,衝突整批 no-op 後重讀重跑。

**Tech Stack:** Hono 4 + Cloudflare D1 + Workers KV(Miniflare-as-library 測試)、Dexie 4、React 19、Vitest 5 + fake-indexeddb、Playwright、zod 4。

**Spec:** `docs/superpowers/specs/2026-09-30-m3b-photo-sync-design.md`(執行者每個 task 都要讀 spec 對應章節)。

## Global Constraints

- 介面文字繁體中文;程式碼、註解、commit 英文。commit 訊息單行,結尾不加 trailer(controller 統一處理)。
- UI 不直接 import `@/data/db`;只經 `@/data/repos/*`。所有 API 呼叫走 `src/data/api.ts`。
- 圖示只用 lucide-react;顏色只用 token(`bg-primary`、`bg-destructive`、`bg-muted`、`text-destructive`、`text-muted-foreground`),不寫裸 hex;觸控目標 ≥ 44px。
- 可選欄位沒有值時省略或 `undefined`,不存 `null`(客戶端);伺服器 D1 欄位用 `NULL`。
- Worker 只能以相對路徑引用 `src/domain/` 的純函式(`../../src/domain/...`);Worker 端儲存後端只在 `worker/photos/store.ts` 出現,其他程式碼只用 `PhotoStore` 介面。
- 讀寫家庭資料的 SQL 一律以 session 的 `household_id` 限定範圍。
- 常數(spec §3.5):`PHOTO_MAX_BYTES = 400 * 1024`、`PHOTO_QUOTA_BYTES = 300 * 1024 * 1024`;KV key = `photo/<household_id>/<photo_id>`;Cron `17 19 * * *`;`SWEEP_GRACE_MS = 24 h`、`SWEEP_DELETE_LIMIT = 200`;下載負快取 60 s、併發 4;上傳 `storage_unavailable` 退避 10 分鐘;push 樂觀鎖最多 3 次。
- 每個 task 結束前:`npm run typecheck`、`npm run test` 通過;動到 UI 的 task 再加 `npm run build`。Task 9 加 `npm run test:e2e`。
- 測試環境:Worker 測試用 `worker/test/harness.ts`(Miniflare D1 + KV),客戶端測試用 fake-indexeddb(`src/test/setup.ts`)。
- Dexie 索引不能用 boolean;`dirty` 是 `0 | 1`。

## Review Focus

1. `GET /api/photos/<非 UUID 字串>` 必須回 404 `not_found`,不能 500(D1 查詢對任意字串都安全)。→ Task 2 測試。
2. `sweepPhotos` 遇到 `sync_rows.data` 沒有 `photoIds` 的 records 列(舊資料)不能炸,也不能把所有照片都標成孤兒(`NOT IN` 子查詢不可含 NULL)。→ Task 3 測試。
3. 已被 sweep 標記 `deleted_at` 的照片,再被 PUT 一次(例如另一台裝置補傳或還原備份)要過配額檢查並復活(`deleted_at = NULL`)。→ Task 2 測試。
4. 帳號快取是 M3-A 寫的(`household` 沒有 `photoBytesUsed`)時,家庭頁用量列要顯示 0,不能 NaN。→ Task 9 的 `photoUsage` 測試。
5. `x-photo-created-at` 帶 `+08:00` 位移的照片,PUT 要收、GET 要原樣回傳。→ Task 2 測試。

## File Structure

**共用**
- `src/domain/sync/types.ts`(修改):`PHOTO_MAX_BYTES`、`PHOTO_QUOTA_BYTES`;`AccountHousehold.photoBytesUsed?`、`photoQuotaBytes?`。

**Worker**
- `worker/migrations/0002_photos.sql`(新增):`photos` 表。
- `worker/env.ts`(修改):`PHOTOS: KVNamespace`。
- `worker/photos/store.ts`(新增):`PhotoStore` 介面、`kvPhotoStore`、`photoKey`。唯一知道 KV 的檔案。
- `worker/photos/usage.ts`(新增):`photoBytesUsed(db, householdId)`(獨立檔避免 `session.ts` ↔ `routes.ts` 循環)。
- `worker/photos/routes.ts`(新增):`PUT` / `GET /api/photos/:id`。
- `worker/photos/sweep.ts`(新增):`sweepPhotos(env, now, store?)`。
- `worker/auth/session.ts`(修改):`loadAccount` 帶用量。
- `worker/households/model.ts`、`worker/households/routes.ts`(修改):建立家庭回用量欄位;刪除家庭標記照片。
- `worker/sync/routes.ts`(修改):`readPhase` / `writePhase` / `runPush` 樂觀鎖。
- `worker/app.ts`、`worker/index.ts`(修改):掛路由;`scheduled` handler。
- `worker/test/harness.ts`(修改):KV namespace、套用所有 migration。
- `worker/test/store.test.ts`、`photos.test.ts`、`sweep.test.ts`(新增);`sync-push.test.ts`、`households.test.ts`(修改)。
- `wrangler.jsonc`(修改):`kv_namespaces`、`triggers`。

**客戶端**
- `src/data/types.ts`(修改):`Photo.dirty`。
- `src/data/db.ts`(修改):v6、`SCHEMA_VERSION = 6`。
- `src/data/repos/photoRepo.ts`(修改):`listDirty`、`countDirty`、`markUploaded`、`putRemote`;`add` / `rowFromBytes` 寫 dirty。
- `src/data/repos/syncRepo.ts`(修改):`markAllDirty` 含 photos。
- `src/data/api.ts`(修改):`putBytes`、`getBytes`。
- `src/sync/engine.ts`(修改):`pushPhotos`、`pendingPhotos`、`photoQuotaExceeded`。
- `src/sync/photoDownloader.ts`(新增):`ensure`、`reset`。
- `src/hooks/usePhotoUrl.ts`(修改):sentinel + `ensure`。
- `src/domain/photoUsage.ts`(新增):`formatMb`、`usageRatio`。
- `src/components/PhotoThumb.tsx`、`PetAvatar.tsx`、`account/WipeLocalDialog.tsx`、`account/SyncStatusCard.tsx`、`src/pages/more/HouseholdPage.tsx`(修改)。
- 測試:`src/data/db.test.ts`、`repos/photoRepo.test.ts`、`repos/syncRepo.test.ts`、`repos/backupRepo.test.ts`、`src/data/api.test.ts`、`src/sync/engine.test.ts`、`src/sync/photoDownloader.test.ts`(新增)、`src/hooks/usePhotoUrl.test.tsx`(新增)、`src/domain/photoUsage.test.ts`(新增)、`src/domain/sync/statusText.test.ts`、`tests/e2e/account.spec.ts`。

**文件**
- `docs/specs/狗狗健康記錄App-規劃文件-v3.md`、`CLAUDE.md`、本計畫的「執行紀錄」。

---

### Task 1: 共用常數、migration、KV 儲存介面與測試 harness

**Files:**
- Modify: `src/domain/sync/types.ts`
- Create: `worker/migrations/0002_photos.sql`
- Modify: `worker/env.ts`
- Create: `worker/photos/store.ts`
- Modify: `worker/test/harness.ts`
- Modify: `wrangler.jsonc`
- Test: `worker/test/store.test.ts`、`worker/test/app.test.ts`

**Interfaces:**
- Produces: `PHOTO_MAX_BYTES: number`、`PHOTO_QUOTA_BYTES: number`(`src/domain/sync/types.ts`);`AccountHousehold` 多兩個可選欄位;`Env.PHOTOS: KVNamespace`;`PhotoStore { put(key, bytes: ArrayBuffer): Promise<void>; get(key): Promise<ArrayBuffer | null>; delete(key): Promise<void> }`、`kvPhotoStore(kv: KVNamespace): PhotoStore`、`photoKey(householdId, photoId): string`;harness 的 `env.PHOTOS` 是真的 Miniflare KV,migrations 目錄下所有 `*.sql` 依檔名套用。

- [ ] **Step 1: 加共用常數與 `AccountHousehold` 欄位**

在 `src/domain/sync/types.ts` 把 `AccountHousehold` 改成:

```ts
export interface AccountHousehold {
  id: string;
  name: string;
  joinedAt: string;
  icsToken: string;
  /** Absent only in an account cache written before M3-B. */
  photoBytesUsed?: number;
  photoQuotaBytes?: number;
}
```

檔尾(`PULL_LIMIT` 之後)加:

```ts
/** Photo blobs: the client compresses to ≤300 KB (src/platform/imageCompress.ts); the server allows a little slack. */
export const PHOTO_MAX_BYTES = 400 * 1024;
/** Per-household photo quota. KV's free tier is 1 GB per account; raise this back to 1 GB once photos move to R2. */
export const PHOTO_QUOTA_BYTES = 300 * 1024 * 1024;
```

- [ ] **Step 2: 寫 migration**

建立 `worker/migrations/0002_photos.sql`(註解獨立成行,harness 只會剝掉整行以 `--` 開頭的註解):

```sql
-- M3-B: photo metadata and quota accounting. Bytes live in the PHOTOS KV namespace under photo/<household_id>/<id>.
-- created_at is the client's createdAt; deleted_at is set by the sweep or by household deletion,
-- and the daily cron deletes the KV value first, then the row.
CREATE TABLE photos (
  household_id TEXT NOT NULL,
  id TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  uploaded_at TEXT NOT NULL,
  deleted_at TEXT,
  PRIMARY KEY (household_id, id)
);
CREATE INDEX photos_deleted ON photos (deleted_at);
```

- [ ] **Step 3: Env 加 KV binding,wrangler 加 namespace**

`worker/env.ts`:

```ts
export interface Env {
  DB: D1Database;
  PHOTOS: KVNamespace;
  ASSETS: { fetch(request: Request): Promise<Response> };
  APP_ORIGIN: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
}
```

`wrangler.jsonc` 在 `d1_databases` 之後加(id 由使用者在 Task 10 的步驟以 `npx wrangler kv namespace create PHOTOS` 的輸出取代;本機 `wrangler dev` 不驗證 id):

```jsonc
  "kv_namespaces": [
    {
      "binding": "PHOTOS",
      "id": "replace-with-wrangler-kv-namespace-create-output"
    }
  ],
```

- [ ] **Step 4: 寫 store 的失敗測試**

建立 `worker/test/store.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { kvPhotoStore, photoKey } from "../photos/store";
import { createTestEnv, type TestEnv } from "./harness";

describe("photo store", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv();
  });
  afterAll(() => t.dispose());

  it("builds the key from household and photo id", () => {
    expect(photoKey("h1", "p1")).toBe("photo/h1/p1");
  });

  it("round-trips bytes through KV and deletes them", async () => {
    const store = kvPhotoStore(t.env.PHOTOS);
    const key = photoKey("h1", "p1");
    expect(await store.get(key)).toBeNull();
    await store.put(key, new Uint8Array([1, 2, 3]).buffer);
    expect(new Uint8Array((await store.get(key))!)).toEqual(new Uint8Array([1, 2, 3]));
    await store.delete(key);
    expect(await store.get(key)).toBeNull();
  });
});
```

在 `worker/test/app.test.ts` 的第一個 `it` 後加一個:

```ts
  it("applies every migration in order", async () => {
    const row = await t.db.prepare("SELECT count(*) AS n FROM photos").first<{ n: number }>();
    expect(row?.n).toBe(0);
  });
```

- [ ] **Step 5: 跑測試確認失敗**

Run: `npx vitest run --project worker worker/test/store.test.ts worker/test/app.test.ts`
Expected: FAIL — `Cannot find module '../photos/store'`;`no such table: photos`。

- [ ] **Step 6: 寫 store.ts**

建立 `worker/photos/store.ts`:

```ts
/**
 * The only file that knows where photo bytes live. Routes and the sweep use PhotoStore,
 * so moving to R2 later means a new implementation here plus the wrangler binding.
 */
export interface PhotoStore {
  put(key: string, bytes: ArrayBuffer): Promise<void>;
  get(key: string): Promise<ArrayBuffer | null>;
  delete(key: string): Promise<void>;
}

export function photoKey(householdId: string, photoId: string): string {
  return `photo/${householdId}/${photoId}`;
}

export function kvPhotoStore(kv: KVNamespace): PhotoStore {
  return {
    put: (key, bytes) => kv.put(key, bytes),
    get: (key) => kv.get(key, "arrayBuffer"),
    delete: (key) => kv.delete(key),
  };
}
```

- [ ] **Step 7: harness 加 KV 與多 migration**

把 `worker/test/harness.ts` 的開頭到 `createTestEnv` 改成:

```ts
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { createApp } from "../app";
import { createSession } from "../auth/session";
import type { Env } from "../env";

const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations/", import.meta.url));

export interface TestEnv {
  env: Env;
  db: D1Database;
  app: ReturnType<typeof createApp>;
  dispose(): Promise<void>;
}

/** A real D1 (workerd SQLite) and KV per test file; every migration is split on ';' and applied in file-name order. */
export async function createTestEnv(): Promise<TestEnv> {
  // Miniflare 5 takes a new config shape; the v4-style options go through its converter.
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: "export default { fetch() { return new Response(null, { status: 404 }); } }",
      d1Databases: { DB: "pet-health-test" },
      kvNamespaces: { PHOTOS: "photos-test" },
    }),
  );
  const db = (await mf.getD1Database("DB")) as unknown as D1Database;
  const sql = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(join(MIGRATIONS_DIR, f), "utf8"))
    .join("\n")
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  const statements = sql.split(";").map((s) => s.trim()).filter(Boolean);
  await db.batch(statements.map((s) => db.prepare(s)));
  const env: Env = {
    DB: db,
    PHOTOS: (await mf.getKVNamespace("PHOTOS")) as unknown as KVNamespace,
    ASSETS: { fetch: async () => new Response("asset", { status: 200 }) },
    APP_ORIGIN: "http://localhost:5173",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-secret",
  };
  return { env, db, app: createApp(), dispose: () => mf.dispose() };
}
```

其餘(`sessionCookieFrom`、`seedUser`、`signedInHeaders`)不動。

- [ ] **Step 8: 跑測試與型別檢查**

Run: `npx vitest run --project worker`
Expected: 全部 PASS(含新的 store 與 migration 測試)。

Run: `npm run typecheck`
Expected: 0 errors。

- [ ] **Step 9: Commit**

```bash
git add src/domain/sync/types.ts worker/migrations/0002_photos.sql worker/env.ts worker/photos/store.ts worker/test/harness.ts worker/test/store.test.ts worker/test/app.test.ts wrangler.jsonc
git commit -m "feat(worker): photos table, KV photo store and shared photo constants"
```

---

### Task 2: `PUT` / `GET /api/photos/:id` 與 `/api/me` 用量

**Files:**
- Create: `worker/photos/usage.ts`
- Create: `worker/photos/routes.ts`
- Modify: `worker/auth/session.ts`(`loadAccount`)
- Modify: `worker/households/model.ts`(`createHousehold`)
- Modify: `worker/app.ts`
- Test: `worker/test/photos.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `PhotoStore`、`photoKey`、`kvPhotoStore`、`PHOTO_MAX_BYTES`、`PHOTO_QUOTA_BYTES`、`Env.PHOTOS`。
- Produces: `photoBytesUsed(db: D1Database, householdId: string): Promise<number>`(`worker/photos/usage.ts`);路由 `PUT /api/photos/:id`(body JPEG bytes;header `content-type: image/jpeg`、`x-photo-width`、`x-photo-height`、`x-photo-created-at`;回 `{ bytesUsed }`)與 `GET /api/photos/:id`(回 bytes + 同名 header);`GET /api/me` 的 `household.photoBytesUsed` / `photoQuotaBytes`。錯誤碼見 spec §4.7。

- [ ] **Step 1: 寫失敗測試**

建立 `worker/test/photos.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PHOTO_MAX_BYTES, PHOTO_QUOTA_BYTES } from "../../src/domain/sync/types";
import { photoKey } from "../photos/store";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const JSON_H = { "content-type": "application/json" };
const ID = "0f7c2a1e-4b3d-4c5e-8f6a-1b2c3d4e5f60";
const ID2 = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const CREATED = "2026-09-30T08:00:00.000Z";

function photoHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { "content-type": "image/jpeg", "x-photo-width": "1600", "x-photo-height": "1200", "x-photo-created-at": CREATED, ...extra };
}

describe("photo blobs", () => {
  let t: TestEnv;
  let amy: { Cookie: string };
  let cal: { Cookie: string };
  let amyHome: string;
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "amy" });
    await seedUser(t.db, { id: "cal" });
    amy = await signedInHeaders(t.db, "amy");
    cal = await signedInHeaders(t.db, "cal");
    for (const [h, name] of [[amy, "A"], [cal, "C"]] as const) {
      await t.app.request("/api/households", { method: "POST", headers: { ...h, ...JSON_H }, body: JSON.stringify({ name }) }, t.env);
    }
    amyHome = (await t.db.prepare("SELECT household_id FROM users WHERE id = 'amy'").first<{ household_id: string }>())!.household_id;
  });
  afterAll(() => t.dispose());

  function put(id: string, bytes: Uint8Array, headers: Record<string, string> = photoHeaders(), who = amy, env = t.env) {
    return t.app.request(`/api/photos/${id}`, { method: "PUT", headers: { ...who, ...headers }, body: bytes }, env);
  }

  it("requires a household", async () => {
    await seedUser(t.db, { id: "nohome" });
    const h = await signedInHeaders(t.db, "nohome");
    expect((await put(ID, new Uint8Array([1]), photoHeaders(), h)).status).toBe(403);
    expect((await t.app.request(`/api/photos/${ID}`, { headers: h }, t.env)).status).toBe(403);
  });

  it("stores a photo, reports usage and serves it back with its headers", async () => {
    const res = await put(ID, new Uint8Array([1, 2, 3, 4]));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ bytesUsed: 4 });
    const row = await t.db.prepare("SELECT byte_size, width, height, created_at, deleted_at FROM photos WHERE household_id = ? AND id = ?").bind(amyHome, ID).first();
    expect(row).toMatchObject({ byte_size: 4, width: 1600, height: 1200, created_at: CREATED, deleted_at: null });
    expect(await t.env.PHOTOS.get(photoKey(amyHome, ID), "arrayBuffer")).not.toBeNull();

    const get = await t.app.request(`/api/photos/${ID}`, { headers: amy }, t.env);
    expect(get.status).toBe(200);
    expect(get.headers.get("content-type")).toBe("image/jpeg");
    expect(get.headers.get("x-photo-width")).toBe("1600");
    expect(get.headers.get("x-photo-height")).toBe("1200");
    expect(get.headers.get("x-photo-created-at")).toBe(CREATED);
    expect(get.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(new Uint8Array(await get.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it("re-uploading the same id is idempotent for usage", async () => {
    const res = await put(ID, new Uint8Array([1, 2, 3, 4]));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ bytesUsed: 4 });
  });

  it("keeps a created-at with a UTC offset as sent", async () => {
    const created = "2026-09-30T16:00:00.000+08:00";
    expect((await put(ID2, new Uint8Array([9]), photoHeaders({ "x-photo-created-at": created }))).status).toBe(200);
    const get = await t.app.request(`/api/photos/${ID2}`, { headers: amy }, t.env);
    expect(get.headers.get("x-photo-created-at")).toBe(created);
  });

  it("another household cannot see the photo, and an unknown or malformed id is 404 not 500", async () => {
    const other = await t.app.request(`/api/photos/${ID}`, { headers: cal }, t.env);
    expect(other.status).toBe(404);
    expect(await other.json()).toEqual({ error: "not_found" });
    expect((await t.app.request("/api/photos/not-a-uuid", { headers: amy }, t.env)).status).toBe(404);
    expect((await t.app.request("/api/photos/9f9f9f9f-0000-4000-8000-000000000000", { headers: amy }, t.env)).status).toBe(404);
  });

  it("rejects a bad id, wrong content type, missing or bad headers and an empty body", async () => {
    expect((await put("not-a-uuid", new Uint8Array([1]))).status).toBe(400);
    expect((await put(ID2, new Uint8Array([1]), photoHeaders({ "content-type": "image/png" }))).status).toBe(400);
    const noWidth = photoHeaders();
    delete noWidth["x-photo-width"];
    expect((await put(ID2, new Uint8Array([1]), noWidth)).status).toBe(400);
    expect((await put(ID2, new Uint8Array([1]), photoHeaders({ "x-photo-height": "0" }))).status).toBe(400);
    expect((await put(ID2, new Uint8Array([1]), photoHeaders({ "x-photo-created-at": "yesterday" }))).status).toBe(400);
    expect((await put(ID2, new Uint8Array([]))).status).toBe(400);
  });

  it("rejects a body over PHOTO_MAX_BYTES", async () => {
    const res = await put(ID2, new Uint8Array(PHOTO_MAX_BYTES + 1));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "too_large" });
  });

  it("refuses a new photo that would exceed the quota and writes nothing", async () => {
    const filler = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    await t.db.prepare("INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at) VALUES (?, ?, ?, 1, 1, ?, ?)")
      .bind(amyHome, filler, PHOTO_QUOTA_BYTES - 6, CREATED, CREATED).run();
    const fresh = "2b2b2b2b-2b2b-4b2b-8b2b-2b2b2b2b2b2b";
    const res = await put(fresh, new Uint8Array([1, 2, 3, 4]));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "quota_exceeded" });
    expect(await t.env.PHOTOS.get(photoKey(amyHome, fresh), "arrayBuffer")).toBeNull();
    expect(await t.db.prepare("SELECT count(*) AS n FROM photos WHERE id = ?").bind(fresh).first<{ n: number }>()).toEqual({ n: 0 });
    // an existing live photo skips the quota check
    expect((await put(ID, new Uint8Array([1, 2, 3, 4]))).status).toBe(200);
    await t.db.prepare("DELETE FROM photos WHERE id = ?").bind(filler).run();
  });

  it("revives a photo the sweep had marked deleted", async () => {
    await t.db.prepare("UPDATE photos SET deleted_at = ? WHERE household_id = ? AND id = ?").bind(CREATED, amyHome, ID2).run();
    expect((await t.app.request(`/api/photos/${ID2}`, { headers: amy }, t.env)).status).toBe(404);
    expect((await put(ID2, new Uint8Array([9]))).status).toBe(200);
    const row = await t.db.prepare("SELECT deleted_at FROM photos WHERE household_id = ? AND id = ?").bind(amyHome, ID2).first<{ deleted_at: string | null }>();
    expect(row?.deleted_at).toBeNull();
    expect((await t.app.request(`/api/photos/${ID2}`, { headers: amy }, t.env)).status).toBe(200);
  });

  it("answers 503 storage_unavailable when the store fails and leaves no row", async () => {
    const broken = {
      put: async () => { throw new Error("kv down"); },
      get: t.env.PHOTOS.get.bind(t.env.PHOTOS),
      delete: t.env.PHOTOS.delete.bind(t.env.PHOTOS),
    } as unknown as KVNamespace;
    const id = "3c3c3c3c-3c3c-4c3c-8c3c-3c3c3c3c3c3c";
    const res = await put(id, new Uint8Array([1]), photoHeaders(), amy, { ...t.env, PHOTOS: broken });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "storage_unavailable" });
    expect(await t.db.prepare("SELECT count(*) AS n FROM photos WHERE id = ?").bind(id).first<{ n: number }>()).toEqual({ n: 0 });
  });

  it("answers 404 not_ready when the row exists but KV has no value yet", async () => {
    const id = "4d4d4d4d-4d4d-4d4d-8d4d-4d4d4d4d4d4d";
    await t.db.prepare("INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at) VALUES (?, ?, 1, 1, 1, ?, ?)").bind(amyHome, id, CREATED, CREATED).run();
    const res = await t.app.request(`/api/photos/${id}`, { headers: amy }, t.env);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_ready" });
  });

  it("/api/me carries the household's photo usage and quota", async () => {
    const me = (await (await t.app.request("/api/me", { headers: amy }, t.env)).json()) as { household: { photoBytesUsed: number; photoQuotaBytes: number } };
    expect(me.household.photoQuotaBytes).toBe(PHOTO_QUOTA_BYTES);
    expect(me.household.photoBytesUsed).toBe(4 + 1 + 1); // ID, ID2 and the not_ready row
    const calMe = (await (await t.app.request("/api/me", { headers: cal }, t.env)).json()) as { household: { photoBytesUsed: number } };
    expect(calMe.household.photoBytesUsed).toBe(0);
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run --project worker worker/test/photos.test.ts`
Expected: FAIL — `/api/photos/...` 回 404(路由不存在),`/api/me` 沒有 `photoQuotaBytes`。

- [ ] **Step 3: 寫 usage.ts**

建立 `worker/photos/usage.ts`:

```ts
/** Live photo bytes of one household; deleted-but-not-yet-swept rows do not count. */
export async function photoBytesUsed(db: D1Database, householdId: string): Promise<number> {
  const row = await db
    .prepare("SELECT COALESCE(SUM(byte_size), 0) AS n FROM photos WHERE household_id = ? AND deleted_at IS NULL")
    .bind(householdId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}
```

- [ ] **Step 4: 寫 routes.ts**

建立 `worker/photos/routes.ts`:

```ts
import { Hono } from "hono";
import { z } from "zod";
import { PHOTO_MAX_BYTES, PHOTO_QUOTA_BYTES } from "../../src/domain/sync/types";
import { requireHousehold, requireSession } from "../auth/session";
import type { AppEnv } from "../env";
import { nowIso } from "../lib/ids";
import { kvPhotoStore, photoKey } from "./store";
import { photoBytesUsed } from "./usage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const dimension = z.coerce.number().int().min(1).max(10000);
const metaSchema = z.object({ width: dimension, height: dimension, createdAt: z.iso.datetime({ offset: true }) });

export const photoRoutes = new Hono<AppEnv>();
photoRoutes.use("*", requireSession, requireHousehold);

/** Idempotent: the same id can be sent again (retry, second device, restored backup). */
photoRoutes.put("/:id", async (c) => {
  const id = c.req.param("id");
  if (!UUID.test(id)) return c.json({ error: "bad_request", message: "id" }, 400);
  if (!(c.req.header("content-type") ?? "").startsWith("image/jpeg")) return c.json({ error: "bad_request", message: "content-type" }, 400);
  const meta = metaSchema.safeParse({ width: c.req.header("x-photo-width"), height: c.req.header("x-photo-height"), createdAt: c.req.header("x-photo-created-at") });
  if (!meta.success) return c.json({ error: "bad_request", message: "x-photo headers" }, 400);
  // The real length, not content-length: a client cannot lie its way past the limit.
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength === 0) return c.json({ error: "bad_request", message: "empty body" }, 400);
  if (bytes.byteLength > PHOTO_MAX_BYTES) return c.json({ error: "too_large" }, 413);

  const hid = c.get("user").householdId!;
  const db = c.env.DB;
  const existing = await db.prepare("SELECT deleted_at FROM photos WHERE household_id = ? AND id = ?").bind(hid, id).first<{ deleted_at: string | null }>();
  const live = existing !== null && existing !== undefined && existing.deleted_at === null;
  if (!live && (await photoBytesUsed(db, hid)) + bytes.byteLength > PHOTO_QUOTA_BYTES) return c.json({ error: "quota_exceeded" }, 413);

  // KV first: if the row write fails the client retries and overwrites the same bytes; the other
  // order could leave a row without a value while the client believes the upload is done.
  try {
    await kvPhotoStore(c.env.PHOTOS).put(photoKey(hid, id), bytes);
  } catch (err) {
    console.error(err);
    return c.json({ error: "storage_unavailable" }, 503);
  }
  await db
    .prepare(
      `INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
       ON CONFLICT(household_id, id) DO UPDATE SET byte_size = excluded.byte_size, width = excluded.width, height = excluded.height,
         created_at = excluded.created_at, uploaded_at = excluded.uploaded_at, deleted_at = NULL`,
    )
    .bind(hid, id, bytes.byteLength, meta.data.width, meta.data.height, meta.data.createdAt, nowIso())
    .run();
  return c.json({ bytesUsed: await photoBytesUsed(db, hid) });
});

photoRoutes.get("/:id", async (c) => {
  const hid = c.get("user").householdId!;
  const id = c.req.param("id");
  const row = await c.env.DB.prepare("SELECT width, height, created_at FROM photos WHERE household_id = ? AND id = ? AND deleted_at IS NULL")
    .bind(hid, id)
    .first<{ width: number; height: number; created_at: string }>();
  if (!row) return c.json({ error: "not_found" }, 404);
  // KV is eventually consistent (up to 60 s) and a put may have failed after the row was written.
  const bytes = await kvPhotoStore(c.env.PHOTOS).get(photoKey(hid, id));
  if (bytes === null) return c.json({ error: "not_ready" }, 404);
  return c.body(bytes, 200, {
    "content-type": "image/jpeg",
    "x-photo-width": String(row.width),
    "x-photo-height": String(row.height),
    "x-photo-created-at": row.created_at,
    "cache-control": "private, max-age=31536000, immutable",
  });
});
```

- [ ] **Step 5: `/api/me` 與建立家庭帶用量,掛路由**

`worker/auth/session.ts`:在 import 區加

```ts
import { PHOTO_QUOTA_BYTES } from "../../src/domain/sync/types";
import { photoBytesUsed } from "../photos/usage";
```

把 `loadAccount` 最後一行改成:

```ts
  return {
    ...base,
    household: { id: h.id, name: h.name, joinedAt: user.joinedAt, icsToken: h.ics_token, photoBytesUsed: await photoBytesUsed(db, h.id), photoQuotaBytes: PHOTO_QUOTA_BYTES },
  };
```

`worker/households/model.ts`:import 加 `import { PHOTO_QUOTA_BYTES } from "../../src/domain/sync/types";`(與既有的 type import 合併成一行也可),`createHousehold` 的 return 改成:

```ts
  return { id, name, joinedAt: now, icsToken, photoBytesUsed: 0, photoQuotaBytes: PHOTO_QUOTA_BYTES };
```

`worker/app.ts`:import 加 `import { photoRoutes } from "./photos/routes";`,在 `app.route("/api/sync", syncRoutes);` 之後加 `app.route("/api/photos", photoRoutes);`。

- [ ] **Step 6: 跑測試與型別檢查**

Run: `npx vitest run --project worker`
Expected: 全部 PASS(`households.test.ts` 的 `toMatchObject` 不受新增欄位影響;若有 `toEqual` 比對整個 household 物件而失敗,把該斷言改成 `toMatchObject`)。

Run: `npm run typecheck`
Expected: 0 errors。

- [ ] **Step 7: Commit**

```bash
git add worker/photos/usage.ts worker/photos/routes.ts worker/auth/session.ts worker/households/model.ts worker/app.ts worker/test/photos.test.ts
git commit -m "feat(worker): photo blob upload and download with per-household quota"
```

---

### Task 3: 每日清理 `sweepPhotos`、Cron 與刪除家庭標記

**Files:**
- Create: `worker/photos/sweep.ts`
- Modify: `worker/index.ts`
- Modify: `worker/households/routes.ts`(`DELETE /`)
- Modify: `wrangler.jsonc`
- Test: `worker/test/sweep.test.ts`、`worker/test/households.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `PhotoStore`、`kvPhotoStore`、`photoKey`、`Env.PHOTOS`。
- Produces: `sweepPhotos(env: Pick<Env, "DB" | "PHOTOS">, now: Date, store?: PhotoStore): Promise<{ marked: number; deleted: number }>`;`SWEEP_GRACE_MS`、`SWEEP_DELETE_LIMIT`;Worker `scheduled` handler;刪除家庭時 `photos.deleted_at` 全部標記。

- [ ] **Step 1: 寫失敗測試**

建立 `worker/test/sweep.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { kvPhotoStore, photoKey } from "../photos/store";
import { SWEEP_DELETE_LIMIT, sweepPhotos } from "../photos/sweep";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const NOW = new Date("2026-09-30T19:17:00.000Z");
const OLD = "2026-09-28T00:00:00.000Z"; // uploaded more than 24 h before NOW
const FRESH = "2026-09-30T10:00:00.000Z"; // uploaded less than 24 h before NOW

describe("sweepPhotos", () => {
  let t: TestEnv;
  let hid: string;
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "amy" });
    const amy = await signedInHeaders(t.db, "amy");
    await t.app.request("/api/households", { method: "POST", headers: { ...amy, "content-type": "application/json" }, body: JSON.stringify({ name: "A" }) }, t.env);
    hid = (await t.db.prepare("SELECT household_id FROM users WHERE id = 'amy'").first<{ household_id: string }>())!.household_id;
  });
  afterAll(() => t.dispose());

  async function photo(id: string, uploadedAt: string, household = hid) {
    await t.db.prepare("INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at) VALUES (?, ?, 1, 1, 1, ?, ?)").bind(household, id, uploadedAt, uploadedAt).run();
    await t.env.PHOTOS.put(photoKey(household, id), new Uint8Array([1]).buffer);
  }
  async function syncRow(table: string, id: string, data: Record<string, unknown>, deletedAt: string | null = null) {
    await t.db.prepare("INSERT INTO sync_rows (household_id, table_name, id, rev, updated_at, deleted_at, data) VALUES (?, ?, ?, 1, ?, ?, ?)").bind(hid, table, id, OLD, deletedAt, JSON.stringify(data)).run();
  }
  async function deletedAtOf(id: string) {
    return (await t.db.prepare("SELECT deleted_at FROM photos WHERE id = ?").bind(id).first<{ deleted_at: string | null }>())?.deleted_at;
  }

  it("marks only unreferenced photos past the grace period, then deletes marked ones from KV and D1", async () => {
    await photo("avatar", OLD);
    await photo("attached", OLD);
    await photo("on-deleted-record", OLD);
    await photo("orphan-old", OLD);
    await photo("orphan-fresh", FRESH);
    await syncRow("pets", "p1", { id: "p1", photoId: "avatar" });
    await syncRow("pets", "p2", { id: "p2" }); // no photoId: must not poison the NOT IN list with NULL
    await syncRow("records", "r1", { id: "r1", photoIds: ["attached"] });
    await syncRow("records", "r2", { id: "r2", photoIds: ["on-deleted-record"] }, OLD);
    await syncRow("records", "r3", { id: "r3" }); // legacy row without photoIds

    const first = await sweepPhotos(t.env, NOW);
    expect(first.marked).toBe(2);
    expect(first.deleted).toBe(2);
    expect(await deletedAtOf("avatar")).toBeNull();
    expect(await deletedAtOf("attached")).toBeNull();
    expect(await deletedAtOf("orphan-fresh")).toBeNull();
    // marked rows are deleted in the same run: row gone, KV value gone
    expect(await deletedAtOf("on-deleted-record")).toBeUndefined();
    expect(await deletedAtOf("orphan-old")).toBeUndefined();
    expect(await t.env.PHOTOS.get(photoKey(hid, "orphan-old"), "arrayBuffer")).toBeNull();
    expect(await t.env.PHOTOS.get(photoKey(hid, "attached"), "arrayBuffer")).not.toBeNull();

    const second = await sweepPhotos(t.env, NOW);
    expect(second).toEqual({ marked: 0, deleted: 0 });
  });

  it("deletes at most SWEEP_DELETE_LIMIT rows per run", async () => {
    for (let i = 0; i < SWEEP_DELETE_LIMIT + 5; i++) {
      await t.db.prepare("INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at, deleted_at) VALUES (?, ?, 1, 1, 1, ?, ?, ?)").bind(hid, `bulk${i}`, OLD, OLD, OLD).run();
    }
    const res = await sweepPhotos(t.env, NOW);
    expect(res.deleted).toBe(SWEEP_DELETE_LIMIT);
    expect((await t.db.prepare("SELECT count(*) AS n FROM photos WHERE deleted_at IS NOT NULL").first<{ n: number }>())?.n).toBe(5);
    expect((await sweepPhotos(t.env, NOW)).deleted).toBe(5);
  });

  it("stops the run when the store fails, keeping the rows it could not delete", async () => {
    await photo("stuck-a", OLD);
    await photo("stuck-b", OLD);
    await t.db.prepare("UPDATE photos SET deleted_at = ? WHERE id IN ('stuck-a', 'stuck-b')").bind(OLD).run();
    let calls = 0;
    const store = {
      ...kvPhotoStore(t.env.PHOTOS),
      delete: async (key: string) => {
        if (++calls === 2) throw new Error("kv limit");
        await t.env.PHOTOS.delete(key);
      },
    };
    const res = await sweepPhotos(t.env, NOW, store);
    expect(res.deleted).toBe(1);
    expect((await t.db.prepare("SELECT count(*) AS n FROM photos WHERE deleted_at IS NOT NULL").first<{ n: number }>())?.n).toBe(1);
  });
});
```

在 `worker/test/households.test.ts` 的 `describe` 內最後加一個獨立測試:

```ts
  it("deleting the household marks its photos for the sweep", async () => {
    await seedUser(t.db, { id: "dana" });
    const dana = await signedInHeaders(t.db, "dana");
    await t.app.request("/api/households", { method: "POST", headers: { ...dana, "content-type": "application/json" }, body: JSON.stringify({ name: "D" }) }, t.env);
    const hid = (await t.db.prepare("SELECT household_id FROM users WHERE id = 'dana'").first<{ household_id: string }>())!.household_id;
    await t.db.prepare("INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at) VALUES (?, 'dp1', 1, 1, 1, 'x', 'x')").bind(hid).run();
    expect((await t.app.request("/api/households", { method: "DELETE", headers: dana }, t.env)).status).toBe(204);
    const row = await t.db.prepare("SELECT deleted_at FROM photos WHERE household_id = ? AND id = 'dp1'").bind(hid).first<{ deleted_at: string | null }>();
    expect(row?.deleted_at).toEqual(expect.any(String));
  });
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run --project worker worker/test/sweep.test.ts worker/test/households.test.ts`
Expected: FAIL — `Cannot find module '../photos/sweep'`;刪除家庭後 `deleted_at` 仍為 `null`。

- [ ] **Step 3: 寫 sweep.ts**

建立 `worker/photos/sweep.ts`:

```ts
import type { Env } from "../env";
import { kvPhotoStore, photoKey, type PhotoStore } from "./store";

/** A photo uploaded less than this long ago may belong to a record the client has not pushed yet. */
export const SWEEP_GRACE_MS = 24 * 60 * 60 * 1000;
/** KV's free tier allows 1,000 deletes a day; one run stays well under it. */
export const SWEEP_DELETE_LIMIT = 200;

// Live references: photoIds of records and photoId of pets that are not soft-deleted.
// Neither branch yields NULL (json_each values are strings; the pets branch filters NULL),
// so NOT IN cannot collapse to "nothing matches".
const MARK_ORPHANS = `
  UPDATE photos SET deleted_at = ?
  WHERE household_id = ? AND deleted_at IS NULL AND uploaded_at < ?
    AND id NOT IN (
      SELECT je.value FROM sync_rows sr, json_each(json_extract(sr.data, '$.photoIds')) je
       WHERE sr.household_id = ? AND sr.table_name = 'records' AND sr.deleted_at IS NULL
      UNION
      SELECT json_extract(sr.data, '$.photoId') FROM sync_rows sr
       WHERE sr.household_id = ? AND sr.table_name = 'pets' AND sr.deleted_at IS NULL AND json_extract(sr.data, '$.photoId') IS NOT NULL
    )`;

/** Daily: mark photos nothing points at any more, then delete marked ones (KV value first, row second). */
export async function sweepPhotos(env: Pick<Env, "DB" | "PHOTOS">, now: Date, store: PhotoStore = kvPhotoStore(env.PHOTOS)): Promise<{ marked: number; deleted: number }> {
  const db = env.DB;
  const at = now.toISOString();
  const cutoff = new Date(now.getTime() - SWEEP_GRACE_MS).toISOString();
  const { results: households } = await db.prepare("SELECT id FROM households").all<{ id: string }>();
  let marked = 0;
  for (const h of households) {
    const res = await db.prepare(MARK_ORPHANS).bind(at, h.id, cutoff, h.id, h.id).run();
    marked += res.meta.changes;
  }

  const { results: doomed } = await db
    .prepare("SELECT household_id, id FROM photos WHERE deleted_at IS NOT NULL ORDER BY deleted_at, id LIMIT ?")
    .bind(SWEEP_DELETE_LIMIT)
    .all<{ household_id: string; id: string }>();
  let deleted = 0;
  for (const p of doomed) {
    try {
      await store.delete(photoKey(p.household_id, p.id));
    } catch (err) {
      console.error(err);
      break; // KV limit or outage: the rest waits for tomorrow's run
    }
    await db.prepare("DELETE FROM photos WHERE household_id = ? AND id = ?").bind(p.household_id, p.id).run();
    deleted++;
  }
  console.log(`photo sweep: marked ${marked}, deleted ${deleted}`);
  return { marked, deleted };
}
```

- [ ] **Step 4: 刪除家庭標記照片、`scheduled` handler、Cron**

`worker/households/routes.ts`:import 改成 `import { nowIso, randomToken } from "../lib/ids";`,`householdRoutes.delete("/", ...)` 的 batch 在 `DELETE FROM sync_rows` 那句之前加一句:

```ts
    c.env.DB.prepare("UPDATE photos SET deleted_at = ? WHERE household_id = ?").bind(nowIso(), hid),
```

`worker/index.ts` 整檔改成:

```ts
// Cloudflare Worker: Hono handles /api/* and the calendar feeds, everything else is a static asset;
// the daily cron sweeps photos nothing references any more.
import { createApp } from "./app";
import type { Env } from "./env";
import { sweepPhotos } from "./photos/sweep";

const app = createApp();

export default {
  fetch: app.fetch,
  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(sweepPhotos(env, new Date()));
  },
};
```

`wrangler.jsonc` 在 `kv_namespaces` 之後加(UTC 19:17 = 台灣 03:17):

```jsonc
  "triggers": {
    "crons": ["17 19 * * *"]
  },
```

- [ ] **Step 5: 跑測試與型別檢查**

Run: `npx vitest run --project worker`
Expected: 全部 PASS。

Run: `npm run typecheck`
Expected: 0 errors(`ScheduledController`、`ExecutionContext` 來自 `@cloudflare/workers-types`,`tsconfig.worker.json` 已含;不要加 `satisfies ExportedHandler`)。

- [ ] **Step 6: Commit**

```bash
git add worker/photos/sweep.ts worker/index.ts worker/households/routes.ts wrangler.jsonc worker/test/sweep.test.ts worker/test/households.test.ts
git commit -m "feat(worker): daily photo sweep cron and household deletion marks photos"
```

---

### Task 4: Push 樂觀鎖(`readPhase` / `writePhase` / `runPush`)

> **執行時修正(ruling)**:本 task 下列步驟的 guard `(SELECT last_rev FROM households WHERE id = ?) = expected + n` 有缺陷——並行 push 若剛好也讓 `last_rev` 前進 n,該述詞仍成立,過期批次不是 no-op。實際交付改為 migration `worker/migrations/0003_push_nonce.sql`(`households.push_nonce TEXT`):`writePhase` 每批產生隨機 nonce,bump 為 `UPDATE households SET last_rev = last_rev + ?, push_nonce = ?nonce WHERE id = ? AND last_rev = ?expected`,其餘語句一律以 `(SELECT push_nonce FROM households WHERE id = ?) = ?nonce` 當 guard,`rev = expected + i + 1`。詳見本檔末「執行紀錄」與 spec §4.6。

**Files:**
- Modify: `worker/sync/routes.ts`
- Test: `worker/test/sync-push.test.ts`

**Interfaces:**
- Consumes: 既有 `decidePush`、`loadExisting`、`loadUniqueOwners`、`loadOwnedKeys`、`uniqueKeyOf`、`toServerRow`、`pushSchema`(檔內既有,不動)。
- Produces(從 `worker/sync/routes.ts` 匯出):
  - `interface PushPlan { expected: number; accepted: PushAccepted[]; replaced: ServerRow[]; deduped: PushDeduped[]; writes: SyncRow[] }`
  - `readPhase(db: D1Database, hid: string, rows: SyncRow[]): Promise<PushPlan>`
  - `writePhase(db: D1Database, hid: string, plan: PushPlan): Promise<PushAccepted[] | null>` — `null` = 別的 push 先 commit,整批 no-op。
  - `runPush(db: D1Database, hid: string, rows: SyncRow[], hooks?: { beforeWrite?: (attempt: number) => Promise<void> }): Promise<PushResponse | null>` — `null` = 重試 `PUSH_ATTEMPTS` 次仍衝突。
  - `PUSH_ATTEMPTS = 3`。協定(`PushResponse`)不變。

- [ ] **Step 1: 寫失敗測試**

在 `worker/test/sync-push.test.ts` 的 import 加 `import { readPhase, runPush, writePhase } from "../sync/routes";`,在 `describe` 內「handles a full page of 500 rows」之前加:

```ts
  async function amyHome(): Promise<string> {
    return (await t.db.prepare("SELECT household_id FROM users WHERE id = 'amy'").first<{ household_id: string }>())!.household_id;
  }
  async function lastRev(hid: string): Promise<number> {
    return (await t.db.prepare("SELECT last_rev FROM households WHERE id = ?").bind(hid).first<{ last_rev: number }>())!.last_rev;
  }

  it("a plan read before another push committed writes nothing; the retry then dedupes", async () => {
    const hid = await amyHome();
    const k = "race:2026-09-30:08:00";
    const a = row("records", "raceA", t1, { occurrenceKey: k });
    const b = row("records", "raceB", t2, { occurrenceKey: k });
    const planA = await readPhase(t.db, hid, [a]);
    expect(planA.writes.map((w) => w.id)).toEqual(["raceA"]);
    const resB = await push([b]);
    expect(resB.body.accepted).toHaveLength(1);
    const revB = resB.body.accepted[0].rev;

    expect(await writePhase(t.db, hid, planA)).toBeNull();
    expect(await t.db.prepare("SELECT count(*) AS n FROM sync_rows WHERE id = 'raceA'").first<{ n: number }>()).toEqual({ n: 0 });
    expect(await t.db.prepare("SELECT id FROM sync_unique WHERE household_id = ? AND key = ?").bind(hid, k).first<{ id: string }>()).toEqual({ id: "raceB" });
    expect(await lastRev(hid)).toBe(revB);

    const resA = await push([a]);
    expect(resA.body.deduped).toEqual([{ table: "records", localId: "raceA", serverId: "raceB" }]);
    expect(resA.body.accepted).toEqual([]);
    // the refused batch burnt no rev number
    const next = await push([row("pets", "afterRace", t1)]);
    expect(next.body.accepted[0].rev).toBe(revB + 1);
  });

  it("an older concurrent write is reported as replaced after the retry, not applied", async () => {
    const hid = await amyHome();
    const older = row("pets", "lww", t1, { name: "old" });
    const newer = row("pets", "lww", t2, { name: "new" });
    const planOld = await readPhase(t.db, hid, [older]);
    await push([newer]);
    expect(await writePhase(t.db, hid, planOld)).toBeNull();
    const res = await push([older]);
    expect(res.body.accepted).toEqual([]);
    expect(res.body.replaced[0]).toMatchObject({ id: "lww", data: { name: "new" } });
  });

  it("runPush gives up after three conflicting attempts", async () => {
    const hid = await amyHome();
    let attempts = 0;
    const out = await runPush(t.db, hid, [row("pets", "spin", t1)], {
      beforeWrite: async (attempt) => {
        attempts = attempt;
        await t.db.prepare("UPDATE households SET last_rev = last_rev + 1 WHERE id = ?").bind(hid).run();
      },
    });
    expect(out).toBeNull();
    expect(attempts).toBe(3);
    expect(await t.db.prepare("SELECT count(*) AS n FROM sync_rows WHERE id = 'spin'").first<{ n: number }>()).toEqual({ n: 0 });
  });

  it("a push with nothing to write never touches last_rev", async () => {
    const hid = await amyHome();
    const before = await lastRev(hid);
    const same = await push([row("pets", "lww", t2, { name: "new" })]);
    expect(same.body.accepted).toHaveLength(1);
    expect(await lastRev(hid)).toBe(before);
  });
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run --project worker worker/test/sync-push.test.ts`
Expected: FAIL — `readPhase` / `writePhase` / `runPush` 不是 `../sync/routes` 的匯出。

- [ ] **Step 3: 重寫 push handler**

把 `worker/sync/routes.ts` 從 `export const syncRoutes = new Hono<AppEnv>();` 起、到 `syncRoutes.post("/push", ...)` 結尾(`function intParam` 之前)整段換成:

```ts
export const PUSH_ATTEMPTS = 3;

export interface PushPlan {
  /** households.last_rev when the plan was read; the write only lands if it is still that value. */
  expected: number;
  accepted: PushAccepted[];
  replaced: ServerRow[];
  deduped: PushDeduped[];
  writes: SyncRow[];
}

/** Decides every row against the current server state. Reads only; safe to repeat. */
export async function readPhase(db: D1Database, hid: string, rows: SyncRow[]): Promise<PushPlan> {
  const expected = (await db.prepare("SELECT last_rev FROM households WHERE id = ?").bind(hid).first<{ last_rev: number }>())!.last_rev;
  const existing = await loadExisting(db, hid, rows);
  const owners = await loadUniqueOwners(db, hid, rows.map(uniqueKeyOf).filter((k): k is string => k !== undefined));

  // A row in this batch that is written and drops (delete) or moves its key frees that key for another row in the same batch.
  const incoming = new Map(rows.filter((r) => r.table === "records").map((r) => [r.id, r]));
  for (const [ownedKey, ownerId] of await loadOwnedKeys(db, hid, [...incoming.keys()])) {
    const row = incoming.get(ownerId)!;
    const prev = existing.get(`records/${row.id}`);
    const key = uniqueKeyOf(row);
    const newKeyFree = key === undefined || owners.get(key) === undefined || owners.get(key) === row.id;
    if (key !== ownedKey && newKeyFree && decidePush(prev ? { updatedAt: prev.updated_at } : undefined, row, undefined) === "write") owners.delete(ownedKey);
  }

  const plan: PushPlan = { expected, accepted: [], replaced: [], deduped: [], writes: [] };
  for (const row of rows) {
    const prev = existing.get(`${row.table}/${row.id}`);
    const key = uniqueKeyOf(row);
    const decision = decidePush(prev ? { updatedAt: prev.updated_at } : undefined, row, key ? owners.get(key) : undefined);
    if (decision === "write") plan.writes.push(row);
    else if (decision === "accepted") plan.accepted.push({ table: row.table, id: row.id, rev: prev!.rev });
    else if (decision === "replaced") plan.replaced.push(toServerRow(prev!));
    else plan.deduped.push({ table: row.table, localId: row.id, serverId: owners.get(key!)! });
  }
  return plan;
}

/**
 * One batch guarded by households.last_rev: the bump only succeeds while last_rev is still `expected`, and every
 * other statement checks that the bump happened. A concurrent push that committed first turns the whole batch
 * into a no-op and the caller re-reads. Returns the accepted entries for the written rows, or null on conflict.
 */
export async function writePhase(db: D1Database, hid: string, plan: PushPlan): Promise<PushAccepted[] | null> {
  const { writes, expected } = plan;
  if (writes.length === 0) return [];
  const n = writes.length;
  const target = expected + n;
  const guard = "(SELECT last_rev FROM households WHERE id = ?) = ?";
  const statements: D1PreparedStatement[] = [db.prepare("UPDATE households SET last_rev = last_rev + ? WHERE id = ? AND last_rev = ?").bind(n, hid, expected)];
  const revIndex: number[] = [];
  // Key releases run before any claim, so a key freed in this batch can be taken in the same batch.
  const releases: D1PreparedStatement[] = [];
  const claims: D1PreparedStatement[] = [];
  writes.forEach((row, i) => {
    revIndex.push(statements.length);
    // rev = expected + k: under the guard last_rev is exactly `expected`, so concurrent pushes never share a number.
    // SQLite needs the WHERE on INSERT ... SELECT for the upsert clause to parse; the guard provides it.
    statements.push(
      db
        .prepare(
          `INSERT INTO sync_rows (household_id, table_name, id, rev, updated_at, deleted_at, data)
           SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${guard}
           ON CONFLICT(household_id, table_name, id) DO UPDATE SET rev = excluded.rev, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, data = excluded.data
           RETURNING rev`,
        )
        .bind(hid, row.table, row.id, expected + i + 1, row.updatedAt, row.deletedAt ?? null, JSON.stringify(row.data), hid, target),
    );
    if (row.table === "records") {
      const key = uniqueKeyOf(row);
      if (key) {
        releases.push(db.prepare(`DELETE FROM sync_unique WHERE household_id = ? AND table_name = 'records' AND id = ? AND key <> ? AND ${guard}`).bind(hid, row.id, key, hid, target));
        claims.push(
          db
            .prepare(`INSERT INTO sync_unique (household_id, key, table_name, id) SELECT ?, ?, 'records', ? WHERE ${guard} ON CONFLICT(household_id, key) DO UPDATE SET id = excluded.id`)
            .bind(hid, key, row.id, hid, target),
        );
      } else {
        releases.push(db.prepare(`DELETE FROM sync_unique WHERE household_id = ? AND table_name = 'records' AND id = ? AND ${guard}`).bind(hid, row.id, hid, target));
      }
    }
  });
  statements.push(...releases, ...claims);
  const results = await db.batch<{ rev: number }>(statements);
  if (results[0].meta.changes === 0) return null;
  return writes.map((row, i) => ({ table: row.table, id: row.id, rev: results[revIndex[i]].results[0].rev }));
}

/** read → write, re-reading when another push got in between; null after PUSH_ATTEMPTS conflicts. */
export async function runPush(db: D1Database, hid: string, rows: SyncRow[], hooks: { beforeWrite?: (attempt: number) => Promise<void> } = {}): Promise<PushResponse | null> {
  for (let attempt = 1; attempt <= PUSH_ATTEMPTS; attempt++) {
    const plan = await readPhase(db, hid, rows);
    await hooks.beforeWrite?.(attempt);
    const written = await writePhase(db, hid, plan);
    if (written !== null) return { accepted: [...plan.accepted, ...written], replaced: plan.replaced, deduped: plan.deduped };
  }
  return null;
}

export const syncRoutes = new Hono<AppEnv>();
syncRoutes.use("*", requireSession, requireHousehold);

syncRoutes.post("/push", async (c) => {
  const parsed = pushSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "bad_request", message: "rows" }, 400);
  const response = await runPush(c.env.DB, c.get("user").householdId!, parsed.data.rows as SyncRow[]);
  if (response === null) return c.json({ error: "retry" }, 503);
  return c.json(response);
});
```

- [ ] **Step 4: 跑測試與型別檢查**

Run: `npx vitest run --project worker`
Expected: 全部 PASS,含既有的「lets a row claim a key that another row in the same batch releases」與 500 列測試。

Run: `npm run typecheck`
Expected: 0 errors。

- [ ] **Step 5: Commit**

```bash
git add worker/sync/routes.ts worker/test/sync-push.test.ts
git commit -m "fix(sync): guard push batches with last_rev so concurrent pushes cannot interleave"
```

---

### Task 5: 客戶端資料層:`Photo.dirty`、Dexie v6、`photoRepo` 新方法

**Files:**
- Modify: `src/data/types.ts`(`Photo`)
- Modify: `src/data/db.ts`
- Modify: `src/data/repos/photoRepo.ts`
- Modify: `src/data/repos/syncRepo.ts`(`markAllDirty`)
- Test: `src/data/db.test.ts`、`src/data/repos/photoRepo.test.ts`、`src/data/repos/syncRepo.test.ts`、`src/data/repos/backupRepo.test.ts`

**Interfaces:**
- Consumes: 既有 `Dirty`、`photoRepo.add/get/remove/listAll/sweepOrphans`、`backupRepo.replaceAll` 呼叫的 `rowFromBytes`。
- Produces:
  - `Photo.dirty: Dirty`;`export type PhotoMeta = Omit<Photo, "blob" | "dirty">`(`photoRepo.ts`)。
  - `photoRepo.listDirty(limit: number): Promise<Photo[]>`、`countDirty(): Promise<number>`、`markUploaded(id: string): Promise<void>`、`putRemote(meta: PhotoMeta, bytes: ArrayBuffer): Promise<void>`(冪等,`dirty: 0`);`add()` 寫 `dirty: 1`;`rowFromBytes(meta: PhotoMeta, bytes: Uint8Array): Photo` 寫 `dirty: 1`。
  - `SCHEMA_VERSION = 6`;`photos` 索引 `"id, dirty"`;`syncRepo.markAllDirty()` 也把 photos 全標 dirty。

- [ ] **Step 1: 寫失敗測試**

`src/data/db.test.ts` 檔尾加:

```ts
describe("AppDB v6 upgrade", () => {
  it("marks every existing photo dirty", async () => {
    const name = `upgrade-${crypto.randomUUID()}`;
    const legacy = new Dexie(name);
    legacy.version(5).stores({
      settings: "key",
      pets: "id, archivedAt, updatedAt, dirty",
      records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey, dirty",
      photos: "id",
      schedules: "id, petId, updatedAt, dirty",
    });
    await legacy.table("photos").add({ id: "ph1", bytes: new Uint8Array([1]).buffer, type: "image/jpeg", width: 1, height: 1, byteSize: 1, createdAt: "2026-09-01T00:00:00.000Z" });
    legacy.close();

    const upgraded = new AppDB(name);
    expect((await upgraded.photos.get("ph1"))?.dirty).toBe(1);
    expect(await upgraded.photos.where("dirty").equals(1).count()).toBe(1);
    upgraded.close();
  });
});
```

`src/data/repos/photoRepo.test.ts` 的 `describe` 內加三個測試:

```ts
  it("new photos are dirty; listDirty, countDirty and markUploaded track upload state", async () => {
    const a = await photoRepo.add(new Blob([new Uint8Array([1])], { type: "image/jpeg" }), 1, 1);
    const b = await photoRepo.add(new Blob([new Uint8Array([2])], { type: "image/jpeg" }), 1, 1);
    expect(a.dirty).toBe(1);
    expect(await photoRepo.countDirty()).toBe(2);
    expect(await photoRepo.listDirty(1)).toHaveLength(1);
    await photoRepo.markUploaded(a.id);
    expect(await photoRepo.countDirty()).toBe(1);
    expect((await photoRepo.listDirty(10)).map((p) => p.id)).toEqual([b.id]);
    expect((await photoRepo.get(a.id))?.dirty).toBe(0);
  });

  it("putRemote stores a clean photo and is idempotent", async () => {
    const meta = { id: "remote-1", width: 10, height: 20, byteSize: 3, createdAt: "2026-09-30T00:00:00.000Z" };
    await photoRepo.putRemote(meta, new Uint8Array([1, 2, 3]).buffer);
    await photoRepo.putRemote(meta, new Uint8Array([1, 2, 3]).buffer);
    const p = await photoRepo.get("remote-1");
    expect(p).toMatchObject({ width: 10, height: 20, byteSize: 3, dirty: 0 });
    expect(p!.blob.type).toBe("image/jpeg");
    expect(new Uint8Array(await p!.blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(await photoRepo.countDirty()).toBe(0);
    expect(await photoRepo.listAll()).toHaveLength(1);
  });

  it("rows restored from a backup are dirty", () => {
    const row = photoRepo.rowFromBytes({ id: "x", width: 1, height: 1, byteSize: 1, createdAt: "2026-09-30T00:00:00.000Z" }, new Uint8Array([1]));
    expect(row.dirty).toBe(1);
  });
```

`src/data/repos/syncRepo.test.ts`:import 加 `import { photoRepo } from "@/data/repos/photoRepo";`,`describe` 內加:

```ts
  it("markAllDirty also flags uploaded photos", async () => {
    const p = await photoRepo.add(new Blob([new Uint8Array([1])], { type: "image/jpeg" }), 1, 1);
    await photoRepo.markUploaded(p.id);
    await syncRepo.markAllDirty();
    expect(await photoRepo.countDirty()).toBe(1);
  });
```

`src/data/repos/backupRepo.test.ts` 的 `describe` 內加:

```ts
  it("exports photo metadata without dirty and restores photos dirty", async () => {
    const photo = await photoRepo.add(new Blob([new Uint8Array([7])], { type: "image/jpeg" }), 1, 1);
    await photoRepo.markUploaded(photo.id);
    await petRepo.create({ name: "P", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], photoId: photo.id });
    const { data, photos } = await backupRepo.exportAll();
    expect(data.photos).toHaveLength(1);
    expect(data.photos[0]).not.toHaveProperty("dirty");
    await backupRepo.replaceAll(data, photos);
    expect((await photoRepo.get(photo.id))?.dirty).toBe(1);
  });
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run --project src src/data`
Expected: FAIL — `photoRepo.countDirty is not a function`、v6 upgrade 的 `dirty` 是 `undefined`。

- [ ] **Step 3: 型別與 Dexie v6**

`src/data/types.ts` 的 `Photo` 改成:

```ts
export interface Photo {
  id: string;
  blob: Blob;
  width: number;
  height: number;
  byteSize: number;
  createdAt: string;
  /** 1 = not yet uploaded to the household's server storage (M3-B). Local only, never in a backup. */
  dirty: Dirty;
}
```

`src/data/db.ts` 在 `this.version(5)...` 之後加,並把 `SCHEMA_VERSION` 改成 6:

```ts
    // M3-B: photos.dirty drives blob upload. photos is still not a sync table (no rev); a photo
    // that exists before this version is one the server has never seen.
    this.version(6)
      .stores({
        settings: "key",
        pets: "id, archivedAt, updatedAt, dirty",
        records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey, dirty",
        photos: "id, dirty",
        schedules: "id, petId, updatedAt, dirty",
      })
      .upgrade(async (tx) => {
        await tx.table("photos").toCollection().modify({ dirty: 1 });
      });
```

```ts
export const SCHEMA_VERSION = 6;
```

- [ ] **Step 4: `photoRepo` 新方法**

`src/data/repos/photoRepo.ts` 整檔改成:

```ts
import { db } from "@/data/db";
import type { Photo } from "@/data/types";
import { nowIso } from "@/domain/time";
import { referencedPhotoIds } from "@/domain/photoRefs";

// fake-indexeddb cannot structured-clone a Blob (loses its prototype), so we
// store the raw bytes + mime type and rebuild the Blob on read. `Photo`
// itself still exposes `blob` to every caller; this row shape is private.
interface StoredPhoto extends Omit<Photo, "blob"> {
  bytes: ArrayBuffer;
  type: string;
}

/** What a backup or the server carries about a photo: everything but the bytes and the local upload flag. */
export type PhotoMeta = Omit<Photo, "blob" | "dirty">;

function toPhoto({ bytes, type, ...rest }: StoredPhoto): Photo {
  return { ...rest, blob: new Blob([bytes], { type }) };
}

export const photoRepo = {
  async add(blob: Blob, width: number, height: number): Promise<Photo> {
    const stored: StoredPhoto = {
      id: crypto.randomUUID(),
      bytes: await blob.arrayBuffer(),
      type: blob.type,
      width,
      height,
      byteSize: blob.size,
      createdAt: nowIso(),
      dirty: 1,
    };
    await db.photos.add(stored as unknown as Photo);
    return toPhoto(stored);
  },
  async get(id: string): Promise<Photo | undefined> {
    const row = (await db.photos.get(id)) as unknown as StoredPhoto | undefined;
    return row === undefined ? undefined : toPhoto(row);
  },
  async remove(id: string): Promise<void> {
    await db.photos.delete(id);
  },
  async listAll(): Promise<Photo[]> {
    const rows = (await db.photos.toArray()) as unknown as StoredPhoto[];
    return rows.map(toPhoto);
  },
  /** Photos the server has not received yet, oldest ids first (primary-key order). */
  async listDirty(limit: number): Promise<Photo[]> {
    const rows = (await db.photos.where("dirty").equals(1).limit(limit).toArray()) as unknown as StoredPhoto[];
    return rows.map(toPhoto);
  },
  countDirty(): Promise<number> {
    return db.photos.where("dirty").equals(1).count();
  },
  async markUploaded(id: string): Promise<void> {
    await db.photos.update(id, { dirty: 0 });
  },
  /** A photo downloaded from the server is already there: clean. `put` so a second download of the same id is harmless. */
  async putRemote(meta: PhotoMeta, bytes: ArrayBuffer): Promise<void> {
    const stored: StoredPhoto = { ...meta, bytes, type: "image/jpeg", dirty: 0 };
    await db.photos.put(stored as unknown as Photo);
  },
  /** Row shape the photos table stores, for bulk restore; restored photos are local changes the server has not seen. */
  rowFromBytes(meta: PhotoMeta, bytes: Uint8Array): Photo {
    const stored: StoredPhoto = { ...meta, bytes: bytes.slice().buffer, type: "image/jpeg", dirty: 1 };
    return stored as unknown as Photo;
  },
  /**
   * Delete photos no pet avatar and no live record points at. Only rows older than
   * `olderThanMs` go, so a photo picked in a form that is still open survives.
   */
  async sweepOrphans(olderThanMs = 3_600_000): Promise<number> {
    const [pets, records, ids] = await Promise.all([db.pets.toArray(), db.records.toArray(), db.photos.toCollection().primaryKeys()]);
    const referenced = referencedPhotoIds(pets, records);
    const cutoff = Date.now() - olderThanMs;
    const orphans: string[] = [];
    for (const id of ids as string[]) {
      if (referenced.has(id)) continue;
      const row = (await db.photos.get(id)) as unknown as StoredPhoto | undefined;
      if (row && new Date(row.createdAt).getTime() < cutoff) orphans.push(id);
    }
    await db.photos.bulkDelete(orphans);
    return orphans.length;
  },
};
```

`src/data/repos/syncRepo.ts` 的 `markAllDirty` 改成:

```ts
  /** Entering a household: everything local, photos included, is new to that household. */
  async markAllDirty(): Promise<void> {
    await db.transaction("rw", [...SYNC_STORES, db.photos, db.settings], async () => {
      for (const t of SYNC_TABLES) await table(t).toCollection().modify({ dirty: 1 });
      await db.photos.toCollection().modify({ dirty: 1 });
      await db.settings.put({ key: SETTING_KEYS.syncCursor, value: 0 });
    });
  },
```

- [ ] **Step 5: 跑測試與型別檢查**

Run: `npx vitest run --project src`
Expected: 全部 PASS。若 `backupRepo.test.ts` 既有的 `toEqual` 比對整列 photo 因多了 `dirty` 失敗,把那個斷言改成 `toMatchObject`。若 `backup.test.ts` 或其他測試建構 `Photo` 字面值而 tsc 抱怨缺 `dirty`,補 `dirty: 1`。

Run: `npm run typecheck`
Expected: 0 errors(`usePhotoCapture` 等只讀 `Photo` 的地方不需要改)。

- [ ] **Step 6: Commit**

```bash
git add src/data/types.ts src/data/db.ts src/data/repos/photoRepo.ts src/data/repos/syncRepo.ts src/data/db.test.ts src/data/repos/photoRepo.test.ts src/data/repos/syncRepo.test.ts src/data/repos/backupRepo.test.ts
git commit -m "feat(data): photos.dirty (Dexie v6) and photoRepo upload/download helpers"
```

---

### Task 6: `api.putBytes` / `api.getBytes`

**Files:**
- Modify: `src/data/api.ts`
- Test: `src/data/api.test.ts`

**Interfaces:**
- Consumes: 既有 `ApiError`、`NetworkError`、bearer、`onUnauthorized`。
- Produces: `api.putBytes<T>(path: string, bytes: ArrayBuffer, headers: Record<string, string>): Promise<T>`;`api.getBytes(path: string): Promise<{ bytes: ArrayBuffer; headers: Headers }>`。錯誤對應與 `request()` 相同:fetch 拋錯 → `NetworkError`;非 2xx JSON → `ApiError(status, code)`(401 觸發 handler);非 2xx 非 JSON → `ApiError(status, "http_<status>")`;2xx 但不是預期內容 → `NetworkError`。

- [ ] **Step 1: 寫失敗測試**

`src/data/api.test.ts` 的 `describe` 內加:

```ts
  it("putBytes sends raw bytes with the given headers and returns JSON", async () => {
    const fetchMock = vi.fn(async () => json({ bytesUsed: 4 }));
    vi.stubGlobal("fetch", fetchMock);
    const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
    expect(await api.putBytes("/api/photos/x", bytes, { "content-type": "image/jpeg", "x-photo-width": "1" })).toEqual({ bytesUsed: 4 });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe("PUT");
    expect(init.body).toBe(bytes);
    expect(init.credentials).toBe("same-origin");
    expect((init.headers as Record<string, string>)["x-photo-width"]).toBe("1");
  });

  it("putBytes maps errors like request(): JSON code, non-JSON page, SPA fallback", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "quota_exceeded" }, 413)));
    await expect(api.putBytes("/api/photos/x", new ArrayBuffer(1), {})).rejects.toMatchObject({ status: 413, code: "quota_exceeded" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad gateway", { status: 502, headers: { "content-type": "text/html" } })));
    await expect(api.putBytes("/api/photos/x", new ArrayBuffer(1), {})).rejects.toMatchObject({ status: 502, code: "http_502" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } })));
    await expect(api.putBytes("/api/photos/x", new ArrayBuffer(1), {})).rejects.toBeInstanceOf(NetworkError);
  });

  it("getBytes returns the body and headers of a JPEG response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([9, 9]), { status: 200, headers: { "content-type": "image/jpeg", "x-photo-width": "12" } })));
    const { bytes, headers } = await api.getBytes("/api/photos/x");
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array([9, 9]));
    expect(headers.get("x-photo-width")).toBe("12");
  });

  it("getBytes: JSON 404 is ApiError, a 200 that is not a JPEG is NetworkError, a failed fetch is NetworkError, 401 calls the handler", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "not_found" }, 404)));
    await expect(api.getBytes("/api/photos/x")).rejects.toMatchObject({ status: 404, code: "not_found" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } })));
    await expect(api.getBytes("/api/photos/x")).rejects.toBeInstanceOf(NetworkError);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(api.getBytes("/api/photos/x")).rejects.toBeInstanceOf(NetworkError);
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "unauthorized" }, 401)));
    await expect(api.getBytes("/api/photos/x")).rejects.toMatchObject({ status: 401 });
    expect(handler).toHaveBeenCalledTimes(1);
  });
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run --project src src/data/api.test.ts`
Expected: FAIL — `api.putBytes is not a function`。

- [ ] **Step 3: 實作**

把 `src/data/api.ts` 從 `async function request<T>(...)` 到檔尾換成:

```ts
/** fetch with the bearer header and same-origin cookies; a thrown fetch (offline, DNS, CORS) becomes NetworkError. */
async function send(method: string, path: string, headers: Record<string, string>, body?: BodyInit): Promise<Response> {
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  try {
    return await fetch(path, { method, headers, credentials: "same-origin", body });
  } catch (err) {
    throw new NetworkError(err instanceof Error ? err.message : "network");
  }
}

function isJson(res: Response): boolean {
  return (res.headers.get("content-type") ?? "").includes("application/json");
}

/** Non-2xx: a JSON body carries the API error code (401 also signs out); anything else is a server/proxy page. */
async function throwIfFailed(res: Response): Promise<void> {
  if (res.ok) return;
  if (!isJson(res)) throw new ApiError(res.status, `http_${res.status}`);
  const b = (await res.json().catch(() => ({}))) as Partial<ApiErrorBody>;
  if (res.status === 401) onUnauthorized?.();
  throw new ApiError(res.status, b.error ?? "unknown", b.message);
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await send(method, path, headers, body === undefined ? undefined : JSON.stringify(body));
  if (res.status === 204) return undefined as T;
  // A 200 page that is not JSON is the SPA fallback (the API is not there).
  if (res.ok && !isJson(res)) throw new NetworkError(`non-json ${res.status}`);
  await throwIfFailed(res);
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  delete: <T>(path: string) => request<T>("DELETE", path),

  /** Raw upload (photo bytes); the caller sets content-type and the x-photo-* headers. */
  async putBytes<T>(path: string, bytes: ArrayBuffer, headers: Record<string, string>): Promise<T> {
    const res = await send("PUT", path, { accept: "application/json", ...headers }, bytes);
    if (res.ok && !isJson(res)) throw new NetworkError(`non-json ${res.status}`);
    await throwIfFailed(res);
    return (await res.json()) as T;
  },

  /** Raw download (photo bytes); only a 200 image/jpeg counts as success. */
  async getBytes(path: string): Promise<{ bytes: ArrayBuffer; headers: Headers }> {
    const res = await send("GET", path, { accept: "image/jpeg, application/json" });
    if (res.ok && !(res.headers.get("content-type") ?? "").startsWith("image/jpeg")) throw new NetworkError(`non-jpeg ${res.status}`);
    await throwIfFailed(res);
    return { bytes: await res.arrayBuffer(), headers: res.headers };
  },
};
```

- [ ] **Step 4: 跑測試與型別檢查**

Run: `npx vitest run --project src src/data/api.test.ts src/sync`
Expected: 全部 PASS(既有 `request()` 行為不變:account 與 engine 測試照常通過)。

Run: `npm run typecheck`
Expected: 0 errors。

- [ ] **Step 5: Commit**

```bash
git add src/data/api.ts src/data/api.test.ts
git commit -m "feat(api): raw putBytes and getBytes for photo blobs"
```

---

### Task 7: `photoDownloader` 與 `usePhotoUrl` 顯示時下載

**Files:**
- Create: `src/sync/photoDownloader.ts`
- Modify: `src/hooks/usePhotoUrl.ts`
- Test: `src/sync/photoDownloader.test.ts`、`src/hooks/usePhotoUrl.test.tsx`

**Interfaces:**
- Consumes: Task 5 `photoRepo.get/putRemote`;Task 6 `api.getBytes`;`accountStore.get()`(`status === "ready"`);`nowIso`(`@/domain/time`)。
- Produces: `photoDownloader.ensure(id: string): void`(未登入 no-op;同 id 進行中不重複;失敗後 60 秒內略過;併發上限 4;已在本機的 id 不下載)、`photoDownloader.reset(): void`(清掉失敗記憶)、`photoDownloader.resetForTests(): void`。`usePhotoUrl(photoId)` 簽章不變,本機沒有列時呼叫 `ensure`。

- [ ] **Step 1: 寫 downloader 的失敗測試**

建立 `src/sync/photoDownloader.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { photoRepo } from "@/data/repos/photoRepo";
import { accountStore, type AccountState } from "@/sync/account";
import { photoDownloader } from "@/sync/photoDownloader";

const READY: AccountState = { status: "ready", user: { id: "u", email: "u@example.com", displayName: "U" }, household: { id: "h", name: "H", joinedAt: "2026-09-01T00:00:00.000Z", icsToken: "t" } };

function jpeg(width = 4, height = 3) {
  return new Response(new Uint8Array([1, 2, 3]), {
    status: 200,
    headers: { "content-type": "image/jpeg", "x-photo-width": String(width), "x-photo-height": String(height), "x-photo-created-at": "2026-09-30T00:00:00.000Z" },
  });
}
function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
/** Resolves once fetch has been called n times in total. */
function calledTimes(mock: { mock: { calls: unknown[] } }, n: number) {
  return vi.waitFor(() => expect(mock.mock.calls).toHaveLength(n));
}

describe("photoDownloader", () => {
  beforeEach(async () => {
    await db.photos.clear();
    photoDownloader.resetForTests();
    vi.spyOn(accountStore, "get").mockReturnValue(READY);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("downloads a missing photo into the local table with its metadata", async () => {
    const fetchMock = vi.fn(async () => jpeg(40, 30));
    vi.stubGlobal("fetch", fetchMock);
    photoDownloader.ensure("p1");
    await vi.waitFor(async () => expect(await photoRepo.get("p1")).toBeDefined());
    expect(fetchMock).toHaveBeenCalledWith("/api/photos/p1", expect.objectContaining({ method: "GET" }));
    const p = await photoRepo.get("p1");
    expect(p).toMatchObject({ width: 40, height: 30, byteSize: 3, createdAt: "2026-09-30T00:00:00.000Z", dirty: 0 });
  });

  it("does nothing when signed out or without a household", async () => {
    const fetchMock = vi.fn(async () => jpeg());
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(accountStore, "get").mockReturnValue({ status: "signedOut" });
    photoDownloader.ensure("p1");
    vi.spyOn(accountStore, "get").mockReturnValue({ status: "noHousehold", user: READY.user });
    photoDownloader.ensure("p1");
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("skips a photo that is already local", async () => {
    const fetchMock = vi.fn(async () => jpeg());
    vi.stubGlobal("fetch", fetchMock);
    await photoRepo.putRemote({ id: "have", width: 1, height: 1, byteSize: 1, createdAt: "2026-09-30T00:00:00.000Z" }, new Uint8Array([1]).buffer);
    photoDownloader.ensure("have");
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requests each id once while in flight and at most four at a time", async () => {
    const release: (() => void)[] = [];
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => release.push(() => resolve(jpeg()))));
    vi.stubGlobal("fetch", fetchMock);
    for (const id of ["a", "b", "c", "d", "e", "f"]) photoDownloader.ensure(id);
    photoDownloader.ensure("a");
    await calledTimes(fetchMock, 4);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).toHaveBeenCalledTimes(4);
    release[0]();
    await calledTimes(fetchMock, 5);
    release.slice(1).forEach((r) => r());
    await calledTimes(fetchMock, 6);
    await vi.waitFor(async () => expect(await db.photos.count()).toBe(6));
  });

  it("remembers a failure for a minute, and reset() forgets it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const fetchMock = vi.fn(async () => json({ error: "not_found" }, 404));
    vi.stubGlobal("fetch", fetchMock);
    photoDownloader.ensure("missing");
    await calledTimes(fetchMock, 1);
    await new Promise((r) => setTimeout(r, 20)); // let the failure settle
    photoDownloader.ensure("missing");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 61_000);
    photoDownloader.ensure("missing");
    await calledTimes(fetchMock, 2);
    await new Promise((r) => setTimeout(r, 20));
    photoDownloader.reset();
    photoDownloader.ensure("missing");
    await calledTimes(fetchMock, 3);
  });

  it("a network failure is also remembered, not thrown", async () => {
    const fetchMock = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", fetchMock);
    photoDownloader.ensure("offline");
    await calledTimes(fetchMock, 1);
    await new Promise((r) => setTimeout(r, 20));
    photoDownloader.ensure("offline");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run --project src src/sync/photoDownloader.test.ts`
Expected: FAIL — `Cannot find module '@/sync/photoDownloader'`。

- [ ] **Step 3: 寫 photoDownloader.ts**

建立 `src/sync/photoDownloader.ts`:

```ts
import { api } from "@/data/api";
import { photoRepo } from "@/data/repos/photoRepo";
import { nowIso } from "@/domain/time";
import { accountStore } from "@/sync/account";

/** A failed id (not uploaded yet, KV not consistent yet, offline) is left alone for this long. */
const RETRY_MS = 60_000;
/** A timeline can mount thirty thumbnails at once; keep the requests to a handful in flight. */
const CONCURRENCY = 4;

const inFlight = new Set<string>();
const retryAt = new Map<string, number>();
const queue: string[] = [];
let running = 0;

async function download(id: string): Promise<void> {
  try {
    if (await photoRepo.get(id)) return; // arrived by another path (backup restore, second ensure after a deps change)
    const { bytes, headers } = await api.getBytes(`/api/photos/${id}`);
    await photoRepo.putRemote(
      {
        id,
        width: Number(headers.get("x-photo-width")),
        height: Number(headers.get("x-photo-height")),
        byteSize: bytes.byteLength,
        createdAt: headers.get("x-photo-created-at") ?? nowIso(),
      },
      bytes,
    );
    retryAt.delete(id);
  } catch {
    retryAt.set(id, Date.now() + RETRY_MS);
  }
}

function pump(): void {
  while (running < CONCURRENCY && queue.length > 0) {
    const id = queue.shift()!;
    running++;
    void download(id).finally(() => {
      running--;
      inFlight.delete(id);
      pump();
    });
  }
}

/** On-demand photo download: usePhotoUrl calls ensure() whenever a referenced photo is not in the local table. */
export const photoDownloader = {
  ensure(id: string): void {
    if (accountStore.get().status !== "ready") return;
    if (inFlight.has(id)) return;
    const at = retryAt.get(id);
    if (at !== undefined && Date.now() < at) return;
    inFlight.add(id);
    queue.push(id);
    pump();
  },

  /** Forgets every failure; the sync engine calls this after each successful run (new rows may point at new photos). */
  reset(): void {
    retryAt.clear();
  },

  resetForTests(): void {
    retryAt.clear();
    inFlight.clear();
    queue.length = 0;
    running = 0;
  },
};
```

- [ ] **Step 4: 跑 downloader 測試**

Run: `npx vitest run --project src src/sync/photoDownloader.test.ts`
Expected: PASS。

- [ ] **Step 5: 寫 hook 的失敗測試**

建立 `src/hooks/usePhotoUrl.test.tsx`(專案沒有 testing-library,用 `react-dom/client` + `act`):

```tsx
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { photoRepo } from "@/data/repos/photoRepo";
import { usePhotoUrl } from "@/hooks/usePhotoUrl";
import { photoDownloader } from "@/sync/photoDownloader";

function Probe({ id }: { id?: string }) {
  const url = usePhotoUrl(id);
  return <span data-testid="url">{url ?? "none"}</span>;
}

describe("usePhotoUrl", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:mock"), revokeObjectURL: vi.fn() }));
    await db.photos.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("asks the downloader exactly once for a photo that is not local", async () => {
    const ensure = vi.spyOn(photoDownloader, "ensure").mockImplementation(() => {});
    await act(async () => root.render(<Probe id="missing" />));
    await vi.waitFor(() => expect(ensure).toHaveBeenCalledWith("missing"));
    await new Promise((r) => setTimeout(r, 20));
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(host.textContent).toBe("none");
  });

  it("does not ask for a photo that is local, and renders its object URL", async () => {
    const ensure = vi.spyOn(photoDownloader, "ensure").mockImplementation(() => {});
    await photoRepo.putRemote({ id: "have", width: 1, height: 1, byteSize: 1, createdAt: "2026-09-30T00:00:00.000Z" }, new Uint8Array([1]).buffer);
    await act(async () => root.render(<Probe id="have" />));
    await vi.waitFor(() => expect(host.textContent).toBe("blob:mock"));
    expect(ensure).not.toHaveBeenCalled();
  });

  it("does nothing without an id", async () => {
    const ensure = vi.spyOn(photoDownloader, "ensure").mockImplementation(() => {});
    await act(async () => root.render(<Probe />));
    await new Promise((r) => setTimeout(r, 20));
    expect(ensure).not.toHaveBeenCalled();
    expect(host.textContent).toBe("none");
  });
});
```

- [ ] **Step 6: 跑 hook 測試確認失敗**

Run: `npx vitest run --project src src/hooks/usePhotoUrl.test.tsx`
Expected: 第一個測試 FAIL(`ensure` 沒被呼叫);其餘可能已通過。

- [ ] **Step 7: 改 usePhotoUrl**

`src/hooks/usePhotoUrl.ts` 整檔改成:

```ts
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { photoRepo } from "@/data/repos/photoRepo";
import type { Photo } from "@/data/types";
import { photoDownloader } from "@/sync/photoDownloader";

/** Distinguishes "the query has not answered yet" from "the photo is not in the local table". */
const LOADING = Symbol("loading");

/**
 * Object URL for a stored photo; revoked automatically when the id changes or the component unmounts.
 * A photo that is not local is requested from the household's server storage; the live query picks it up when it lands.
 */
export function usePhotoUrl(photoId: string | undefined): string | undefined {
  const photo: Photo | undefined | typeof LOADING = useLiveQuery(() => (photoId ? photoRepo.get(photoId) : Promise.resolve(undefined)), [photoId], LOADING);
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    if (photoId && photo === undefined) photoDownloader.ensure(photoId);
  }, [photoId, photo]);

  useEffect(() => {
    if (!photo || photo === LOADING) {
      setUrl(undefined);
      return;
    }
    const objectUrl = URL.createObjectURL(photo.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [photo]);

  return url;
}
```

- [ ] **Step 8: 跑測試與型別檢查**

Run: `npx vitest run --project src`
Expected: 全部 PASS。

Run: `npm run typecheck`
Expected: 0 errors。

- [ ] **Step 9: Commit**

```bash
git add src/sync/photoDownloader.ts src/sync/photoDownloader.test.ts src/hooks/usePhotoUrl.ts src/hooks/usePhotoUrl.test.tsx
git commit -m "feat(sync): download referenced photos on demand into the local table"
```

---

### Task 8: 引擎 `pushPhotos` 與 `pendingPhotos` / `photoQuotaExceeded`

**Files:**
- Modify: `src/sync/engine.ts`
- Modify: `src/domain/sync/statusText.test.ts`(`SyncStatus` 字面值補 `pendingPhotos: 0`)
- Test: `src/sync/engine.test.ts`

**Interfaces:**
- Consumes: Task 5 `photoRepo.listDirty/countDirty/markUploaded`;Task 6 `api.putBytes`;Task 7 `photoDownloader.reset()`。
- Produces: `SyncStatus.pendingPhotos: number`(必填)、`SyncStatus.photoQuotaExceeded?: boolean`;`run()` 順序 `pushPhotos → pushAll → pullAll → photoDownloader.reset()`;錯誤對應見 spec §4.7 / §5.3。

- [ ] **Step 1: 更新既有 `SyncStatus` 字面值**

`src/domain/sync/statusText.test.ts` 裡每個 `describeSync({ phase: ..., pendingCount: N ... })` 的物件加 `pendingPhotos: 0`(7 處)。`describeSync` 本身不動。

- [ ] **Step 2: 寫失敗測試**

`src/sync/engine.test.ts`:
1. import 加 `import { photoRepo } from "@/data/repos/photoRepo";` 與 `import { photoDownloader } from "@/sync/photoDownloader";`。
2. `Handlers` 型別與 `server()` 換成:

```ts
type Handlers = {
  push?: (req: PushRequest, n: number) => PushResponse | Response;
  pull?: (since: number, n: number) => PullResponse;
  photo?: (id: string, n: number) => { bytesUsed: number } | Response;
};

/** fetch mock that routes photo PUTs, push and pull, and records the call order. */
function server(h: Handlers) {
  const calls: string[] = [];
  let pushes = 0;
  let pulls = 0;
  let photos = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(url.replace(/\?.*$/, ""));
    if (url.startsWith("/api/photos/") && init?.method === "PUT") {
      const out = h.photo ? h.photo(url.slice("/api/photos/".length), ++photos) : { bytesUsed: 1 };
      return out instanceof Response ? out : json(out);
    }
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

function jpeg(): Blob {
  return new Blob([new Uint8Array([0xff, 0xd8, 1, 2])], { type: "image/jpeg" });
}
```

3. `beforeEach` 的 clear 加 `db.photos.clear()`:

```ts
    await Promise.all([db.pets.clear(), db.records.clear(), db.schedules.clear(), db.photos.clear(), db.settings.clear()]);
```

4. `describe` 內(「start() syncs once…」之前)加:

```ts
  it("uploads dirty photos before pushing rows and marks them clean", async () => {
    const photo = await photoRepo.add(jpeg(), 16, 9);
    await petRepo.create({ name: "有照片", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], photoId: photo.id });
    const { calls, fetchMock } = server({});
    await syncEngine.syncNow();
    expect(calls).toEqual([`/api/photos/${photo.id}`, "/api/sync/push", "/api/sync/pull"]);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe("PUT");
    const headers = init.headers as Record<string, string>;
    expect(headers["content-type"]).toBe("image/jpeg");
    expect(headers["x-photo-width"]).toBe("16");
    expect(headers["x-photo-height"]).toBe("9");
    expect(headers["x-photo-created-at"]).toBe(photo.createdAt);
    expect(new Uint8Array(init.body as ArrayBuffer)).toEqual(new Uint8Array([0xff, 0xd8, 1, 2]));
    expect((await photoRepo.get(photo.id))?.dirty).toBe(0);
    expect(syncEngine.getStatus().pendingPhotos).toBe(0);
  });

  it("quota_exceeded stops photo uploads for the run, flags the status and still pushes rows", async () => {
    await photoRepo.add(jpeg(), 1, 1);
    await photoRepo.add(jpeg(), 1, 1);
    await petRepo.create({ name: "文字照常", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const { calls } = server({ photo: () => json({ error: "quota_exceeded" }, 413) });
    await syncEngine.syncNow();
    expect(calls.filter((c) => c.startsWith("/api/photos/"))).toHaveLength(1);
    expect(calls).toContain("/api/sync/push");
    expect(await photoRepo.countDirty()).toBe(2);
    const s = syncEngine.getStatus();
    expect(s.phase).toBe("idle");
    expect(s.photoQuotaExceeded).toBe(true);
    expect(s.pendingPhotos).toBe(2);
    expect(await db.pets.where("dirty").equals(1).count()).toBe(0);
  });

  it("a later successful upload clears the quota flag", async () => {
    await photoRepo.add(jpeg(), 1, 1);
    let n = 0;
    server({ photo: () => (++n === 1 ? json({ error: "quota_exceeded" }, 413) : { bytesUsed: 4 }) });
    await syncEngine.syncNow();
    expect(syncEngine.getStatus().photoQuotaExceeded).toBe(true);
    await syncEngine.syncNow();
    expect(syncEngine.getStatus().photoQuotaExceeded).toBe(false);
    expect(await photoRepo.countDirty()).toBe(0);
  });

  it("too_large gives up on that photo, warns, and goes on to the next", async () => {
    await photoRepo.add(jpeg(), 1, 1);
    await photoRepo.add(jpeg(), 1, 1);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let n = 0;
    const { calls } = server({ photo: () => (++n === 1 ? json({ error: "too_large" }, 413) : { bytesUsed: 4 }) });
    await syncEngine.syncNow();
    expect(calls.filter((c) => c.startsWith("/api/photos/"))).toHaveLength(2);
    expect(await photoRepo.countDirty()).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("storage_unavailable backs off: the next run within ten minutes skips photos", async () => {
    await photoRepo.add(jpeg(), 1, 1);
    const { calls } = server({ photo: () => json({ error: "storage_unavailable" }, 503) });
    await syncEngine.syncNow();
    await syncEngine.syncNow();
    expect(calls.filter((c) => c.startsWith("/api/photos/"))).toHaveLength(1);
    expect(await photoRepo.countDirty()).toBe(1);
    expect(syncEngine.getStatus().phase).toBe("idle");
  });

  it("going offline during a photo upload ends the run as offline with the photo still dirty", async () => {
    await photoRepo.add(jpeg(), 1, 1);
    server({ photo: () => { throw new TypeError("Failed to fetch"); } });
    await syncEngine.syncNow();
    expect(syncEngine.getStatus().phase).toBe("offline");
    expect(await photoRepo.countDirty()).toBe(1);
  });

  it("clears the downloader's failure memory after a successful run", async () => {
    const reset = vi.spyOn(photoDownloader, "reset");
    server({});
    await syncEngine.syncNow();
    expect(reset).toHaveBeenCalledTimes(1);
    reset.mockRestore();
  });

  it("start() re-syncs 3 s after a new photo", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const { calls } = server({});
    syncEngine.start("hA");
    await vi.waitFor(() => expect(syncEngine.getStatus().lastSyncedAt).toBeDefined());
    const photo = await photoRepo.add(jpeg(), 1, 1);
    await vi.waitFor(() => expect(syncEngine.getStatus().pendingPhotos).toBe(1));
    expect(calls).not.toContain(`/api/photos/${photo.id}`);
    await vi.advanceTimersByTimeAsync(3500);
    await vi.waitFor(() => expect(syncEngine.getStatus().pendingPhotos).toBe(0));
    expect(calls).toContain(`/api/photos/${photo.id}`);
    syncEngine.stop();
    vi.useRealTimers();
  });
```

- [ ] **Step 3: 跑測試確認失敗**

Run: `npx vitest run --project src src/sync/engine.test.ts src/domain/sync/statusText.test.ts`
Expected: engine 的新測試 FAIL(沒有 `/api/photos/` 呼叫、`pendingPhotos` 是 `undefined`);statusText PASS。

- [ ] **Step 4: 改 engine.ts**

`src/sync/engine.ts`:

1. import 加 `import { photoRepo } from "@/data/repos/photoRepo";` 與 `import { photoDownloader } from "@/sync/photoDownloader";`。
2. `SyncStatus` 改成:

```ts
export interface SyncStatus {
  /** householdChanged: local data belongs to another household; nothing syncs until resolveHouseholdChange(). */
  phase: "idle" | "syncing" | "offline" | "error" | "householdChanged";
  pendingCount: number;
  /** Photos not yet uploaded to the household's server storage. */
  pendingPhotos: number;
  /** The household's photo quota is full: text still syncs, photos wait until space is freed. */
  photoQuotaExceeded?: boolean;
  lastSyncedAt?: string;
  errorMessage?: string;
}
```

3. 常數與模組變數:在 `MAX_PUSH_ROUNDS` 後加 `const PHOTO_RETRY_MS = 10 * 60_000;`;`status` 初始值改 `{ phase: "idle", pendingCount: 0, pendingPhotos: 0 }`;在 `unsubscribeCount` 後加:

```ts
let unsubscribePhotoCount: (() => void) | undefined;
/** After a 503 storage_unavailable (KV daily limit or outage) photos are skipped until this time. */
let photoRetryAfter = 0;
```

4. 在 `pushAll` 之前加:

```ts
/** One dirty photo at a time; the photo phase never blocks the text push except by throwing (offline, 401, 403). */
async function pushPhotos(): Promise<void> {
  if (Date.now() < photoRetryAfter) return;
  for (;;) {
    const [photo] = await photoRepo.listDirty(1);
    if (!photo) return;
    try {
      await api.putBytes(`/api/photos/${photo.id}`, await photo.blob.arrayBuffer(), {
        "content-type": "image/jpeg",
        "x-photo-width": String(photo.width),
        "x-photo-height": String(photo.height),
        "x-photo-created-at": photo.createdAt,
      });
      await photoRepo.markUploaded(photo.id);
      if (status.photoQuotaExceeded) set({ photoQuotaExceeded: false });
    } catch (err) {
      if (err instanceof ApiError && err.code === "quota_exceeded") {
        set({ photoQuotaExceeded: true });
        return;
      }
      if (err instanceof ApiError && (err.code === "too_large" || err.status === 400)) {
        // Cannot happen for photos that went through compressToJpeg; never retry a photo the server will always refuse.
        console.warn(`photo ${photo.id} rejected by the server (${err.code}); giving up on it`);
        await photoRepo.markUploaded(photo.id);
        continue;
      }
      if (err instanceof ApiError && err.code === "storage_unavailable") {
        photoRetryAfter = Date.now() + PHOTO_RETRY_MS;
        return;
      }
      throw err;
    }
  }
}
```

5. `run()` 的 try 區塊改成:

```ts
    await pushPhotos();
    await pushAll();
    await pullAll();
    photoDownloader.reset();
    const at = nowIso();
    await settingsRepo.set(SETTING_KEYS.lastSyncedAt, at);
    set({ phase: "idle", lastSyncedAt: at, pendingCount: await syncRepo.countDirty(), pendingPhotos: await photoRepo.countDirty() });
```

6. `start()` 在 `unsubscribeCount = ...` 之後加:

```ts
    unsubscribePhotoCount = liveQuery(() => photoRepo.countDirty()).subscribe({
      next: (n) => {
        const prev = status.pendingPhotos;
        set({ pendingPhotos: n });
        if (n > prev) schedule();
      },
      error: (err) => console.error(err),
    }).unsubscribe;
```

7. `resolveHouseholdChange` 的 `set(...)` 改成 `set({ phase: "idle", pendingCount: await syncRepo.countDirty(), pendingPhotos: await photoRepo.countDirty() });`。

8. `stop()` 在 `unsubscribeCount = undefined;` 之後加:

```ts
    unsubscribePhotoCount?.();
    unsubscribePhotoCount = undefined;
```

9. `resetForTests()` 的 `status = ...` 改成 `status = { phase: "idle", pendingCount: 0, pendingPhotos: 0 };`,並加一行 `photoRetryAfter = 0;`。

- [ ] **Step 5: 跑測試與型別檢查**

Run: `npx vitest run --project src`
Expected: 全部 PASS。

Run: `npm run typecheck`
Expected: 0 errors。

- [ ] **Step 6: Commit**

```bash
git add src/sync/engine.ts src/sync/engine.test.ts src/domain/sync/statusText.test.ts
git commit -m "feat(sync): upload dirty photos before each push with quota and backoff handling"
```

---

### Task 9: UI:文案、家庭頁用量、同步卡照片列、e2e

**Files:**
- Create: `src/domain/photoUsage.ts`
- Modify: `src/components/PhotoThumb.tsx`、`src/components/PetAvatar.tsx`、`src/components/account/WipeLocalDialog.tsx`、`src/components/account/SyncStatusCard.tsx`、`src/pages/more/HouseholdPage.tsx`
- Test: `src/domain/photoUsage.test.ts`、`tests/e2e/account.spec.ts`

**Interfaces:**
- Consumes: Task 1 `AccountHousehold.photoBytesUsed? / photoQuotaBytes?`;Task 8 `SyncStatus.pendingPhotos / photoQuotaExceeded`;`useAccount`、`useSyncStatus`、`accountStore.refresh()`。
- Produces: `formatMb(bytes: number | undefined): string`(`"12.3 MB"`,`undefined` → `"0.0 MB"`)、`usageRatio(used: number | undefined, quota: number | undefined): number`(0..1,配額未知 → 0)。

- [ ] **Step 1: 寫 `photoUsage` 的失敗測試**

建立 `src/domain/photoUsage.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { formatMb, usageRatio } from "@/domain/photoUsage";

describe("photoUsage", () => {
  it("formats bytes as MB with one decimal, treating an absent value as zero", () => {
    expect(formatMb(12_897_485)).toBe("12.3 MB");
    expect(formatMb(300 * 1024 * 1024)).toBe("300.0 MB");
    expect(formatMb(0)).toBe("0.0 MB");
    expect(formatMb(undefined)).toBe("0.0 MB");
  });

  it("caps the ratio at 1 and answers 0 when the quota is unknown or zero", () => {
    expect(usageRatio(150, 300)).toBe(0.5);
    expect(usageRatio(400, 300)).toBe(1);
    expect(usageRatio(undefined, 300)).toBe(0);
    expect(usageRatio(5, undefined)).toBe(0);
    expect(usageRatio(5, 0)).toBe(0);
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run --project src src/domain/photoUsage.test.ts`
Expected: FAIL — `Cannot find module '@/domain/photoUsage'`。

- [ ] **Step 3: 寫 `photoUsage.ts`**

建立 `src/domain/photoUsage.ts`:

```ts
const MB = 1024 * 1024;

/** "12.3 MB"; an absent value (account cache from before M3-B) reads as zero. */
export function formatMb(bytes: number | undefined): string {
  return `${((bytes ?? 0) / MB).toFixed(1)} MB`;
}

/** Share of the quota in use, 0..1, capped at 1; 0 while the quota is unknown. */
export function usageRatio(used: number | undefined, quota: number | undefined): number {
  if (!quota) return 0;
  return Math.min(1, (used ?? 0) / quota);
}
```

Run: `npx vitest run --project src src/domain/photoUsage.test.ts`
Expected: PASS。

- [ ] **Step 4: 文案與元件**

`src/components/PhotoThumb.tsx`:`const title = url ? undefined : "照片在另一台裝置";` 改成 `const title = url ? undefined : "照片尚未下載";`。

`src/components/PetAvatar.tsx`:`<span` 的屬性加 `title={!url && pet.photoId ? "照片尚未下載" : undefined}`。

`src/components/account/WipeLocalDialog.tsx` 第 57 行的句子改成:

```tsx
            。清空後資料會由同步重新下載,照片會在顯示時重新下載。
```

`src/components/account/SyncStatusCard.tsx`:在 `<p className="text-xs text-muted-foreground">…待上傳 N 筆…</p>` 之後加:

```tsx
      {s.pendingPhotos > 0 && (
        <p className={`text-xs ${s.photoQuotaExceeded ? "text-destructive" : "text-muted-foreground"}`}>
          {s.photoQuotaExceeded ? `家庭照片空間已滿,${s.pendingPhotos} 張未上傳` : `照片 ${s.pendingPhotos} 張待上傳`}
        </p>
      )}
```

- [ ] **Step 5: 家庭頁用量列**

`src/pages/more/HouseholdPage.tsx`:

1. import 加 `import { formatMb, usageRatio } from "@/domain/photoUsage";`。
2. 讀取成員的 effect 改成同時刷新帳號(用量數字跟著上傳變動;`refresh()` 不改 `status`,不會再觸發這個 effect):

```tsx
  useEffect(() => {
    if (account.status === "ready") {
      void load();
      void accountStore.refresh();
    }
  }, [account.status, load]);
```

3. 在 `const lastMember = ...` 之後加:

```tsx
  const ratio = usageRatio(account.household.photoBytesUsed, account.household.photoQuotaBytes);
  const quotaFull = ratio >= 1;
```

4. 在成員 `<section>` 與邀請 `<section>` 之間加:

```tsx
        <section className="space-y-2 rounded-card bg-card p-4 shadow-card">
          <h2 className="font-heading text-base">照片用量</h2>
          <p className={`text-sm ${quotaFull ? "text-destructive" : "text-muted-foreground"}`}>
            {formatMb(account.household.photoBytesUsed)} / {formatMb(account.household.photoQuotaBytes)}
            {quotaFull && " · 空間已滿,刪掉不需要的照片後隔天會釋放"}
          </p>
          <div role="progressbar" aria-label="照片用量" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)} className="h-2 overflow-hidden rounded-pill bg-muted">
            <div className={`h-full ${quotaFull ? "bg-destructive" : "bg-primary"}`} style={{ width: `${ratio * 100}%` }} />
          </div>
        </section>
```

- [ ] **Step 6: e2e**

`tests/e2e/account.spec.ts` 檔尾加(preview 沒有 Worker,全部用 `page.route` mock;`/api/sync/*` 回 503 讓引擎安靜地進入錯誤狀態):

```ts
test("household page shows the photo usage from the account", async ({ page }) => {
  const household = { id: "h1", name: "我們家", joinedAt: "2026-09-01T00:00:00.000Z", icsToken: "tok", photoBytesUsed: 12_897_485, photoQuotaBytes: 314_572_800 };
  await page.route("**/api/me", (route) => route.fulfill({ json: { user: { id: "u1", email: "me@example.com", displayName: "我" }, household } }));
  await page.route("**/api/households/members", (route) => route.fulfill({ json: [{ id: "u1", displayName: "我", email: "me@example.com", joinedAt: "2026-09-01T00:00:00.000Z" }] }));
  await page.route("**/api/households/invites", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/sync/**", (route) => route.fulfill({ status: 503, json: { error: "retry" } }));
  await page.goto("/more/household");
  await expect(page.getByRole("heading", { name: "照片用量" })).toBeVisible();
  await expect(page.getByText("12.3 MB / 300.0 MB")).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "照片用量" })).toHaveAttribute("aria-valuenow", "4");
});
```

既有的 `tests/e2e/record.spec.ts`「a photo can be attached to a record」就是 spec §7.3 要的「未登入時照片流程與現況相同」,不用另寫。

- [ ] **Step 7: 全部驗證**

Run: `npm run typecheck`
Expected: 0 errors。

Run: `npm run test`
Expected: 全部 PASS(src 與 worker 兩個 project)。

Run: `npm run build`
Expected: 成功;輸出沒有新的 warning。

Run: `npm run test:e2e`
Expected: 全部 PASS(含新測試;preview 模式下 console 的 `/api/me` `ECONNREFUSED` 是已知雜訊)。

- [ ] **Step 8: Commit**

```bash
git add src/domain/photoUsage.ts src/domain/photoUsage.test.ts src/components/PhotoThumb.tsx src/components/PetAvatar.tsx src/components/account/WipeLocalDialog.tsx src/components/account/SyncStatusCard.tsx src/pages/more/HouseholdPage.tsx tests/e2e/account.spec.ts
git commit -m "feat(ui): photo usage on the household page, pending photo count and download copy"
```

---

### Task 10: 文件同步、執行紀錄與交接

**Files:**
- Modify: `docs/specs/狗狗健康記錄App-規劃文件-v3.md`(§9 M3-B、§16.3、§16.6、§16.7)
- Modify: `CLAUDE.md`
- Modify: `docs/superpowers/plans/2026-09-30-m3b-photo-sync.md`(本檔,加「執行紀錄」)

**Interfaces:** 無程式碼。

- [ ] **Step 1: 規劃文件 §9**

把「#### M3-B 照片、Passkey 與帳號管理」及其「範圍(另寫 spec):…R2 延遲實測。」那一段換成:

```markdown
#### M3-B 照片同步(2026-09-30 拆分)

設計文件 `docs/superpowers/specs/2026-09-30-m3b-photo-sync-design.md`。範圍:照片 blob 上傳 / 下載(顯示時才下載並快取)、Workers KV 儲存(免綁卡;儲存後端包在 `worker/photos/store.ts`,日後可換 R2)、每家庭配額 300 MB 與家庭頁用量、每日 Cron 清理孤兒照片、push 併發 race 的樂觀鎖修法。

驗收:另一台裝置的時間軸與寵物頭像看得到照片;桌面新增帶照片的紀錄 30 秒內出現在 iPhone;刪掉紀錄後隔天用量下降;清空本機後照片在顯示時回來;兩支裝置同時打勾同一待辦只留一筆。

#### M3-C Passkey 與帳號管理(另寫 spec)

Passkey / Face ID(含 WebAuthn 套件在 Workers 上的實測,主畫面 Web App 內 Passkey 註冊與 Face ID 登入是否可用);登出所有裝置;刪除帳號 `DELETE /api/me`(Apple 5.1.1(v));登入路由速率限制;是否改成只有受邀者才能建立家庭。
```

- [ ] **Step 2: 規劃文件 §16.3**

在「M3-A 實際建表」清單的 `households` 那一點,把「照片配額欄位、`passkeys`、`push_subscriptions` 等到 M3-B / M6 再加 migration。」改成「`passkeys`、`push_subscriptions` 等到 M3-C / M6 再加 migration。」,並在清單最後加一點:

```markdown
- **M3-B(`0002_photos.sql`)**:`photos`(household_id, id, byte_size, width, height, created_at, uploaded_at, deleted_at?;主鍵 (household_id, id))存照片 metadata 與配額;bytes 在 Workers KV(key `photo/<household_id>/<id>`)。`households` 不加 `photo_bytes_used`,用量以 `SUM(byte_size)` 即時算。
```

- [ ] **Step 3: 規劃文件 §16.6「照片(M3-B)」**

把該小節四點換成:

```markdown
- 照片列不走 `sync_rows`;`records.photoIds` / `pets.photoId` 隨文字列同步就是引用關係。blob 走 `PUT /api/photos/:id`(body 為 JPEG,伺服器上限 400 KB,客戶端壓到 300 KB;寬高與 createdAt 走 `x-photo-*` header)與 `GET /api/photos/:id`。
- 上傳:本機 `photos.dirty = 1`(Dexie v6),同步引擎在 push 文字列之前逐張上傳;配額滿(413)停止照片上傳但文字照常;KV 每日上限(503)退避 10 分鐘。
- 下載:縮圖或頭像出現在畫面而本機沒有 blob 時才下載(`src/sync/photoDownloader.ts`,併發 4、失敗 60 秒內不重試),下載後存進本機 `photos` 表當快取;不預先下載、只有一種尺寸。
- 清理:每日 Cron(`worker/photos/sweep.ts`)把上傳超過 24 小時且沒有任何 live 列引用的照片標 `deleted_at`,再刪 KV 與列(每天最多 200 張);刪除家庭時全部標記。
```

- [ ] **Step 4: 規劃文件 §16.7**

把「每家庭照片配額預設 1 GB(10 GB 的十分之一),設定頁顯示用量;…」那一點改成:

```markdown
- 照片存 Workers KV(免費 1 GB / 帳號,不綁卡);每家庭配額常數 300 MB(`PHOTO_QUOTA_BYTES`),家庭頁顯示用量;換 R2 後調回 1 GB。文字資料不設上限(D1 5 GB 對紀錄而言極大)。
```

- [ ] **Step 5: `CLAUDE.md`**

把最後一條「登入選配:未登入時所有功能照常;`settings` 與 `photos` 不同步。」改成兩條:

```markdown
- 登入選配:未登入時所有功能照常;`settings` 不同步。
- 照片:blob 不走 `sync_rows`,本機 `photos.dirty` 驅動上傳(引擎 `pushPhotos`),顯示時才下載(`src/sync/photoDownloader.ts`,只由 `usePhotoUrl` 呼叫);照片只經 `photoRepo` 讀寫。Worker 端儲存後端只在 `worker/photos/store.ts` 出現,其他程式碼只用 `PhotoStore` 介面;每日 Cron `sweepPhotos` 清孤兒,`DELETE /api/households` 只標記不刪 KV。push 以 `households.last_rev` 當樂觀鎖(`readPhase` / `writePhase`),新的寫入語句都要帶同一個 guard。
```

- [ ] **Step 6: 執行紀錄**

在本計畫檔末尾加「## 執行紀錄」段:每個 task 的 commit hash、審查後修正、接受的限制(spec §11)、與使用者步驟(下一段)。

- [ ] **Step 7: 驗證與 commit**

Run: `npm run typecheck && npm run test && npm run build`
Expected: 全部通過。

```bash
git add docs/specs/狗狗健康記錄App-規劃文件-v3.md CLAUDE.md docs/superpowers/plans/2026-09-30-m3b-photo-sync.md
git commit -m "docs: M3-B photo sync rules, planning doc alignment and execution log"
```

---

## 使用者要做的事(執行者不等待,集中列出)

1. `npx wrangler kv namespace create PHOTOS` → 把輸出的 id 填進 `wrangler.jsonc` 的 `kv_namespaces[0].id`(取代 `replace-with-wrangler-kv-namespace-create-output`),commit 為 `chore: production KV namespace id`。
2. `npm run deploy`(會先套 remote migration `0002_photos.sql`,再上傳含 Cron 的 Worker)。部署後 `curl https://pet-health.pet-health.workers.dev/api/health` 應回 `{"ok":true}`;Cloudflare dashboard 的 Worker → Triggers 應看到 `17 19 * * *`。
3. 實測(spec §1.3):
   1. iPhone 更新 App 後,帳號頁顯示「照片 N 張待上傳」並歸零;家庭頁出現用量數字。
   2. 桌面時間軸與寵物頭像原本的相機圖示變成照片;桌面離線後再開仍看得到。
   3. 桌面新增一筆帶照片的紀錄 → iPhone 30 秒內看到照片。
   4. 刪掉該筆紀錄 → 隔天家庭頁用量下降(Cron 台灣 03:17 跑;也可在 dashboard 手動觸發)。
   5. 「清空本機資料」後,照片在顯示時重新出現。
   6. 兩支裝置各在飛航模式打勾同一待辦,再同時恢復連線 → 只留一筆。
4. 第二家庭隔離(M3-A 第 4 項)仍延後給朋友測。

---

## 執行紀錄

執行範圍:計畫基準 `104de79` → HEAD `8063f3d`,Task 1–9 全數提交且九次 task 審查皆通過(無 Critical / Important 發現)。

### 各 task 的 commit

| Task | Commit | 主旨 |
|---|---|---|
| 1 | `b04e317` | feat(worker): photos table, KV photo store and shared photo constants |
| 2 | `c820d9f` | feat(worker): photo blob upload and download with per-household quota |
| 3 | `78692c5` | feat(worker): daily photo sweep cron and household deletion marks photos |
| 4 | `8fba855` | fix(sync): guard push batches with a last_rev-checked nonce so concurrent pushes cannot interleave |
| 5 | `74ed412` | feat(data): photos.dirty (Dexie v6) and photoRepo upload/download helpers |
| 6 | `1e04abf` | feat(api): raw putBytes and getBytes for photo blobs |
| 7 | `256d259` | feat(sync): download referenced photos on demand into the local table |
| 8 | `64d3b12` | feat(sync): upload dirty photos before each push with quota and backoff handling |
| 9 | `8063f3d` | feat(ui): photo usage on the household page, pending photo count and download copy |
| 10 | 本次文件提交 | docs: M3-B photo sync rules, planning doc alignment and execution log |

### 審查後修正與 ruling

兩項 ruling 皆由 controller 裁定,與計畫 / spec 原文不同,文件已改成描述實際交付的程式。

1. **Task 4:push 鎖的 guard 改用 nonce。**
   - 問題:計畫的 guard `(SELECT last_rev FROM households WHERE id = ?) = expected + n` 在並行 push 剛好也讓 `last_rev` 前進 n 時同樣成立,過期的批次不是 no-op。
   - 修正:新增 migration `worker/migrations/0003_push_nonce.sql`,`households` 加 `push_nonce TEXT`。`writePhase` 每批以 `randomToken()` 產生 nonce;bump 為 `UPDATE households SET last_rev = last_rev + ?, push_nonce = ?nonce WHERE id = ? AND last_rev = ?expected`,批次內其餘語句一律以 `(SELECT push_nonce FROM households WHERE id = ?) = ?nonce` 當 guard;`rev = expected + i + 1`。bump 的 `meta.changes === 0` 表示整批為 no-op,重新讀取,最多 3 次,仍失敗回 503 `retry`。
   - 已同步修改:spec §3.3、§4.6;本計畫 Task 4 標題下的註記;`CLAUDE.md` 照片規則。
2. **Task 7:計畫的測試缺陷。** downloader 併發測試從未釋放第六個 fetch;改為觀察到第六次呼叫後執行 `release[5]()`。斷言不變。

### 接受的限制(spec §11)

- iOS 沒有背景 JS:照片只在 App 開著時上傳 / 下載。
- KV 免費額度為每帳號 1 GB;家庭增加後必須調低每家庭 300 MB 或改用 R2。
- 沒有 spinner;下載失敗會在 60 秒後或重新掛載時靜默重試。
- `too_large` / 400 的照片會被標為已上傳且不再重試(經過 `compressToJpeg` 的照片不會發生)。
- 刪除家庭後 KV 值需數日才清完(每天 200 張)。

### 待最終審查分級的 minor

- **Task 1**:app.test 的 migration 順序測試只檢查 photos 表存在;harness 的 `--` 過濾會丟掉縮排的註解行(既有問題)。
- **Task 2**:讀 body 前沒有 content-length 預檢;配額「檢查後寫入」不是原子(超額有上限,屬 spec 設計);對 live id 以更大的 bytes 重傳會略過配額;`z.coerce.number` 接受 "1e3" 當寬高;photos.test 的 `/api/me` 斷言依賴前面測試的狀態;KV put 之後 D1 失敗 → 500 並留下孤兒 KV 值(客戶端會重試,sweep 看不到它)。
- **Task 3**:計畫指定的 store 失敗路徑 `console.error` 會在測試輸出印 stack;缺少已軟刪寵物 photoId 與 scheduled export 的測試;標記迴圈每個家庭一次 D1 呼叫。
- **Task 4**:`readPhase` 的 `.first()!` 在 bump 失敗後家庭被刪時會丟例外(500 而非 503);「nothing to write never touches last_rev」測試依賴前一個測試的 lww 列;沒有 HTTP 層 503 retry 對應的測試。
- **Task 5**:`listDirty` 註解寫「oldest ids first」,實際是主鍵(UUID)順序;缺少 `listDirty(0)` 與空表升級測試。
- **Task 6**:測試未斷言 `putBytes` 的 accept header / GET 方法 / Authorization,也沒有 `putBytes` 401;`image/jpeg` content-type 檢查區分大小寫。
- **Task 7**:`resetForTests()` 可能與落後的下載 `finally` 競爭(僅測試);缺少的 header 使寬高存成 `Number(null)=0` / NaN 而不報錯;`URL.createObjectURL` mock 在該測試檔內洩漏。
- **Task 8**:fake-timer 照片測試沒有在 finally 還原計時器;`photoQuotaExceeded` 只在上傳成功時清除;缺少 400 狀態放棄分支的測試;第一次 photo-count 發出時多餘的 `schedule()`。
- **Task 9**:家庭頁每次進入 ready 多打一次 `/api/me`;缺少配額全滿文字 / 顏色與 SyncStatusCard 照片行的測試。

### 最終審查後修正(2026-09-30)

最終審查(`104de79..aa3a556`)判定「修完再上線」:一項 Critical、兩項 Important,另外兩項 minor 列為上線前修。修正分三個 commit:`af76f0c`(Worker)、`bc84865`(客戶端)、本次文件提交。上面 minor 清單已移除這次修掉的項目,其餘(含 M2 每輪照片上限、M4 同 id 並行 PUT、Task 4 `.first()!` 500 vs 503、D1 失敗後的孤兒 KV 值)維持延後。

- **C1 照片先上傳、紀錄晚 push 會被 Cron 永久刪掉。**
  - 客戶端:`photoRepo.listPending` / `countPending` 只看被寵物或 live 紀錄引用的 dirty 照片(`referencedPhotoIds`);引擎的 `pushPhotos`、`pendingPhotos` liveQuery 與狀態都改用這組。表單還開著時的照片等紀錄存檔後才上傳。`listDirty` / `countDirty` 保留給其他呼叫者。
  - Worker:`sweepPhotos` 每個家庭先把「已標記但又被 live 列引用」的照片清回 `deleted_at = NULL`(`revived`),再標記;只刪標記滿七天的列(`SWEEP_DELETE_AFTER_MS`);回傳 `{ marked, revived, deleted }`。records 分支加 `je.value IS NOT NULL`(併入 Task 3 的 JSON null minor)。
  - 測試:`sweep.test.ts` 改成兩輪生命週期(第一輪只標記、八天後才刪),新增復活、JSON null、跨家庭隔離;`photos.test.ts` 新增「已標記的照片重傳要過配額檢查」;`photoRepo.test.ts` 與 `engine.test.ts` 新增「沒被引用就不上傳也不計數」,既有引擎照片測試改成先讓紀錄引用照片。
- **I1 下載失敗後仍掛著的佔位不會恢復。** `photoDownloader.reset()` 清掉 retry 表時,把忘掉的 id 全部重新 `ensure`;成功過的 id 不重抓。`photoDownloader.test.ts` 新增對應測試。
- **I2 缺照片的備份無法還原。** `unpackBackup` 把「紀錄引用、但備份檔沒列出的照片」從錯誤改成一行 `warnings`;備份頁在檔案摘要下以灰字顯示,還原鈕照常可按。`backupRepo.exportAll` 多回 `missingPhotos`,匯出成功提示會附上「但有 N 張照片尚未下載,沒有包含在備份裡」。列出但缺檔的照片仍是錯誤。
- **M1 配額滿沒有退避。** `quota_exceeded` 也設 `photoRetryAfter`(10 分鐘);引擎測試斷言視窗內第二輪不發 PUT、`photoQuotaExceeded` 維持 true;「成功上傳會清掉旗標」的測試改成把時間推過 10 分鐘。
- **M3 清空對話框文案。** 改成「清空後資料會由同步重新下載;已上傳的照片會在顯示時重新下載,還沒上傳的照片會遺失。」
- **Task 4 過期註解。** `worker/sync/routes.ts` 改成「the bump only lands while last_rev = expected, so this batch's revs are expected+1…expected+n」。
- 文件:spec §4.5、§5.2、§5.3、§5.4、§6、§11;規劃文件 §16.6 與 M3-A 範圍一行。

### 使用者要做的事

1. `npx wrangler kv namespace create PHOTOS` → 把輸出的 id 填進 `wrangler.jsonc` 的 `kv_namespaces[0].id`(取代 `replace-with-wrangler-kv-namespace-create-output`),commit 為 `chore: production KV namespace id`。
2. `npm run deploy`(會先套 remote migration `0002_photos.sql` 與 `0003_push_nonce.sql`,再上傳含 Cron 的 Worker)。部署後 `curl https://pet-health.pet-health.workers.dev/api/health` 應回 `{"ok":true}`;Cloudflare dashboard 的 Worker → Triggers 應看到 `17 19 * * *`。
3. 實測(spec §1.3 六項驗收):
   1. iPhone 更新 App 後,帳號頁顯示「照片 N 張待上傳」並歸零;家庭頁出現用量數字。
   2. 桌面時間軸與寵物頭像原本的相機圖示變成照片;桌面離線後再開仍看得到。
   3. 桌面新增一筆帶照片的紀錄 → iPhone 30 秒內看到照片。
   4. 刪掉該筆紀錄 → 隔天家庭頁用量下降(Cron 台灣 03:17 跑;也可在 dashboard 手動觸發)。
   5. 「清空本機資料」後,照片在顯示時重新出現。
   6. 兩支裝置各在飛航模式打勾同一待辦,再同時恢復連線 → 只留一筆。
4. 第二家庭隔離(M3-A 第 4 項)仍延後給朋友測。
