import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { petRepo } from "@/data/repos/petRepo";
import { photoRepo } from "@/data/repos/photoRepo";
import { recordRepo } from "@/data/repos/recordRepo";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { syncRepo } from "@/data/repos/syncRepo";
import type { PullResponse, PushRequest, PushResponse, ServerRow } from "@/domain/sync/types";
import { accountStore } from "@/sync/account";
import { syncEngine } from "@/sync/engine";
import { photoDownloader } from "@/sync/photoDownloader";

const t0 = "2026-09-24T09:00:00.000Z";
const t9 = "2026-09-24T23:00:00.000Z";
/** Later than any local edit made with the real clock, so the server row always wins. */
const future = "2099-01-01T00:00:00.000Z";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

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

/** Only photos a pet or a live record references are uploaded: attach them to one record. */
async function referenced(...photoIds: string[]): Promise<void> {
  const pet = await petRepo.create({ name: "照片主人", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
  await recordRepo.add({ petId: pet.id, type: "water", occurredAt: t0, photoIds, payload: {}, source: "manual" });
}

function acceptAll(req: PushRequest): PushResponse {
  return { accepted: req.rows.map((r, i) => ({ table: r.table, id: r.id, rev: i + 1 })), replaced: [], deduped: [] };
}

function serverPet(id: string, rev: number, name: string, updatedAt = t9): ServerRow {
  return { table: "pets", id, rev, updatedAt, data: { id, name, species: "cat", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: t0, updatedAt } };
}

describe("syncEngine", () => {
  beforeEach(async () => {
    await Promise.all([db.pets.clear(), db.records.clear(), db.schedules.clear(), db.photos.clear(), db.settings.clear()]);
    syncEngine.resetForTests();
  });
  afterEach(() => {
    syncEngine.stop();
    vi.unstubAllGlobals();
  });

  it("pushes dirty rows, marks them clean, then pulls and advances the cursor", async () => {
    const pet = await petRepo.create({ name: "小黑", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const { calls } = server({ pull: () => ({ rows: [serverPet("remote", 5, "遠端")], nextCursor: 5, done: true }) });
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
      push: () => ({
        accepted: [],
        replaced: [serverPet(pet.id, 3, "伺服器版", future)],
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
    expect(syncEngine.getStatus()).toMatchObject({ phase: "error", errorMessage: "同步失敗" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 502, headers: { "content-type": "text/html" } })));
    await syncEngine.syncNow();
    expect(syncEngine.getStatus()).toMatchObject({ phase: "error", errorMessage: "伺服器錯誤(502)" });
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "bad_request", message: "rows" }, 400)));
    await syncEngine.syncNow();
    expect(syncEngine.getStatus()).toMatchObject({ phase: "error", errorMessage: "資料格式錯誤" });
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "unauthorized" }, 401)));
    await syncEngine.syncNow();
    expect(syncEngine.getStatus().phase).toBe("idle");
  });

  it("a 403 no_household refreshes the account instead of reporting an error", async () => {
    const refresh = vi.spyOn(accountStore, "refresh").mockResolvedValue({ status: "unknown" });
    await petRepo.create({ name: "離開", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "no_household" }, 403)));
    await syncEngine.syncNow();
    expect(refresh).toHaveBeenCalledOnce();
    expect(syncEngine.getStatus().phase).toBe("idle");
    refresh.mockRestore();
  });

  it("start() with no recorded household records it and syncs", async () => {
    const { fetchMock } = server({});
    syncEngine.start("hA");
    await vi.waitFor(() => expect(syncEngine.getStatus().lastSyncedAt).toBeDefined());
    expect(await syncRepo.getSyncHouseholdId()).toBe("hA");
    expect(fetchMock).toHaveBeenCalled();
  });

  it("start() with another recorded household stops at householdChanged until resolved", async () => {
    await syncRepo.setSyncHouseholdId("hA");
    await petRepo.create({ name: "舊家", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const { fetchMock } = server({ pull: () => ({ rows: [serverPet("remote", 1, "新家")], nextCursor: 1, done: true }) });
    syncEngine.start("hB");
    await vi.waitFor(() => expect(syncEngine.getStatus().phase).toBe("householdChanged"));
    await syncEngine.syncNow();
    expect(fetchMock).not.toHaveBeenCalled();

    await syncEngine.resolveHouseholdChange("wipe", "hB");
    expect(await syncRepo.getSyncHouseholdId()).toBe("hB");
    expect((await db.pets.toArray()).map((p) => p.id)).toEqual(["remote"]);
    expect(fetchMock).toHaveBeenCalled();
    expect(syncEngine.getStatus().phase).toBe("idle");
  });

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

  it("a dirty photo nothing references is neither uploaded nor counted until a record references it", async () => {
    const photo = await photoRepo.add(jpeg(), 1, 1);
    const { calls } = server({});
    await syncEngine.syncNow();
    expect(calls).not.toContain(`/api/photos/${photo.id}`);
    expect(syncEngine.getStatus().pendingPhotos).toBe(0);
    expect((await photoRepo.get(photo.id))?.dirty).toBe(1);

    await referenced(photo.id);
    await syncEngine.syncNow();
    expect(calls.filter((c) => c.startsWith("/api/photos/"))).toEqual([`/api/photos/${photo.id}`]);
    expect(calls.lastIndexOf(`/api/photos/${photo.id}`)).toBeLessThan(calls.lastIndexOf("/api/sync/push"));
    expect((await photoRepo.get(photo.id))?.dirty).toBe(0);
  });

  it("quota_exceeded stops photo uploads for the run, flags the status and still pushes rows", async () => {
    const a = await photoRepo.add(jpeg(), 1, 1);
    const b = await photoRepo.add(jpeg(), 1, 1);
    await referenced(a.id, b.id);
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

  it("quota_exceeded backs off: the next run within ten minutes makes no photo upload", async () => {
    const photo = await photoRepo.add(jpeg(), 1, 1);
    await referenced(photo.id);
    const { calls } = server({ photo: () => json({ error: "quota_exceeded" }, 413) });
    await syncEngine.syncNow();
    await syncEngine.syncNow();
    expect(calls.filter((c) => c.startsWith("/api/photos/"))).toHaveLength(1);
    expect(syncEngine.getStatus().photoQuotaExceeded).toBe(true);
    expect(await photoRepo.countDirty()).toBe(1);
  });

  it("a later successful upload clears the quota flag", async () => {
    const photo = await photoRepo.add(jpeg(), 1, 1);
    await referenced(photo.id);
    let n = 0;
    server({ photo: () => (++n === 1 ? json({ error: "quota_exceeded" }, 413) : { bytesUsed: 4 }) });
    await syncEngine.syncNow();
    expect(syncEngine.getStatus().photoQuotaExceeded).toBe(true);
    // past the ten-minute back-off
    const later = Date.now() + 10 * 60_000 + 1;
    const clock = vi.spyOn(Date, "now").mockReturnValue(later);
    await syncEngine.syncNow();
    clock.mockRestore();
    expect(syncEngine.getStatus().photoQuotaExceeded).toBe(false);
    expect(await photoRepo.countDirty()).toBe(0);
  });

  it("too_large gives up on that photo, warns, and goes on to the next", async () => {
    const a = await photoRepo.add(jpeg(), 1, 1);
    const b = await photoRepo.add(jpeg(), 1, 1);
    await referenced(a.id, b.id);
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
    await referenced((await photoRepo.add(jpeg(), 1, 1)).id);
    const { calls } = server({ photo: () => json({ error: "storage_unavailable" }, 503) });
    await syncEngine.syncNow();
    await syncEngine.syncNow();
    expect(calls.filter((c) => c.startsWith("/api/photos/"))).toHaveLength(1);
    expect(await photoRepo.countDirty()).toBe(1);
    expect(syncEngine.getStatus().phase).toBe("idle");
  });

  it("going offline during a photo upload ends the run as offline with the photo still dirty", async () => {
    await referenced((await photoRepo.add(jpeg(), 1, 1)).id);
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
    await referenced(photo.id);
    await vi.waitFor(() => expect(syncEngine.getStatus().pendingPhotos).toBe(1));
    expect(calls).not.toContain(`/api/photos/${photo.id}`);
    await vi.advanceTimersByTimeAsync(3500);
    await vi.waitFor(() => expect(syncEngine.getStatus().pendingPhotos).toBe(0));
    expect(calls).toContain(`/api/photos/${photo.id}`);
    syncEngine.stop();
    vi.useRealTimers();
  });

  it("start() syncs once and re-syncs 3 s after a local write", async () => {
    // Leave setImmediate/queueMicrotask real: fake-indexeddb schedules its work with them.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const { fetchMock } = server({});
    syncEngine.start("hA");
    // Fake time alone cannot finish IndexedDB work; vi.waitFor polls in real time while advancing the fake clock.
    await vi.waitFor(() => expect(syncEngine.getStatus().lastSyncedAt).toBeDefined());
    const before = fetchMock.mock.calls.length;
    await petRepo.create({ name: "新", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    await vi.waitFor(() => expect(syncEngine.getStatus().pendingCount).toBe(1));
    expect(fetchMock.mock.calls.length).toBe(before);
    await vi.advanceTimersByTimeAsync(3500);
    await vi.waitFor(() => expect(syncEngine.getStatus().pendingCount).toBe(0));
    expect(fetchMock.mock.calls.length).toBeGreaterThan(before);
    syncEngine.stop();
    vi.useRealTimers();
  });
});
