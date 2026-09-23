import { Dexie, type EntityTable } from "dexie";
import type { Pet, PetRecord, Photo, Setting, Schedule } from "./types";

export class AppDB extends Dexie {
  settings!: EntityTable<Setting, "key">;
  pets!: EntityTable<Pet, "id">;
  records!: EntityTable<PetRecord, "id">;
  photos!: EntityTable<Photo, "id">;
  schedules!: EntityTable<Schedule, "id">;

  constructor() {
    super("pet-health");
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
  }
}

export const db = new AppDB();
export const SCHEMA_VERSION = 4;
