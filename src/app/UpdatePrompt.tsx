import { useRegisterSW } from "virtual:pwa-register/react";
import { Button } from "@/components/ui/button";

export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[calc(56px+env(safe-area-inset-bottom)+12px)] z-30 flex items-center gap-3 rounded-card bg-card p-4 shadow-card"
    >
      <p className="flex-1 text-sm">有新版本可用。建議先完成正在輸入的紀錄再更新;選「稍後」的話,下次完全關閉 App 後會自動更新。</p>
      <Button variant="ghost" className="h-11" onClick={() => setNeedRefresh(false)}>
        稍後
      </Button>
      <Button className="h-11 rounded-pill px-5 font-semibold" onClick={() => updateServiceWorker(true)}>
        更新
      </Button>
    </div>
  );
}
