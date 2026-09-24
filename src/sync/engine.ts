import { liveQuery } from "dexie";
import { api, ApiError, isOffline } from "@/data/api";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { syncRepo } from "@/data/repos/syncRepo";
import { PULL_LIMIT, PUSH_LIMIT, type PullResponse, type PushResponse } from "@/domain/sync/types";
import { nowIso } from "@/domain/time";

export interface SyncStatus {
  phase: "idle" | "syncing" | "offline" | "error";
  pendingCount: number;
  lastSyncedAt?: string;
  errorMessage?: string;
}

const DEBOUNCE_MS = 3_000;
const PERIOD_MS = 5 * 60_000;
const MAX_PUSH_ROUNDS = 20;

let status: SyncStatus = { phase: "idle", pendingCount: 0 };
const listeners = new Set<() => void>();
let active = false;
let current: Promise<void> | null = null;
let runAgain = false;
let debounce: ReturnType<typeof setTimeout> | undefined;
let period: ReturnType<typeof setInterval> | undefined;
let unsubscribeCount: (() => void) | undefined;

function set(patch: Partial<SyncStatus>): void {
  status = { ...status, ...patch };
  listeners.forEach((cb) => cb());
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
    await pushAll();
    await pullAll();
    const at = nowIso();
    await settingsRepo.set(SETTING_KEYS.lastSyncedAt, at);
    set({ phase: "idle", lastSyncedAt: at, pendingCount: await syncRepo.countDirty() });
  } catch (err) {
    if (isOffline(err)) set({ phase: "offline" });
    else if (err instanceof ApiError && err.status === 401) set({ phase: "idle" }); // the account store signs out and stops us
    else {
      console.error(err);
      set({ phase: "error", errorMessage: err instanceof Error ? err.message : String(err) });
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

  /** Wires the triggers: dirty count rising (debounced), online, foreground, every 5 min, and one run now. */
  start(): void {
    if (active) return;
    active = true;
    void settingsRepo.get<string | null>(SETTING_KEYS.lastSyncedAt, null).then((at) => at && set({ lastSyncedAt: at }));
    unsubscribeCount = liveQuery(() => syncRepo.countDirty()).subscribe({
      next: (n) => {
        const prev = status.pendingCount;
        set({ pendingCount: n });
        if (n > prev) schedule();
      },
      error: (err) => console.error(err),
    }).unsubscribe;
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    period = setInterval(() => {
      if (document.visibilityState === "visible") void syncEngine.syncNow();
    }, PERIOD_MS);
    void syncEngine.syncNow();
  },

  stop(): void {
    if (!active) return;
    active = false;
    unsubscribeCount?.();
    unsubscribeCount = undefined;
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", onVisible);
    clearTimeout(debounce);
    clearInterval(period);
    runAgain = false;
  },

  resetForTests(): void {
    this.stop();
    status = { phase: "idle", pendingCount: 0 };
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
