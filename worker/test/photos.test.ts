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

  it("quota-checks a marked photo on re-upload", async () => {
    await t.db.prepare("UPDATE photos SET deleted_at = ? WHERE household_id = ? AND id = ?").bind(CREATED, amyHome, ID2).run();
    const filler = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    // live usage is ID's 4 bytes; leave room for 2 more
    await t.db.prepare("INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at) VALUES (?, ?, ?, 1, 1, ?, ?)")
      .bind(amyHome, filler, PHOTO_QUOTA_BYTES - 4 - 2, CREATED, CREATED).run();
    const big = await put(ID2, new Uint8Array([1, 2, 3]));
    expect(big.status).toBe(413);
    expect(await big.json()).toEqual({ error: "quota_exceeded" });
    expect((await put(ID2, new Uint8Array([9]))).status).toBe(200);
    const row = await t.db.prepare("SELECT deleted_at FROM photos WHERE household_id = ? AND id = ?").bind(amyHome, ID2).first<{ deleted_at: string | null }>();
    expect(row?.deleted_at).toBeNull();
    await t.db.prepare("DELETE FROM photos WHERE id = ?").bind(filler).run();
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
