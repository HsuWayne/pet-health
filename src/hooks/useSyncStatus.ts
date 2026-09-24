import { useSyncExternalStore } from "react";
import { syncEngine, type SyncStatus } from "@/sync/engine";

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(syncEngine.subscribe, syncEngine.getStatus, syncEngine.getStatus);
}
