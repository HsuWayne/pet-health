import { useEffect } from "react";
import { Outlet } from "react-router";
import { accountStore } from "@/sync/account";
import { syncEngine } from "@/sync/engine";

/** Router root: keeps the account state fresh and runs the sync engine while a household is ready. */
export function SyncBoot() {
  useEffect(() => {
    const cleanupAccount = accountStore.init();
    let runningFor: string | undefined; // household id the engine was started for
    const unsubscribe = accountStore.subscribe(() => {
      const account = accountStore.get();
      const next = account.status === "ready" ? account.household.id : undefined;
      if (next === runningFor) return;
      if (runningFor !== undefined) syncEngine.stop();
      if (next !== undefined) syncEngine.start(next);
      runningFor = next;
    });
    return () => {
      unsubscribe();
      syncEngine.stop();
      cleanupAccount();
    };
  }, []);
  return <Outlet />;
}
