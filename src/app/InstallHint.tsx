import { Share, SquarePlus } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { isIos, isStandalone } from "@/platform/standalone";

export function InstallHint() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!isIos() || isStandalone()) return;
    let cancelled = false;
    settingsRepo.get(SETTING_KEYS.installHintDismissed, false).then((dismissed) => {
      if (!cancelled && !dismissed) setVisible(true);
    }).catch(() => {
      if (!cancelled) setVisible(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!visible) return null;

  async function dismiss() {
    await settingsRepo.set(SETTING_KEYS.installHintDismissed, true);
    setVisible(false);
  }

  return (
    <div className="mx-4 mt-3 rounded-card border border-border bg-primary-soft p-4">
      <p className="font-heading text-base">把 App 加到主畫面</p>
      <ol className="mt-2 space-y-1 text-sm text-foreground">
        <li className="flex items-center gap-2">
          <Share size={18} aria-hidden="true" /> 1. 點 Safari 下方的「分享」
        </li>
        <li className="flex items-center gap-2">
          <SquarePlus size={18} aria-hidden="true" /> 2. 選「加入主畫面」
        </li>
      </ol>
      <p className="mt-2 text-xs text-muted-foreground">加入後可離線使用，資料只存在這支手機。</p>
      <Button variant="ghost" className="mt-2 h-11 px-3" onClick={dismiss}>
        知道了
      </Button>
    </div>
  );
}
