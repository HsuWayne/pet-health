import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { recordRepo } from "@/data/repos/recordRepo";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import type { Pet, Schedule } from "@/data/types";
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
  const today = useToday();
  const scopedPets = useMemo(() => (pets ?? []).filter((p) => petQuery === null || p.id === petQuery), [pets, petQuery]);
  const loading = pets === undefined || schedules === undefined || records === undefined || lastBackupAt === undefined;
  const items = useMemo(() => {
    if (!pets || !schedules || !records || lastBackupAt === undefined) return [];
    return buildTodos({ schedules, pets: scopedPets, records, days: daysKey.split(","), today, lastBackupAt });
  }, [pets, schedules, scopedPets, records, daysKey, today, lastBackupAt]);
  return { items, schedules: schedules ?? [], pets: scopedPets, loading };
}
