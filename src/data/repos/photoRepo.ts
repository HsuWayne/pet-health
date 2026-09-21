import { db } from "@/data/db";
import type { Photo } from "@/data/types";
import { nowIso } from "@/domain/time";

// fake-indexeddb cannot structured-clone a Blob (loses its prototype), so we
// store the raw bytes + mime type and rebuild the Blob on read. `Photo`
// itself still exposes `blob` to every caller; this row shape is private.
interface StoredPhoto extends Omit<Photo, "blob"> {
  bytes: ArrayBuffer;
  type: string;
}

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
  /** Row shape the photos table stores, for bulk restore; typed as Photo because the table is declared that way. */
  rowFromBytes(meta: Omit<Photo, "blob">, bytes: Uint8Array): Photo {
    const stored: StoredPhoto = { ...meta, bytes: bytes.slice().buffer, type: "image/jpeg" };
    return stored as unknown as Photo;
  },
};
