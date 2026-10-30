import { Dexie, type EntityTable } from "dexie";
import type { InventoryItem, Pet, PetRecord, Photo, Setting, Schedule, Toy } from "./types";

export class AppDB extends Dexie {
  settings!: EntityTable<Setting, "key">;
  pets!: EntityTable<Pet, "id">;
  records!: EntityTable<PetRecord, "id">;
  photos!: EntityTable<Photo, "id">;
  schedules!: EntityTable<Schedule, "id">;
  inventory!: EntityTable<InventoryItem, "id">;
  toys!: EntityTable<Toy, "id">;

  constructor(name = "pet-health") {
    super(name);
    this.version(1).stores({
      settings: "key",
    });
    // M1: pets, records, photos. Indexes per spec 6.2; occurrenceKey is unique
    // (rows without the property are simply not indexed).
    this.version(2).stores({
      settings: "key",
      pets: "id, archivedAt, updatedAt",
      records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey",
      photos: "id",
    });
    // M1 polish: pets.photoFocus (no index change).
    this.version(3).stores({
      settings: "key",
      pets: "id, archivedAt, updatedAt",
      records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey",
      photos: "id",
    });
    // M2: schedules. `active` is a boolean and cannot be an IndexedDB key; filter it in JS.
    this.version(4).stores({
      settings: "key",
      pets: "id, archivedAt, updatedAt",
      records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey",
      photos: "id",
      schedules: "id, petId, updatedAt",
    });
    // M3: dirty/rev per row for sync. dirty is 0|1 (numbers index fine; booleans do not).
    this.version(5)
      .stores({
        settings: "key",
        pets: "id, archivedAt, updatedAt, dirty",
        records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey, dirty",
        photos: "id",
        schedules: "id, petId, updatedAt, dirty",
      })
      .upgrade(async (tx) => {
        // Everything that exists before sync is a local change the server has never seen.
        for (const name of ["pets", "records", "schedules"]) await tx.table(name).toCollection().modify({ dirty: 1 });
      });
    // M3-B: photos.dirty drives blob upload. photos is still not a sync table (no rev); a photo
    // that exists before this version is one the server has never seen.
    this.version(6)
      .stores({
        settings: "key",
        pets: "id, archivedAt, updatedAt, dirty",
        records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey, dirty",
        photos: "id, dirty",
        schedules: "id, petId, updatedAt, dirty",
      })
      .upgrade(async (tx) => {
        await tx.table("photos").toCollection().modify({ dirty: 1 });
      });
    // M5: inventory. links is an array (no index); the list is read whole.
    this.version(7).stores({
      settings: "key",
      pets: "id, archivedAt, updatedAt, dirty",
      records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey, dirty",
      photos: "id, dirty",
      schedules: "id, petId, updatedAt, dirty",
      inventory: "id, updatedAt, dirty",
    });
    // M5: toys. cleanings is an array (no index); the list is read whole.
    this.version(8).stores({
      settings: "key",
      pets: "id, archivedAt, updatedAt, dirty",
      records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey, dirty",
      photos: "id, dirty",
      schedules: "id, petId, updatedAt, dirty",
      inventory: "id, updatedAt, dirty",
      toys: "id, updatedAt, dirty",
    });
  }
}

export const db = new AppDB();
export const SCHEMA_VERSION = 8;
