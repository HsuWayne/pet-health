import type { Table } from "dexie";
import { db } from "@/data/db";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import type { Dirty } from "@/data/types";
import { stripSyncFields } from "@/domain/sync/fields";
import { decideApply } from "@/domain/sync/merge";
import { SYNC_TABLES, type ServerRow, type SyncRow, type SyncTable } from "@/domain/sync/types";

interface SyncableRow {
  id: string;
  updatedAt: string;
  deletedAt?: string;
  dirty: Dirty;
  rev?: number;
}

function table(name: SyncTable): Table<SyncableRow, string> {
  return db.table(name) as Table<SyncableRow, string>;
}

const SYNC_STORES = [db.pets, db.records, db.schedules, db.inventory, db.toys];

export const syncRepo = {
  async countDirty(): Promise<number> {
    const counts = await Promise.all(SYNC_TABLES.map((t) => table(t).where("dirty").equals(1).count()));
    return counts.reduce((a, b) => a + b, 0);
  },

  /** Up to `limit` dirty rows, tables in SYNC_TABLES order; `data` is the row without dirty/rev. */
  async collectDirty(limit: number): Promise<SyncRow[]> {
    const out: SyncRow[] = [];
    for (const t of SYNC_TABLES) {
      if (out.length >= limit) break;
      const rows = await table(t).where("dirty").equals(1).limit(limit - out.length).toArray();
      for (const r of rows) {
        const row: SyncRow = { table: t, id: r.id, updatedAt: r.updatedAt, data: stripSyncFields(r) as Record<string, unknown> };
        if (r.deletedAt) row.deletedAt = r.deletedAt;
        out.push(row);
      }
    }
    return out;
  },

  /** Only a row whose updatedAt still matches what was sent becomes clean; an in-flight edit stays dirty. */
  async markClean(rows: { table: SyncTable; id: string; rev: number; updatedAt: string }[]): Promise<void> {
    await db.transaction("rw", SYNC_STORES, async () => {
      for (const r of rows) {
        const current = await table(r.table).get(r.id);
        if (current && current.updatedAt === r.updatedAt) await table(r.table).update(r.id, { dirty: 0, rev: r.rev });
      }
    });
  },

  /** One transaction per page; the cursor moves only after every row of the page is in. */
  async applyPulled(rows: ServerRow[], cursor: number | null): Promise<void> {
    await db.transaction("rw", [...SYNC_STORES, db.settings], async () => {
      for (const r of rows) {
        const tbl = table(r.table);
        const local = await tbl.get(r.id);
        if (decideApply(local, r) === "keepLocal") continue;
        // Two devices ticked the same todo offline: the server's record wins, the local twin goes.
        const key = r.table === "records" && !r.deletedAt ? r.data.occurrenceKey : undefined;
        if (typeof key === "string") {
          const other = await db.records.where("occurrenceKey").equals(key).first();
          if (other && other.id !== r.id) await db.records.delete(other.id);
        }
        await tbl.put({ ...(r.data as Omit<SyncableRow, "dirty" | "rev">), id: r.id, dirty: 0, rev: r.rev });
      }
      if (cursor !== null) await db.settings.put({ key: SETTING_KEYS.syncCursor, value: cursor });
    });
  },

  async deleteLocal(name: SyncTable, id: string): Promise<void> {
    await table(name).delete(id);
  },

  /** Entering a household: everything local, photos included, is new to that household. */
  async markAllDirty(): Promise<void> {
    await db.transaction("rw", [...SYNC_STORES, db.photos, db.settings], async () => {
      for (const t of SYNC_TABLES) await table(t).toCollection().modify({ dirty: 1 });
      await db.photos.toCollection().modify({ dirty: 1 });
      await db.settings.put({ key: SETTING_KEYS.syncCursor, value: 0 });
    });
  },

  /** Everything goes except the account cache (the user stays signed in); syncHouseholdId goes too, a wiped device holds no household's data. */
  async wipeLocal(): Promise<void> {
    await db.transaction("rw", [db.pets, db.records, db.photos, db.schedules, db.inventory, db.toys, db.settings], async () => {
      const account = await db.settings.get(SETTING_KEYS.account);
      await Promise.all([db.pets.clear(), db.records.clear(), db.photos.clear(), db.schedules.clear(), db.inventory.clear(), db.toys.clear(), db.settings.clear()]);
      if (account) await db.settings.put(account);
    });
  },

  getCursor(): Promise<number> {
    return settingsRepo.get<number>(SETTING_KEYS.syncCursor, 0);
  },

  /** The household this device's local data was last synced with. */
  getSyncHouseholdId(): Promise<string | null> {
    return settingsRepo.get<string | null>(SETTING_KEYS.syncHouseholdId, null);
  },

  setSyncHouseholdId(id: string): Promise<void> {
    return settingsRepo.set(SETTING_KEYS.syncHouseholdId, id);
  },
};
