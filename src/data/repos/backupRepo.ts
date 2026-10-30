import { db } from "@/data/db";
import type { InventoryItem, Pet, PetRecord, Photo, Schedule, Setting, Toy } from "@/data/types";
import { photoRepo } from "@/data/repos/photoRepo";
import { SETTING_KEYS, SYNC_SETTING_KEYS } from "@/data/repos/settingsRepo";
import type { BackupData } from "@/domain/backup/schema";
import { referencedPhotoIds } from "@/domain/photoRefs";
import { stripSyncFields } from "@/domain/sync/fields";

// UI reads the schema version through the repo, never from @/data/db directly.
export { SCHEMA_VERSION } from "@/data/db";

export const backupRepo = {
  /**
   * Everything in the seven tables; photos only if some pet, record or toy still points at them.
   * missingPhotos: referenced photos this device does not hold (not downloaded yet), so not in the backup.
   */
  async exportAll(): Promise<{ data: BackupData; photos: Map<string, Uint8Array>; missingPhotos: number }> {
    // photos go through photoRepo: the stored row keeps raw bytes, photoRepo rebuilds the Blob.
    const [pets, records, allPhotos, settings, schedules, inventory, toys] = await Promise.all([
      db.pets.toArray(),
      db.records.toArray(),
      photoRepo.listAll(),
      db.settings.toArray(),
      db.schedules.toArray(),
      db.inventory.toArray(),
      db.toys.toArray(),
    ]);
    const referenced = referencedPhotoIds(pets, records, toys);
    const kept = allPhotos.filter((p) => referenced.has(p.id));
    const photos = new Map<string, Uint8Array>();
    for (const p of kept) photos.set(p.id, new Uint8Array(await p.blob.arrayBuffer()));
    return {
      data: {
        pets: pets.map(stripSyncFields) as BackupData["pets"],
        records: records.map(stripSyncFields) as BackupData["records"],
        photos: kept.map(({ id, width, height, byteSize, createdAt }) => ({ id, width, height, byteSize, createdAt })),
        settings: settings.filter((s) => !SYNC_SETTING_KEYS.includes(s.key)).map((s) => ({ key: s.key, value: s.value })),
        schedules: schedules.map(stripSyncFields) as BackupData["schedules"],
        inventory: inventory.map(stripSyncFields) as BackupData["inventory"],
        toys: toys.map(stripSyncFields) as BackupData["toys"],
      },
      photos,
      missingPhotos: referenced.size - kept.length,
    };
  },

  /** Atomic: clear and rewrite all seven tables. Restored rows are local changes the server has not seen. */
  async replaceAll(data: BackupData, photos: Map<string, Uint8Array>): Promise<void> {
    const photoRows: Photo[] = data.photos.map((meta) => {
      const bytes = photos.get(meta.id);
      if (!bytes) throw new Error(`Missing photo bytes for ${meta.id}`);
      return photoRepo.rowFromBytes(meta, bytes);
    });
    const settingRows: Setting[] = data.settings.map((s) => ({ key: s.key, value: s.value }));
    await db.transaction("rw", [db.pets, db.records, db.photos, db.settings, db.schedules, db.inventory, db.toys], async () => {
      const account = await db.settings.get(SETTING_KEYS.account);
      await Promise.all([db.pets.clear(), db.records.clear(), db.photos.clear(), db.settings.clear(), db.schedules.clear(), db.inventory.clear(), db.toys.clear()]);
      await db.pets.bulkAdd(data.pets.map((p) => ({ ...p, dirty: 1 })) as Pet[]);
      await db.records.bulkAdd(data.records.map((r) => ({ ...r, dirty: 1 })) as PetRecord[]);
      await db.photos.bulkAdd(photoRows);
      await db.settings.bulkPut(settingRows.filter((s) => !SYNC_SETTING_KEYS.includes(s.key)));
      if (account) await db.settings.put(account);
      await db.schedules.bulkAdd(data.schedules.map((s) => ({ ...s, dirty: 1 })) as Schedule[]);
      await db.inventory.bulkAdd(data.inventory.map((i) => ({ ...i, dirty: 1 })) as InventoryItem[]);
      await db.toys.bulkAdd(data.toys.map((t) => ({ ...t, dirty: 1 })) as Toy[]);
    });
  },
};
