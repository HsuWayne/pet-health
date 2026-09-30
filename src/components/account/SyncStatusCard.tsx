import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { describeSync } from "@/domain/sync/statusText";
import { dayKey, timeLabel } from "@/domain/time";
import { useAccount } from "@/hooks/useAccount";
import { useSyncStatus } from "@/hooks/useSyncStatus";
import { syncEngine } from "@/sync/engine";

export function SyncStatusCard() {
  const s = useSyncStatus();
  const account = useAccount();
  const [busy, setBusy] = useState(false);

  async function resolve(mode: "merge" | "wipe") {
    if (account.status !== "ready") return;
    setBusy(true);
    try {
      await syncEngine.resolveHouseholdChange(mode, account.household.id);
      toast.success(mode === "merge" ? "已併入,開始上傳" : "已清空,開始重新下載");
    } catch (err) {
      console.error(err);
      toast.error("處理失敗,請再試一次");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-card bg-card p-4 shadow-card" aria-label="同步狀態">
      <h2 className="font-heading text-base">同步</h2>
      <p className="text-sm font-semibold">{describeSync(s)}</p>
      <p className="text-xs text-muted-foreground">
        {s.lastSyncedAt ? `上次同步 ${dayKey(s.lastSyncedAt)} ${timeLabel(s.lastSyncedAt)}` : "還沒有同步過"}
        {s.pendingCount > 0 && ` · 待上傳 ${s.pendingCount} 筆`}
      </p>
      {s.pendingPhotos > 0 && (
        <p className={`text-xs ${s.photoQuotaExceeded ? "text-destructive" : "text-muted-foreground"}`}>
          {s.photoQuotaExceeded ? `家庭照片空間已滿,${s.pendingPhotos} 張未上傳` : `照片 ${s.pendingPhotos} 張待上傳`}
        </p>
      )}
      {s.phase === "error" && (
        <p role="alert" className="text-sm text-destructive">同步失敗:{s.errorMessage ?? "未知錯誤"}。會在下次連線或開啟 App 時再試。</p>
      )}
      {s.phase === "householdChanged" ? (
        <>
          <p className="text-sm">這台裝置之前同步的是另一個家庭。要把本機資料併入現在的家庭,還是清空後重新下載?</p>
          <Button className="h-12 w-full rounded-pill font-semibold" disabled={busy} onClick={() => void resolve("merge")}>併入並上傳</Button>
          <Button variant="destructive" className="h-12 w-full rounded-pill font-semibold" disabled={busy} onClick={() => void resolve("wipe")}>清空並重新下載</Button>
        </>
      ) : (
        <Button variant="outline" className="h-11 w-full rounded-pill" disabled={s.phase === "syncing"} onClick={() => void syncEngine.syncNow()}>
          <RefreshCw size={16} aria-hidden="true" className={s.phase === "syncing" ? "animate-spin" : ""} />
          立即同步
        </Button>
      )}
    </section>
  );
}
