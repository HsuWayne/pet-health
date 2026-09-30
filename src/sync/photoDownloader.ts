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
    // usePhotoUrl asks once per absent state, so a still-mounted placeholder would never ask again:
    // the downloader owns the retry after a successful sync and re-queues every id it forgets.
    const ids = [...retryAt.keys()];
    retryAt.clear();
    ids.forEach((id) => photoDownloader.ensure(id));
  },

  resetForTests(): void {
    retryAt.clear();
    inFlight.clear();
    queue.length = 0;
    running = 0;
  },
};
