import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { toyRepo } from "@/data/repos/toyRepo";
import type { Pet, Toy } from "@/data/types";
import { type CleaningStatus, cleaningStatus } from "@/domain/toys/cleaning";
import { usePets } from "@/hooks/usePets";
import { useToday } from "@/hooks/useToday";

export interface ToyView {
  toy: Toy;
  status: CleaningStatus | null;
  /** The pet id it belongs to, "shared" (petId null), or "other" (its pet is archived or gone). */
  group: string;
}

/** Every toy that is not soft-deleted, list order: unarchived first, favorites first, then oldest first. Live. */
export function useToys(): { views: ToyView[]; pets: Pet[]; today: string; loading: boolean } {
  const pets = usePets();
  const toys = useLiveQuery(() => toyRepo.listActive(), []);
  const today = useToday();
  const loading = pets === undefined || toys === undefined;
  const views = useMemo(() => {
    if (!pets || !toys) return [];
    const activeIds = new Set(pets.map((p) => p.id));
    const group = (t: Toy) => (t.petId === null ? "shared" : activeIds.has(t.petId) ? t.petId : "other");
    return toys
      .map((toy) => ({ toy, status: cleaningStatus(toy, today), group: group(toy) }))
      .sort((a, b) => Number(Boolean(a.toy.archivedAt)) - Number(Boolean(b.toy.archivedAt)) || Number(b.toy.favorite) - Number(a.toy.favorite) || a.toy.createdAt.localeCompare(b.toy.createdAt));
  }, [pets, toys, today]);
  return { views, pets: pets ?? [], today, loading };
}
