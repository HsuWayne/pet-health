import { Dexie } from "dexie";
import { db } from "@/data/db";
import type { NewRecord, PetRecord } from "@/data/types";
import { nowIso } from "@/domain/time";

function alive(r: PetRecord): boolean {
  return !r.deletedAt;
}

export const recordRepo = {
  async add(input: NewRecord): Promise<PetRecord> {
    const now = nowIso();
    const record: PetRecord = { ...input, id: crypto.randomUUID(), createdAt: now, updatedAt: now, dirty: 1 };
    await db.records.add(record);
    return record;
  },
  async update(id: string, patch: Partial<NewRecord>): Promise<void> {
    await db.records.update(id, { ...patch, updatedAt: nowIso(), dirty: 1 });
  },
  async softDelete(id: string): Promise<void> {
    const now = nowIso();
    // Release the &occurrenceKey unique index (Dexie deletes a key set to undefined),
    // otherwise the same schedule occurrence could never be recorded again.
    await db.records.update(id, { deletedAt: now, updatedAt: now, occurrenceKey: undefined, dirty: 1 });
  },
  get(id: string): Promise<PetRecord | undefined> {
    return db.records.get(id);
  },
  listBetween(petId: string | null, fromIso: string, toIso: string): Promise<PetRecord[]> {
    const q =
      petId === null
        ? db.records.where("occurredAt").between(fromIso, toIso, true, true)
        : db.records.where("[petId+occurredAt]").between([petId, fromIso], [petId, toIso], true, true);
    return q.filter(alive).toArray();
  },
  /** petIds: in all-pets mode (petId === null) keep only these pets' records. */
  listRecent(petId: string | null, limit: number, petIds?: string[]): Promise<PetRecord[]> {
    const keep = petId === null && petIds ? new Set(petIds) : null;
    const q =
      petId === null
        ? db.records.orderBy("occurredAt")
        : db.records.where("[petId+occurredAt]").between([petId, Dexie.minKey], [petId, Dexie.maxKey]);
    return q
      .reverse()
      .filter((r) => alive(r) && (keep === null || keep.has(r.petId)))
      .limit(limit)
      .toArray();
  },
  latestOfType(petId: string, type: string): Promise<PetRecord | undefined> {
    return db.records
      .where("[petId+type+occurredAt]")
      .between([petId, type, Dexie.minKey], [petId, type, Dexie.maxKey])
      .reverse()
      .filter(alive)
      .first();
  },
  /** The newest `limit` records of one type across the given pets, newest first. */
  async listOfType(petIds: string[], type: string, limit: number): Promise<PetRecord[]> {
    const lists = await Promise.all(
      petIds.map((petId) =>
        db.records
          .where("[petId+type+occurredAt]")
          .between([petId, type, Dexie.minKey], [petId, type, Dexie.maxKey])
          .reverse()
          .filter(alive)
          .limit(limit)
          .toArray(),
      ),
    );
    return lists
      .flat()
      .sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : a.occurredAt > b.occurredAt ? -1 : 0))
      .slice(0, limit);
  },
  /** Exact lookup for todo done-state; soft-deleted rows have no key, the filter is belt and braces. */
  listByOccurrenceKeys(keys: string[]): Promise<PetRecord[]> {
    if (keys.length === 0) return Promise.resolve([]);
    return db.records.where("occurrenceKey").anyOf(keys).filter(alive).toArray();
  },
};
