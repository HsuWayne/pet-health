import type { ExpenseCategory } from "@/domain/expense/categories";

/** 1 = changed locally since the last successful push. rev = the server's revision of this row. */
export type Dirty = 0 | 1;

export interface Setting {
  key: string;
  value: unknown;
}

export type Species = "dog" | "cat";
export type Sex = "male" | "female" | "unknown";

export interface PetChip {
  number: string;
  brand?: string;
  registeredAt?: string; // YYYY-MM-DD
  registeredBy?: string;
}

export interface ChipHistoryEntry {
  date: string; // YYYY-MM-DD
  event: string;
  note?: string;
}

export interface MotherInfo {
  chipNumber?: string;
  breed?: string;
  birthYear?: number;
  litterNo?: number;
}

export interface Anniversary {
  id: string;
  name: string;
  icon: string; // lucide icon name, e.g. "Cake"
  date: string; // YYYY-MM-DD
  remind: boolean;
}

/** Which point of the photo sits in the middle of the avatar circle, and how far it is zoomed in. */
export interface PhotoFocus {
  x: number; // 0..1, 0.5 = centred
  y: number; // 0..1, 0.5 = centred
  scale: number; // 1..4
}

export interface Pet {
  id: string;
  name: string;
  species: Species;
  photoId?: string;
  photoFocus?: PhotoFocus;
  birthday?: string; // YYYY-MM-DD
  homecomingDate?: string; // YYYY-MM-DD
  sex: Sex;
  breed?: string;
  neutered?: boolean;
  chip?: PetChip;
  chipHistory: ChipHistoryEntry[];
  mother?: MotherInfo;
  anniversaries: Anniversary[];
  // bodyViews (per-view photos + hot zones) is M5; add it here with a new Dexie version then.
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  dirty: Dirty;
  rev?: number;
}

export type NewPet = Omit<Pet, "id" | "createdAt" | "updatedAt" | "deletedAt" | "dirty" | "rev">;

export type RecordSource = "manual" | "todo" | "import";

export interface PetRecord {
  id: string;
  petId: string;
  type: string;
  occurredAt: string;
  endedAt?: string;
  note?: string;
  photoIds: string[];
  payload: Record<string, unknown>;
  source: RecordSource;
  scheduleId?: string;
  occurrenceKey?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  dirty: Dirty;
  rev?: number;
}

export type NewRecord = Omit<PetRecord, "id" | "createdAt" | "updatedAt" | "deletedAt" | "dirty" | "rev">;

export interface Photo {
  id: string;
  blob: Blob;
  width: number;
  height: number;
  byteSize: number;
  createdAt: string;
  /** 1 = not yet uploaded to the household's server storage (M3-B). Local only, never in a backup. */
  dirty: Dirty;
}

/** 0 = Sunday … 6 = Saturday (JS Date.getDay convention). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Times are "HH:mm" (24h, zero padded); dates are YYYY-MM-DD. */
export type ScheduleRule =
  | { kind: "daily"; times: string[] }
  | { kind: "weekly"; weekdays: Weekday[]; time: string }
  | { kind: "monthly"; dayOfMonth: number; time: string; everyMonths?: number } // clamps to the last day of shorter months; everyMonths (2-24, omitted = every month) counts from the first occurrence on/after startDate
  | { kind: "interval"; everyDays: number; time: string } // counted from startDate
  | { kind: "once"; date: string; time: string };

export interface Schedule {
  id: string;
  petId: string;
  recordType: string;
  title: string;
  rule: ScheduleRule;
  alertMinutesBefore: number; // minutes before the event the calendar alarm fires; 0 = at the event time
  payloadTemplate?: Record<string, unknown>; // overlaid on the type's defaultPayload when a todo is ticked
  active: boolean;
  startDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD, inclusive
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  dirty: Dirty;
  rev?: number;
}

export type NewSchedule = Omit<Schedule, "id" | "createdAt" | "updatedAt" | "deletedAt" | "dirty" | "rev">;

export const INVENTORY_UNITS = ["g", "ml", "顆", "包", "片"] as const;
export type InventoryUnit = (typeof INVENTORY_UNITS)[number];

/** One schedule that consumes the item; its pet is the schedule's pet. */
export interface InventoryLink {
  scheduleId: string;
  qtyPerEvent: number; // > 0, used per occurrence of that schedule
}

/**
 * Something a schedule uses up (kibble, a medication, litter). The remaining quantity is estimated
 * from the linked schedules' daily occurrences, counted down from stockAt (src/domain/inventory/).
 */
export interface InventoryItem {
  id: string;
  name: string;
  unit: InventoryUnit;
  packageSize: number; // > 0, one package in `unit`
  links: InventoryLink[]; // >= 1, distinct scheduleIds
  stockQty: number; // >= 0, the quantity on hand at stockAt
  stockAt: string; // YYYY-MM-DD the estimate counts down from (create, restock, correction)
  leadDays: number; // 0-60, days before run-out to show "buy"
  expenseCategory: ExpenseCategory; // category of the expense a restock creates
  lastPurchasedAt?: string; // YYYY-MM-DD
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  dirty: Dirty;
  rev?: number;
}

export type NewInventoryItem = Omit<InventoryItem, "id" | "createdAt" | "updatedAt" | "deletedAt" | "dirty" | "rev">;

export const TOY_CATEGORIES = ["chew", "ball", "rope", "plush", "puzzle", "other"] as const;
export type ToyCategory = (typeof TOY_CATEGORIES)[number];
export const TOY_CATEGORY_LABEL: Record<ToyCategory, string> = { chew: "咬咬", ball: "球類", rope: "繩結", plush: "絨毛", puzzle: "益智", other: "其他" };

/**
 * A toy in the household's box. Cleaning history lives here (no record type): a toy may be shared
 * by every pet, and a record always belongs to one pet. Due dates are computed in src/domain/toys/.
 */
export interface Toy {
  id: string;
  name: string; // 1-40 chars
  category: ToyCategory;
  /** The pet it belongs to; null = shared by the household (stored as null, not omitted). */
  petId: string | null;
  photoId?: string;
  favorite: boolean;
  /** 1-365; absent = no cleaning reminder. */
  cleaningIntervalDays?: number;
  /** Cleaning days (YYYY-MM-DD), newest first, distinct, at most 50. cleanings[0] is the last cleaning. */
  cleanings: string[];
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  dirty: Dirty;
  rev?: number;
}

export type NewToy = Omit<Toy, "id" | "createdAt" | "updatedAt" | "deletedAt" | "dirty" | "rev">;
