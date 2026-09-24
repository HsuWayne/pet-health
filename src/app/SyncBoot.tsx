import { useEffect } from "react";
import { Outlet } from "react-router";
import { accountStore } from "@/sync/account";
import { syncEngine } from "@/sync/engine";

/** Router root: keeps the account state fresh and runs the sync engine while a household is ready. */
export function SyncBoot() {
  useEffect(() => {
    const cleanupAccount = accountStore.init();
    let wasReady = false;
    const unsubscribe = accountStore.subscribe(() => {
      const ready = accountStore.get().status === "ready";
      if (ready && !wasReady) syncEngine.start();
      if (!ready && wasReady) syncEngine.stop();
      wasReady = ready;
    });
    return () => {
      unsubscribe();
      syncEngine.stop();
      cleanupAccount();
    };
  }, []);
  return <Outlet />;
}
