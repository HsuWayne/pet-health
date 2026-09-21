import { Outlet } from "react-router";
import { RecordSheetProvider } from "@/components/record/RecordSheetProvider";
import { Toaster } from "@/components/ui/sonner";
import { BottomNav } from "./BottomNav";
import { InstallHint } from "./InstallHint";
import { UpdatePrompt } from "./UpdatePrompt";

export function AppShell() {
  return (
    <RecordSheetProvider>
      <div className="min-h-dvh pb-[calc(56px+env(safe-area-inset-bottom)+16px)]">
        <InstallHint />
        <Outlet />
        <BottomNav />
        <UpdatePrompt />
        <Toaster position="top-center" />
      </div>
    </RecordSheetProvider>
  );
}
