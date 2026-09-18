import { Dexie, type EntityTable } from "dexie";
import type { Setting } from "./types";

export class AppDB extends Dexie {
  settings!: EntityTable<Setting, "key">;

  constructor() {
    super("pet-health");
    this.version(1).stores({
      settings: "key",
    });
  }
}

export const db = new AppDB();
