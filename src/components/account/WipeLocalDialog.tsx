import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { syncRepo } from "@/data/repos/syncRepo";
import { accountStore } from "@/sync/account";
import { syncEngine } from "@/sync/engine";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Extra sentence for the situation (e.g. after leaving a household). */
  reason?: string;
}

export function WipeLocalDialog({ open, onOpenChange, reason }: Props) {
  const navigate = useNavigate();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);

  function close() {
    setAgreed(false);
    onOpenChange(false);
  }

  async function wipe() {
    setBusy(true);
    // No sync may run while the tables are cleared; start() below re-records the household (wipe cleared it).
    syncEngine.stop();
    try {
      await syncRepo.wipeLocal();
      close();
      toast.success("已清空本機資料");
      navigate("/");
    } catch (err) {
      console.error(err);
      toast.error("清空失敗,資料沒有變動");
    } finally {
      setBusy(false);
    }
    // The household's data comes back now rather than on the next trigger.
    const account = accountStore.get();
    if (account.status === "ready") syncEngine.start(account.household.id);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setAgreed(false); onOpenChange(o); }}>
      <DialogContent className="rounded-card border border-border shadow-card">
        <DialogHeader>
          <DialogTitle className="font-heading">清空這台裝置的資料?</DialogTitle>
          <DialogDescription>
            {reason ? `${reason} ` : ""}所有寵物、紀錄、照片與提醒都會從這台裝置刪除,無法復原。建議先
            <Link to="/more/backup" className="underline" onClick={close}>匯出備份</Link>
            。清空後資料會由同步重新下載;已上傳的照片會在顯示時重新下載,還沒上傳的照片會遺失。
          </DialogDescription>
        </DialogHeader>
        <Label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <Checkbox checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} />
          我知道這無法復原
        </Label>
        <DialogFooter className="flex-row justify-end gap-2">
          <Button variant="ghost" className="h-11 rounded-pill px-5" onClick={close}>取消</Button>
          <Button variant="destructive" className="h-11 rounded-pill px-5 font-semibold" disabled={!agreed || busy} onClick={wipe}>清空</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
