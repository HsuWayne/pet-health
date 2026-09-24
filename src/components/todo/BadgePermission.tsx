import { BellRing, Check } from "lucide-react";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getBadgePermission, requestBadgePermission, subscribeBadgePermission } from "@/platform/badge";

const serverPermission = () => "unsupported" as const;

/** The switch for the home-screen badge: iOS draws it only once notification permission is granted. */
export function BadgePermission() {
  const permission = useSyncExternalStore(subscribeBadgePermission, getBadgePermission, serverPermission);

  async function request() {
    const state = await requestBadgePermission();
    if (state === "granted") toast.success("已開啟角標");
    else if (state === "denied") toast.error("已拒絕通知,角標不會顯示");
  }

  if (permission === "unsupported") {
    return <p className="text-sm text-muted-foreground">這個瀏覽器不支援角標。iPhone 請先「加入主畫面」,再從主畫面開啟 App。</p>;
  }
  if (permission === "granted") {
    return (
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Check size={18} aria-hidden="true" className="text-primary" />
        已開啟
      </p>
    );
  }
  if (permission === "denied") {
    return <p className="text-sm text-destructive">已拒絕通知。到 設定 → 通知 → 寵物健康記錄 允許通知後,角標才會顯示。</p>;
  }
  return (
    <Button className="h-12 w-full rounded-pill text-base font-semibold" onClick={() => void request()}>
      <BellRing size={18} aria-hidden="true" />
      允許顯示角標
    </Button>
  );
}
