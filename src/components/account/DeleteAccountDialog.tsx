import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, ApiError } from "@/data/api";
import { useAccount } from "@/hooks/useAccount";
import { accountStore } from "@/sync/account";

const CONFIRM_WORD = "刪除";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DeleteAccountDialog({ open, onOpenChange }: Props) {
  const account = useAccount();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [memberCount, setMemberCount] = useState<number>();
  const [loadError, setLoadError] = useState(false);
  const inHousehold = account.status === "ready";

  // What happens to the household depends on who else is in it, so ask each time the dialog opens.
  useEffect(() => {
    if (!open || !inHousehold) return;
    let stale = false;
    setMemberCount(undefined);
    setLoadError(false);
    api
      .get<unknown[]>("/api/households/members")
      .then((members) => {
        if (!stale) setMemberCount(members.length);
      })
      .catch((err) => {
        console.error(err);
        if (!stale) setLoadError(true);
      });
    return () => {
      stale = true;
    };
  }, [open, inHousehold]);

  function close() {
    setText("");
    onOpenChange(false);
  }

  async function confirm() {
    setBusy(true);
    try {
      await accountStore.deleteAccount();
      close();
      toast.success("帳號已刪除,資料仍在這台手機上");
    } catch (err) {
      console.error(err);
      if (err instanceof ApiError && err.status === 401) {
        close();
        toast.error("登入已過期,請重新登入後再刪除");
      } else {
        toast.error("刪除失敗,請檢查連線後再試");
      }
    } finally {
      setBusy(false);
    }
  }

  let detail: string;
  if (account.status !== "ready") detail = "帳號會從伺服器刪除。";
  else if (memberCount === undefined) detail = loadError ? "需要連線才能刪除帳號。" : "讀取中…";
  else if (memberCount > 1) detail = `你會離開「${account.household.name}」,家庭的資料留給其他成員。`;
  else detail = "你是最後一名成員,雲端上的家庭資料與照片會一起刪除,家人的行事曆訂閱也會失效,無法復原。建議先匯出備份。";

  const known = !inHousehold || memberCount !== undefined;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && busy) return; if (!o) setText(""); onOpenChange(o); }}>
      <DialogContent className="rounded-card border border-border shadow-card">
        <DialogHeader>
          <DialogTitle className="font-heading">刪除帳號?</DialogTitle>
          <DialogDescription>{detail} 這台手機上的資料會保留。</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="delete-account-confirm" className="text-sm">輸入「{CONFIRM_WORD}」以確認</Label>
          <Input id="delete-account-confirm" className="h-12" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <DialogFooter className="flex-row justify-end gap-2">
          <Button variant="ghost" className="h-11 rounded-pill px-5" disabled={busy} onClick={close}>取消</Button>
          <Button variant="destructive" className="h-11 rounded-pill px-5 font-semibold" disabled={!known || busy || text.trim() !== CONFIRM_WORD} onClick={confirm}>刪除帳號</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
