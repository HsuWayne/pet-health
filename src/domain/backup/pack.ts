import { type Zippable, strToU8, zipSync } from "fflate";
import { dayKey } from "@/domain/time";
import type { BackupData, BackupManifest } from "./schema";

export function backupFileName(exportedAt: string): string {
  return `pet-health-backup-${dayKey(exportedAt)}.zip`;
}

/** zip layout: manifest.json, data.json, photos/<id>.jpg (stored, not re-compressed). */
export function packBackup(data: BackupData, photos: Map<string, Uint8Array>, exportedAt: string, schemaVersion: number): Uint8Array {
  const manifest: BackupManifest = {
    app: "pet-health",
    schemaVersion,
    exportedAt,
    counts: { pets: data.pets.length, records: data.records.length, photos: photos.size, schedules: data.schedules.length, inventory: data.inventory.length, toys: data.toys.length },
  };
  const files: Zippable = {
    "manifest.json": strToU8(JSON.stringify(manifest)),
    "data.json": strToU8(JSON.stringify(data)),
  };
  for (const [id, bytes] of photos) files[`photos/${id}.jpg`] = [bytes, { level: 0 }];
  return zipSync(files);
}
