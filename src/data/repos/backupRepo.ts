import { db } from "@/data/db";
import type { Pet, PetRecord, Photo, Schedule, Setting } from "@/data/types";
import { photoRepo } from "@/data/repos/photoRepo";
import type { BackupData } from "@/domain/backup/schema";
import { referencedPhotoIds } from "@/domain/photoRefs";

// UI reads the schema version through the repo, never from @/data/db directly.
export { SCHEMA_VERSION } from "@/data/db";

export const backupRepo = {
  /** Everything in the five tables; photos only if some pet or record still points at them. */
  async exportAll(): Promise<{ data: BackupData; photos: Map<string, Uint8Array> }> {
    // photos go through photoRepo: the stored row keeps raw bytes, photoRepo rebuilds the Blob.
    const [pets, records, allPhotos, settings, schedules] = await Promise.all([
      db.pets.toArray(),
      db.records.toArray(),
      photoRepo.listAll(),
      db.settings.toArray(),
      db.schedules.toArray(),
    ]);
    const referenced = referencedPhotoIds(pets, records);
    const kept = allPhotos.filter((p) => referenced.has(p.id));
    const photos = new Map<string, Uint8Array>();
    for (const p of kept) photos.set(p.id, new Uint8Array(await p.blob.arrayBuffer()));
    return {
      data: {
        pets: pets as BackupData["pets"],
        records: records as BackupData["records"],
        photos: kept.map(({ id, width, height, byteSize, createdAt }) => ({ id, width, height, byteSize, createdAt })),
        settings: settings.map((s) => ({ key: s.key, value: s.value })),
        schedules: schedules as BackupData["schedules"],
      },
      photos,
    };
  },

  /** Atomic: clear and rewrite all five tables. Dexie rolls the whole transaction back on any error. */
  async replaceAll(data: BackupData, photos: Map<string, Uint8Array>): Promise<void> {
    const photoRows: Photo[] = data.photos.map((meta) => {
      const bytes = photos.get(meta.id);
      if (!bytes) throw new Error(`Missing photo bytes for ${meta.id}`);
      return photoRepo.rowFromBytes(meta, bytes);
    });
    const settingRows: Setting[] = data.settings.map((s) => ({ key: s.key, value: s.value }));
    await db.transaction("rw", [db.pets, db.records, db.photos, db.settings, db.schedules], async () => {
      await Promise.all([db.pets.clear(), db.records.clear(), db.photos.clear(), db.settings.clear(), db.schedules.clear()]);
      await db.pets.bulkAdd(data.pets as Pet[]);
      await db.records.bulkAdd(data.records as PetRecord[]);
      await db.photos.bulkAdd(photoRows);
      await db.settings.bulkPut(settingRows);
      await db.schedules.bulkAdd(data.schedules as Schedule[]);
    });
  },
};
