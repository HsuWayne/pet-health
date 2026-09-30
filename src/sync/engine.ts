import { liveQuery } from "dexie";
import { api, ApiError, isOffline } from "@/data/api";
import { photoRepo } from "@/data/repos/photoRepo";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { syncRepo } from "@/data/repos/syncRepo";
import { PULL_LIMIT, PUSH_LIMIT, type PullResponse, type PushResponse } from "@/domain/sync/types";
import { nowIso } from "@/domain/time";
import { accountStore } from "@/sync/account";
import { photoDownloader } from "@/sync/photoDownloader";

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

const DEBOUNCE_MS = 3_000;
const PERIOD_MS = 30_000;
const MAX_PUSH_ROUNDS = 20;
const PHOTO_RETRY_MS = 10 * 60_000;

let status: SyncStatus = { phase: "idle", pendingCount: 0, pendingPhotos: 0 };
const listeners = new Set<() => void>();
let active = false;
let current: Promise<void> | null = null;
let runAgain = false;
let debounce: ReturnType<typeof setTimeout> | undefined;
let period: ReturnType<typeof setInterval> | undefined;
let unsubscribeCount: (() => void) | undefined;
let unsubscribePhotoCount: (() => void) | undefined;
/** After a 503 storage_unavailable (KV daily limit or outage) or a 413 quota_exceeded photos are skipped until this time. */
let photoRetryAfter = 0;
/** True until start() has matched the recorded household, and while phase is householdChanged. */
let blocked = false;
/** Bumped by start/stop so a stale household check cannot act after a restart. */
let generation = 0;

function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "no_household") return "你已不在任何家庭";
    if (err.code === "bad_request") return "資料格式錯誤";
    if (err.code.startsWith("http_")) return `伺服器錯誤(${err.status})`;
  }
  return "同步失敗";
}

function set(patch: Partial<SyncStatus>): void {
  status = { ...status, ...patch };
  listeners.forEach((cb) => cb());
}

/**
 * One dirty photo at a time; the photo phase never blocks the text push except by throwing (offline, 401, 403).
 * Only photos a pet or a live record references go up: a photo picked in a form that is still open is not uploaded
 * until its record exists, so the server never sees a photo without its row for longer than one sync run.
 */
async function pushPhotos(): Promise<void> {
  if (Date.now() < photoRetryAfter) return;
  for (;;) {
    const [photo] = await photoRepo.listPending(1);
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
        photoRetryAfter = Date.now() + PHOTO_RETRY_MS; // a full quota is retried every ten minutes, not every run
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
    await pushPhotos();
    await pushAll();
    await pullAll();
    photoDownloader.reset();
    const at = nowIso();
    await settingsRepo.set(SETTING_KEYS.lastSyncedAt, at);
    set({ phase: "idle", lastSyncedAt: at, pendingCount: await syncRepo.countDirty(), pendingPhotos: await photoRepo.countPending() });
  } catch (err) {
    if (isOffline(err)) set({ phase: "offline" });
    else if (err instanceof ApiError && err.status === 401) set({ phase: "idle" }); // the account store signs out and stops us
    else if (err instanceof ApiError && err.status === 403 && err.code === "no_household") {
      // Removed from the household elsewhere: the refreshed account leaves "ready" and SyncBoot stops us.
      set({ phase: "idle" });
      void accountStore.refresh();
    } else {
      console.error(err);
      set({ phase: "error", errorMessage: errorText(err) });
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
    if (blocked) return Promise.resolve();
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

  /**
   * Wires the triggers: dirty count rising (debounced), online, foreground, every 30 s, and one run now.
   * The first run waits for the household check: a device that last synced another household stops at householdChanged.
   */
  start(householdId: string): void {
    if (active) return;
    active = true;
    blocked = true;
    const gen = ++generation;
    void (async () => {
      const recorded = await syncRepo.getSyncHouseholdId();
      if (gen !== generation) return;
      if (recorded !== null && recorded !== householdId) {
        set({ phase: "householdChanged" });
        return;
      }
      if (recorded === null) await syncRepo.setSyncHouseholdId(householdId);
      if (gen !== generation) return;
      blocked = false;
      await syncEngine.syncNow();
    })().catch((err: unknown) => console.error(err));
    void settingsRepo.get<string | null>(SETTING_KEYS.lastSyncedAt, null).then((at) => at && set({ lastSyncedAt: at }));
    unsubscribeCount = liveQuery(() => syncRepo.countDirty()).subscribe({
      next: (n) => {
        const prev = status.pendingCount;
        set({ pendingCount: n });
        if (n > prev) schedule();
      },
      error: (err) => console.error(err),
    }).unsubscribe;
    unsubscribePhotoCount = liveQuery(() => photoRepo.countPending()).subscribe({
      next: (n) => {
        const prev = status.pendingPhotos;
        set({ pendingPhotos: n });
        if (n > prev) schedule();
      },
      error: (err) => console.error(err),
    }).unsubscribe;
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    period = setInterval(() => {
      if (document.visibilityState === "visible") void syncEngine.syncNow();
    }, PERIOD_MS);
  },

  /** Leaves householdChanged: merge re-uploads local data into the current household, wipe drops it and downloads. */
  async resolveHouseholdChange(mode: "merge" | "wipe", householdId: string): Promise<void> {
    if (mode === "merge") await syncRepo.markAllDirty();
    else await syncRepo.wipeLocal();
    await syncRepo.setSyncHouseholdId(householdId);
    blocked = false;
    set({ phase: "idle", pendingCount: await syncRepo.countDirty(), pendingPhotos: await photoRepo.countPending() });
    await syncEngine.syncNow();
  },

  stop(): void {
    if (!active) return;
    active = false;
    blocked = false;
    generation++;
    if (status.phase === "householdChanged") set({ phase: "idle" });
    unsubscribeCount?.();
    unsubscribeCount = undefined;
    unsubscribePhotoCount?.();
    unsubscribePhotoCount = undefined;
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", onVisible);
    clearTimeout(debounce);
    clearInterval(period);
    runAgain = false;
  },

  resetForTests(): void {
    this.stop();
    blocked = false;
    status = { phase: "idle", pendingCount: 0, pendingPhotos: 0 };
    photoRetryAfter = 0;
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
