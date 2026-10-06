import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { inventoryRepo } from "@/data/repos/inventoryRepo";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import type { InventoryItem, Pet, Schedule } from "@/data/types";
import { type InventoryEstimate, estimateInventory, linkedPetIds } from "@/domain/inventory/estimate";
import { scheduleTitles } from "@/domain/inventory/format";
import { usePets } from "@/hooks/usePets";
import { useToday } from "@/hooks/useToday";

export interface InventoryView {
  item: InventoryItem;
  estimate: InventoryEstimate | null;
  /** Distinct pets of the linked schedules, link order. */
  petIds: string[];
  /** One per link: the schedule title, "(已停用)" or "(已刪除)" appended. */
  titles: string[];
}

/** Every alive inventory item with its estimate; schedules of archived pets do not count. Live. */
export function useInventory(): { views: InventoryView[]; pets: Pet[]; schedules: Schedule[]; today: string; loading: boolean } {
  const pets = usePets();
  const items = useLiveQuery(() => inventoryRepo.listActive(), []);
  const schedules = useLiveQuery(() => scheduleRepo.listAll(null), []);
  const today = useToday();
  const loading = pets === undefined || items === undefined || schedules === undefined;
  const views = useMemo(() => {
    if (!pets || !items || !schedules) return [];
    const activeIds = new Set(pets.map((p) => p.id));
    const usable = schedules.filter((s) => activeIds.has(s.petId));
    return items.map((item) => ({ item, estimate: estimateInventory(item, usable, today), petIds: linkedPetIds(item, usable), titles: scheduleTitles(item, schedules) }));
  }, [pets, items, schedules, today]);
  return { views, pets: pets ?? [], schedules: schedules ?? [], today, loading };
}
