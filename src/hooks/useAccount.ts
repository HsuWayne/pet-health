import { useSyncExternalStore } from "react";
import { accountStore, type AccountState } from "@/sync/account";

export function useAccount(): AccountState {
  return useSyncExternalStore(accountStore.subscribe, accountStore.get, accountStore.get);
}
