import { db } from "@/data/db";

export const SETTING_KEYS = {
  currentPetId: "currentPetId",
  quickRecordTypes: "quickRecordTypes",
  lastBackupAt: "lastBackupAt",
  installHintDismissed: "installHintDismissed",
  syncCursor: "syncCursor",
  account: "account",
  lastSyncedAt: "lastSyncedAt",
  syncHouseholdId: "syncHouseholdId",
  reportDefaultRangeDays: "reportDefaultRangeDays",
} as const;

/** Device-level sync state; never part of a backup. */
export const SYNC_SETTING_KEYS: string[] = [SETTING_KEYS.syncCursor, SETTING_KEYS.account, SETTING_KEYS.lastSyncedAt, SETTING_KEYS.syncHouseholdId];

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
