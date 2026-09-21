import { useLiveQuery } from "dexie-react-hooks";
import { petRepo } from "@/data/repos/petRepo";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import type { Pet } from "@/data/types";
import { ALL_PETS, resolveSelection } from "@/domain/pet";

export function usePets(): Pet[] | undefined {
  return useLiveQuery(() => petRepo.listActive(), []);
}

export interface CurrentPet {
  pets: Pet[];
  /** A pet id, ALL_PETS, or "" when there are no pets. */
  selection: string;
  /** null in "all" mode or when there are no pets. */
  pet: Pet | null;
  loading: boolean;
  select: (id: string) => Promise<void>;
}

export function useCurrentPet(): CurrentPet {
  const pets = usePets();
  const stored = useLiveQuery(() => settingsRepo.get<string | null>(SETTING_KEYS.currentPetId, null), []);
  const loading = pets === undefined || stored === undefined;
  const selection = loading ? "" : resolveSelection(pets, stored);
  const pet = !loading && selection && selection !== ALL_PETS ? (pets.find((p) => p.id === selection) ?? null) : null;
  return {
    pets: pets ?? [],
    selection,
    pet,
    loading,
    select: (id) => settingsRepo.set(SETTING_KEYS.currentPetId, id),
  };
}
