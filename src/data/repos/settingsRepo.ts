import { db } from "@/data/db";

export const SETTING_KEYS = {
  currentPetId: "currentPetId",
  quickRecordTypes: "quickRecordTypes",
  lastBackupAt: "lastBackupAt",
  installHintDismissed: "installHintDismissed",
} as const;

export const settingsRepo = {
  async get<T>(key: string, fallback: T): Promise<T> {
    const row = await db.settings.get(key);
    return row === undefined ? fallback : (row.value as T);
  },
  async set(key: string, value: unknown): Promise<void> {
    await db.settings.put({ key, value });
  },
  async remove(key: string): Promise<void> {
    await db.settings.delete(key);
  },
};
