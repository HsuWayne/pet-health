import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { describeSync } from "@/domain/sync/statusText";
import { dayKey, timeLabel } from "@/domain/time";
import { useSyncStatus } from "@/hooks/useSyncStatus";
import { syncEngine } from "@/sync/engine";

export function SyncStatusCard() {
  const s = useSyncStatus();
  return (
    <section className="space-y-3 rounded-card bg-card p-4 shadow-card" aria-label="同步狀態">
      <h2 className="font-heading text-base">同步</h2>
      <p className="text-sm font-semibold">{describeSync(s)}</p>
      <p className="text-xs text-muted-foreground">
        {s.lastSyncedAt ? `上次同步 ${dayKey(s.lastSyncedAt)} ${timeLabel(s.lastSyncedAt)}` : "還沒有同步過"}
        {s.pendingCount > 0 && ` · 待上傳 ${s.pendingCount} 筆`}
      </p>
      {s.phase === "error" && (
        <p role="alert" className="text-sm text-destructive">同步失敗:{s.errorMessage ?? "未知錯誤"}。會在下次連線或開啟 App 時再試。</p>
      )}
      <Button variant="outline" className="h-11 w-full rounded-pill" disabled={s.phase === "syncing"} onClick={() => void syncEngine.syncNow()}>
        <RefreshCw size={16} aria-hidden="true" className={s.phase === "syncing" ? "animate-spin" : ""} />
        立即同步
      </Button>
    </section>
  );
}
