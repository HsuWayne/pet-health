import { differenceInYears } from "date-fns";
import type { InventoryItem, Pet, PetRecord, Schedule, Toy } from "@/data/types";
import { backupStatus } from "@/domain/backupStatus";
import { estimateInventory, linkedPetIds } from "@/domain/inventory/estimate";
import { daysLeftText } from "@/domain/inventory/format";
import { occurrenceKey, occurrencesOn } from "@/domain/schedule/occurrences";
import { dayKey, fromDayKey, timeKey } from "@/domain/time";
import { cleaningStatus, lastCleanedText } from "@/domain/toys/cleaning";

export const TODO_WINDOW_DAYS = 7;

export interface TodoItem {
  /** schedule: the occurrenceKey; anniversary: `anniv:<petId>:<id>:<day>`; backup: `backup:<day>`; restock: `restock:<itemId>:<day>`; toy_clean: `toy:<toyId>:<day>` */
  key: string;
  kind: "schedule" | "anniversary" | "backup" | "restock" | "toy_clean";
  petId: string | null;
  dayKey: string;
  time?: string;
  title: string;
  recordType?: string;
  scheduleId?: string;
  inventoryId?: string;
  toyId?: string;
  /** restock: how long the stock lasts; toy_clean: the last cleaning. */
  subtitle?: string;
  done: boolean;
  recordId?: string;
  /** Past day and not done. */
  overdue: boolean;
  /** Can be ticked: a schedule row on today or a past day. */
  editable: boolean;
  tone?: "warn" | "danger";
}

export interface BuildTodosInput {
  schedules: Schedule[];
  pets: Pet[];
  records: PetRecord[];
  inventory: InventoryItem[];
  /** Every toy that is not soft-deleted; archived ones are skipped here. */
  toys: Toy[];
  /** Every active schedule (any pet): a shared item's estimate must not depend on the selected pet. */
  allSchedules: Schedule[];
  /** Every unarchived pet, for the shared-row names and to ignore archived pets' schedules. */
  allPets: Pet[];
  days: string[];
  today: string;
  lastBackupAt: string | null;
}

/** The dayKeys shown on the home page: `daysBack` days before today, then today. */
export function todoWindow(todayKey: string, daysBack = TODO_WINDOW_DAYS): string[] {
  const t = fromDayKey(todayKey);
  return Array.from({ length: daysBack + 1 }, (_, i) => dayKey(new Date(t.getFullYear(), t.getMonth(), t.getDate() - daysBack + i)));
}

/** Every occurrenceKey the UI has to look up for these schedules and days. */
export function expectedKeys(schedules: Schedule[], days: string[]): string[] {
  const keys: string[] = [];
  for (const s of schedules) for (const day of days) for (const time of occurrencesOn(s, day)) keys.push(occurrenceKey(s.id, day, time));
  return keys;
}

/** True when `dateKey`'s month/day falls on `day` (Feb 29 rolls to Mar 1 in common years). */
function anniversaryFallsOn(dateKey: string, day: string): boolean {
  if (dateKey > day) return false;
  const d = fromDayKey(dateKey);
  const year = fromDayKey(day).getFullYear();
  return dayKey(new Date(year, d.getMonth(), d.getDate())) === day;
}

function anniversaryRows(pet: Pet, day: string): TodoItem[] {
  const rows: TodoItem[] = [];
  const row = (id: string, title: string): TodoItem => ({ key: `anniv:${pet.id}:${id}:${day}`, kind: "anniversary", petId: pet.id, dayKey: day, title, done: false, overdue: false, editable: false });
  if (pet.birthday && anniversaryFallsOn(pet.birthday, day)) {
    const years = differenceInYears(fromDayKey(day), fromDayKey(pet.birthday));
    if (years >= 1) rows.push(row("birthday", `${pet.name} ${years} 歲生日`));
  }
  if (pet.homecomingDate && anniversaryFallsOn(pet.homecomingDate, day)) {
    const years = differenceInYears(fromDayKey(day), fromDayKey(pet.homecomingDate));
    if (years >= 1) rows.push(row("homecoming", `${pet.name} 到家 ${years} 週年`));
  }
  for (const a of pet.anniversaries) if (a.remind && anniversaryFallsOn(a.date, day)) rows.push(row(a.id, `${pet.name}:${a.name}`));
  return rows;
}

const KIND_RANK: Record<TodoItem["kind"], number> = { anniversary: 0, backup: 1, restock: 2, toy_clean: 3, schedule: 4 };

/** "該買了" rows for today, soonest run-out first: an item whose pets are in scope and whose estimate says buy. */
function restockRows(input: BuildTodosInput, petIndex: Map<string, number>): TodoItem[] {
  const { inventory, allSchedules, allPets, today } = input;
  const activePetIds = new Set(allPets.map((p) => p.id));
  const schedules = allSchedules.filter((s) => activePetIds.has(s.petId));
  const rows: { daysLeft: number; petRank: number; item: TodoItem }[] = [];
  for (const it of inventory) {
    const estimate = estimateInventory(it, schedules, today);
    if (!estimate?.needsRestock) continue;
    const petIds = linkedPetIds(it, schedules);
    if (!petIds.some((id) => petIndex.has(id))) continue;
    const shared = petIds.length > 1;
    const names = petIds.map((id) => allPets.find((p) => p.id === id)?.name ?? "");
    rows.push({
      daysLeft: estimate.daysLeft,
      petRank: shared ? -1 : (petIndex.get(petIds[0]) ?? -1),
      item: {
        key: `restock:${it.id}:${today}`,
        kind: "restock",
        petId: shared ? null : petIds[0],
        dayKey: today,
        title: shared ? `該買 ${it.name} 了(${names.join("、")}共用)` : `該買 ${it.name} 了`,
        inventoryId: it.id,
        subtitle: daysLeftText(estimate),
        done: false,
        overdue: false,
        editable: true,
      },
    });
  }
  return rows.sort((a, b) => a.daysLeft - b.daysLeft || a.petRank - b.petRank).map((r) => r.item);
}

/** "該洗了" rows for today, most overdue first: a toy with a due cleaning whose pet is in scope (a shared toy always is). */
function toyCleanRows(input: BuildTodosInput, petIndex: Map<string, number>): TodoItem[] {
  const { toys, today } = input;
  const rows: { daysUntilDue: number; petRank: number; item: TodoItem }[] = [];
  for (const toy of toys) {
    const status = cleaningStatus(toy, today);
    if (!status?.needsClean) continue;
    if (toy.petId !== null && !petIndex.has(toy.petId)) continue;
    rows.push({
      daysUntilDue: status.daysUntilDue,
      petRank: toy.petId === null ? -1 : (petIndex.get(toy.petId) ?? -1),
      item: {
        key: `toy:${toy.id}:${today}`,
        kind: "toy_clean",
        petId: toy.petId,
        dayKey: today,
        title: `該洗 ${toy.name} 了`,
        toyId: toy.id,
        subtitle: lastCleanedText(status),
        done: false,
        overdue: false,
        editable: true,
        ...(status.daysUntilDue < 0 ? { tone: "warn" as const } : {}),
      },
    });
  }
  return rows.sort((a, b) => a.daysUntilDue - b.daysUntilDue || a.petRank - b.petRank).map((r) => r.item);
}

export function buildTodos(input: BuildTodosInput): TodoItem[] {
  const { schedules, pets, records, days, today, lastBackupAt } = input;
  const petIndex = new Map(pets.map((p, i) => [p.id, i]));
  const recordByKey = new Map<string, PetRecord>();
  for (const r of records) if (r.occurrenceKey) recordByKey.set(r.occurrenceKey, r);

  const items: TodoItem[] = [];
  for (const day of days) {
    const past = day < today;
    const future = day > today;
    for (const pet of pets) items.push(...anniversaryRows(pet, day));
    if (day === today) {
      const status = backupStatus(lastBackupAt, true, fromDayKey(today));
      if (status.level !== "ok") {
        items.push({ key: `backup:${day}`, kind: "backup", petId: null, dayKey: day, title: status.message, done: false, overdue: false, editable: false, tone: status.level });
      }
      items.push(...restockRows(input, petIndex));
      items.push(...toyCleanRows(input, petIndex));
    }
    for (const s of schedules) {
      if (!petIndex.has(s.petId)) continue;
      for (const time of occurrencesOn(s, day)) {
        const key = occurrenceKey(s.id, day, time);
        const record = recordByKey.get(key);
        items.push({
          key,
          kind: "schedule",
          petId: s.petId,
          dayKey: day,
          time,
          title: s.title,
          recordType: s.recordType,
          scheduleId: s.id,
          done: record !== undefined,
          recordId: record?.id,
          overdue: past && record === undefined,
          editable: !future,
        });
      }
    }
  }

  // Array.prototype.sort is stable: rows that tie keep insertion order
  // (anniversaries: birthday, homecoming, custom; schedules: repo order; restock: days left; toy_clean: most overdue first).
  return items.sort(
    (a, b) =>
      a.dayKey.localeCompare(b.dayKey) ||
      KIND_RANK[a.kind] - KIND_RANK[b.kind] ||
      (a.time ?? "").localeCompare(b.time ?? "") ||
      (a.kind === "restock" || a.kind === "toy_clean" ? 0 : (petIndex.get(a.petId ?? "") ?? -1) - (petIndex.get(b.petId ?? "") ?? -1)),
  );
}

/** "YYYY-MM-DD HH:mm" of a schedule row: sorts as text in time order. */
function dueKey(item: TodoItem): string {
  return `${item.dayKey} ${item.time ?? "00:00"}`;
}

/** Unticked schedule rows whose time has come (a past day, or today up to `now`): what the icon badge shows. */
export function dueScheduleCount(items: TodoItem[], now: Date): number {
  const nowKey = `${dayKey(now)} ${timeKey(now)}`;
  return items.filter((i) => i.kind === "schedule" && !i.done && dueKey(i) <= nowKey).length;
}

/** The next moment an unticked schedule row comes due after `now`, or null: the badge re-counts then. */
export function nextDueAt(items: TodoItem[], now: Date): Date | null {
  const nowKey = `${dayKey(now)} ${timeKey(now)}`;
  let next: string | null = null;
  for (const i of items) {
    if (i.kind !== "schedule" || i.done) continue;
    const key = dueKey(i);
    if (key > nowKey && (next === null || key < next)) next = key;
  }
  if (next === null) return null;
  const [day, time] = next.split(" ");
  const d = fromDayKey(day);
  const [h, m] = time.split(":").map(Number);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m);
}
