import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { recordRepo } from "@/data/repos/recordRepo";
import type { PetRecord } from "@/data/types";
import { friendNames } from "@/domain/friendNames";
import { usePets } from "@/hooks/usePets";

/** Names used in the 50 most recent friend records of the active pets, newest first. */
export function useFriendNames(): string[] {
  const pets = usePets();
  const petIdsKey = (pets ?? []).map((p) => p.id).join(",");
  const records = useLiveQuery(() => (petIdsKey ? recordRepo.listOfType(petIdsKey.split(","), "friend", 50) : Promise.resolve([] as PetRecord[])), [petIdsKey]);
  return useMemo(() => friendNames(records ?? []), [records]);
}
