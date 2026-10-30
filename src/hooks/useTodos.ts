import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { inventoryRepo } from "@/data/repos/inventoryRepo";
import { recordRepo } from "@/data/repos/recordRepo";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { toyRepo } from "@/data/repos/toyRepo";
import type { InventoryItem, Pet, Schedule, Toy } from "@/data/types";
import { ALL_PETS } from "@/domain/pet";
import { type TodoItem, buildTodos, expectedKeys } from "@/domain/todo/buildTodos";
import { usePets } from "@/hooks/usePets";
import { useToday } from "@/hooks/useToday";

export interface Todos {
  items: TodoItem[];
  /** Active schedules in scope, for the tick handler. */
  schedules: Schedule[];
  /** Active pets in scope, for names. */
  pets: Pet[];
  /** Every unarchived pet (a shared restock row may name a pet outside the scope). */
  allPets: Pet[];
  inventory: InventoryItem[];
  toys: Toy[];
  /** Every active schedule, for inventory estimates. */
  allSchedules: Schedule[];
  loading: boolean;
}

/**
 * Todo rows for the given local days. selection: a pet id, ALL_PETS, or "" (no pets yet).
 * Everything is a live query, so a tick elsewhere updates every list and the badge.
 */
export function useTodos(days: string[], selection: string): Todos {
  const pets = usePets();
  const petQuery = selection === ALL_PETS ? null : selection;
  const schedules = useLiveQuery(() => (selection ? scheduleRepo.listActive(petQuery) : Promise.resolve([] as Schedule[])), [selection]);
  // Arrays are compared by identity; join them so callers can pass a fresh array each render.
  const daysKey = days.join(",");
  const keysKey = useMemo(() => (schedules ? expectedKeys(schedules, daysKey.split(",")).join("|") : ""), [schedules, daysKey]);
  const records = useLiveQuery(() => recordRepo.listByOccurrenceKeys(keysKey ? keysKey.split("|") : []), [keysKey]);
  const lastBackupAt = useLiveQuery(() => settingsRepo.get<string | null>(SETTING_KEYS.lastBackupAt, null), []);
  const inventory = useLiveQuery(() => inventoryRepo.listActive(), []);
  const toys = useLiveQuery(() => toyRepo.listActive(), []);
  const allSchedules = useLiveQuery(() => scheduleRepo.listActive(null), []);
  const today = useToday();
  const scopedPets = useMemo(() => (pets ?? []).filter((p) => petQuery === null || p.id === petQuery), [pets, petQuery]);
  const loading = pets === undefined || schedules === undefined || records === undefined || lastBackupAt === undefined || inventory === undefined || toys === undefined || allSchedules === undefined;
  const items = useMemo(() => {
    if (!pets || !schedules || !records || lastBackupAt === undefined || !inventory || !toys || !allSchedules) return [];
    return buildTodos({ schedules, pets: scopedPets, allPets: pets, records, inventory, toys, allSchedules, days: daysKey.split(","), today, lastBackupAt });
  }, [pets, schedules, scopedPets, records, inventory, toys, allSchedules, daysKey, today, lastBackupAt]);
  return { items, schedules: schedules ?? [], pets: scopedPets, allPets: pets ?? [], inventory: inventory ?? [], toys: toys ?? [], allSchedules: allSchedules ?? [], loading };
}
