import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { recordRepo } from "@/data/repos/recordRepo";
import type { PetRecord } from "@/data/types";
import { recentValues } from "@/domain/recentValues";
import { usePets } from "@/hooks/usePets";

/**
 * Distinct values of one payload field in the 50 most recent records of a type, newest first:
 * one pet's records when `petId` is given, every active pet's otherwise.
 */
export function useRecentValues(type: string, field: string, petId?: string): string[] {
  const pets = usePets();
  const petIdsKey = petId ?? (pets ?? []).map((p) => p.id).join(",");
  const records = useLiveQuery(() => (petIdsKey ? recordRepo.listOfType(petIdsKey.split(","), type, 50) : Promise.resolve([] as PetRecord[])), [petIdsKey, type]);
  return useMemo(() => recentValues(records ?? [], field), [records, field]);
}
