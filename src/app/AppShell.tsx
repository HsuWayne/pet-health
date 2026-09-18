import { Outlet } from "react-router";
import { BottomNav } from "./BottomNav";

export function AppShell() {
  return (
    <div className="min-h-dvh pb-[calc(56px+env(safe-area-inset-bottom)+16px)]">
      <Outlet />
      <BottomNav />
    </div>
  );
}
