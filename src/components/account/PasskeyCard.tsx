import { KeyRound, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/data/api";
import { passkeyMeta } from "@/domain/sync/passkeyText";
import type { PasskeyInfo } from "@/domain/sync/types";
import { createPasskey, passkeySupported, type PasskeyCreationOptions } from "@/platform/passkey";

export function PasskeyCard() {
  const supported = passkeySupported();
  const [list, setList] = useState<PasskeyInfo[]>();
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<PasskeyInfo>();

  const load = useCallback(async () => {
    try {
      setList(await api.get<PasskeyInfo[]>("/api/passkeys"));
      setLoadError(false);
    } catch (err) {
      console.error(err);
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    if (supported) void load();
  }, [supported, load]);

  if (!supported) return null;

  async function register() {
    setBusy(true);
    try {
      const options = await api.post<PasskeyCreationOptions>("/api/passkeys/register/options");
      const response = await createPasskey(options);
      if (!response) return;
      await api.post("/api/passkeys/register/verify", response);
      toast.success("已註冊,下次可用 Face ID 登入");
      await load();
    } catch (err) {
      console.error(err);
      if (err instanceof ApiError && err.code === "passkey_limit") toast.error("最多 10 把,請先刪除不用的");
      else if (err instanceof Error && err.name === "InvalidStateError") toast.error("這台裝置已經註冊過了");
      else toast.error("註冊失敗,請再試一次");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!removing) return;
    try {
      await api.delete(`/api/passkeys/${encodeURIComponent(removing.id)}`);
      toast.success("已刪除");
      await load();
    } catch (err) {
      console.error(err);
      toast.error("刪除失敗,請檢查連線後再試");
    }
  }

  return (
    <section className="space-y-3 rounded-card bg-card p-4 shadow-card" aria-label="Face ID 與 Passkey">
      <h2 className="font-heading text-base">Face ID / Passkey</h2>
      {loadError && (
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">需要連線才能管理 Passkey</p>
          <Button variant="ghost" className="h-11 shrink-0 rounded-pill px-4" onClick={() => void load()}>重試</Button>
        </div>
      )}
      {list && list.length > 0 && (
        <ul className="divide-y divide-border">
          {list.map((p) => (
            <li key={p.id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{p.label}</p>
                <p className="text-xs text-muted-foreground">{passkeyMeta(p)}</p>
              </div>
              <Button variant="ghost" className="h-11 w-11 shrink-0 rounded-pill p-0 text-destructive" aria-label={`刪除 ${p.label} 的 Passkey`} onClick={() => setRemoving(p)}>
                <Trash2 size={18} aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button variant="outline" className="h-11 w-full rounded-pill" disabled={busy || loadError} onClick={register}>
        <KeyRound size={16} aria-hidden="true" />
        用 Face ID 登入這台裝置
      </Button>
      <ConfirmDialog
        open={removing !== undefined}
        onOpenChange={(o) => { if (!o) setRemoving(undefined); }}
        title="刪除這把 Passkey?"
        description="刪除後不能再用它登入;裝置上的 Passkey 要到系統的密碼設定裡另外移除。"
        confirmLabel="刪除"
        destructive
        onConfirm={remove}
      />
    </section>
  );
}
