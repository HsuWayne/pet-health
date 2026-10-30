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
  /** Dirty photos a pet, a live record or a live toy references (what the engine uploads), primary-key order. */
  async listPending(limit: number): Promise<Photo[]> {
    const referenced = referencedPhotoIds(await db.pets.toArray(), await db.records.toArray(), await db.toys.toArray());
    const rows = (await db.photos.where("dirty").equals(1).filter((p) => referenced.has(p.id)).limit(limit).toArray()) as unknown as StoredPhoto[];
    return rows.map(toPhoto);
  },
  async countPending(): Promise<number> {
    const referenced = referencedPhotoIds(await db.pets.toArray(), await db.records.toArray(), await db.toys.toArray());
    return db.photos.where("dirty").equals(1).filter((p) => referenced.has(p.id)).count();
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
   * Delete photos no pet avatar, no live record and no live toy points at. Only rows older than
   * `olderThanMs` go, so a photo picked in a form that is still open survives.
   */
  async sweepOrphans(olderThanMs = 3_600_000): Promise<number> {
    const [pets, records, toys, ids] = await Promise.all([db.pets.toArray(), db.records.toArray(), db.toys.toArray(), db.photos.toCollection().primaryKeys()]);
    const referenced = referencedPhotoIds(pets, records, toys);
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
