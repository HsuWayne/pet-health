import { useEffect } from "react";
import { Outlet } from "react-router";
import { RecordSheetProvider } from "@/components/record/RecordSheetProvider";
import { TodoBadge } from "@/components/todo/TodoBadge";
import { Toaster } from "@/components/ui/sonner";
import { photoRepo } from "@/data/repos/photoRepo";
import { BottomNav } from "./BottomNav";
import { InstallHint } from "./InstallHint";
import { UpdatePrompt } from "./UpdatePrompt";

export function AppShell() {
  // Photos left behind by a killed app (picked but never saved) are cleaned once per launch.
  useEffect(() => {
    void photoRepo.sweepOrphans().catch((err: unknown) => console.error(err));
  }, []);
  return (
    <RecordSheetProvider>
      <div className="min-h-dvh pb-[calc(56px+env(safe-area-inset-bottom)+16px)]">
        <TodoBadge />
        <InstallHint />
        <Outlet />
        <BottomNav />
        <UpdatePrompt />
        <Toaster position="top-center" />
      </div>
    </RecordSheetProvider>
  );
}
