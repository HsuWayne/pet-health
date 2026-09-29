import { useLiveQuery } from "dexie-react-hooks";
import { LogIn } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { HouseholdNameForm } from "@/components/account/HouseholdNameForm";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/data/api";
import { petRepo } from "@/data/repos/petRepo";
import { syncRepo } from "@/data/repos/syncRepo";
import type { AccountHousehold, InviteInfo } from "@/domain/sync/types";
import { useAccount } from "@/hooks/useAccount";
import { accountStore } from "@/sync/account";

type Load = { kind: "loading" } | { kind: "unavailable" } | { kind: "info"; info: InviteInfo };
type Merge = "merge" | "wipe";

const STATUS_TEXT: Record<Exclude<InviteInfo["status"], "valid">, string> = {
  expired: "這個邀請已經過期,請對方重新產生。",
  used: "這個邀請已經用過了。",
  revoked: "這個邀請已被撤銷。",
  not_found: "找不到這個邀請,請確認連結是否完整。",
};

const FOOTER_LINK = "inline-flex min-h-11 items-center px-2 underline";

export default function JoinPage() {
  const { token = "" } = useParams();
  const navigate = useNavigate();
  const account = useAccount();
  const petCount = useLiveQuery(() => petRepo.listAll().then((p) => p.length), []);
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [merge, setMerge] = useState<Merge>("merge");
  const [fromOtherHousehold, setFromOtherHousehold] = useState(false);
  const [busy, setBusy] = useState(false);
  const inLine = navigator.userAgent.includes("Line/");

  useEffect(() => {
    // Local data synced with another household before: suggest starting clean.
    void syncRepo.getSyncHouseholdId().then((id) => {
      if (id === null) return;
      setFromOtherHousehold(true);
      setMerge("wipe");
    });
  }, []);

  const loadInfo = useCallback(async () => {
    try {
      const info = await api.get<InviteInfo>(`/api/invites/${encodeURIComponent(token)}`);
      setLoad({ kind: "info", info });
    } catch (err) {
      console.error(err);
      setLoad({ kind: "unavailable" });
    }
  }, [token]);

  useEffect(() => {
    void loadInfo();
  }, [loadInfo]);

  async function accept(name?: string) {
    setBusy(true);
    try {
      const { household } = await api.post<{ household: AccountHousehold }>(
        `/api/invites/${encodeURIComponent(token)}/accept`,
        name ? { name } : {},
      );
      // The wipe choice is only offered for a join invite; a "new" invite (name given) keeps local data.
      if (merge === "wipe" && !name) await syncRepo.wipeLocal();
      else await syncRepo.markAllDirty();
      await syncRepo.setSyncHouseholdId(household.id);
      await accountStore.refresh();
      toast.success(`${name ? "已建立" : "已加入"}「${household.name}」,開始同步`);
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) {
        toast.error("這個邀請已經不能用了");
        await loadInfo();
      } else if (err instanceof ApiError && err.code === "already_in_household") {
        toast.error("你已經在一個家庭裡");
        await accountStore.refresh();
      } else {
        console.error(err);
        toast.error("加入失敗,請檢查連線後再試");
      }
    } finally {
      setBusy(false);
    }
  }

  const title = load.kind === "info" && load.info.status === "valid"
    ? load.info.mode === "join" ? `${load.info.inviterName} 邀請你加入「${load.info.householdName}」` : `${load.info.inviterName} 邀請你建立自己的家庭`
    : "寵物健康記錄";

  return (
    <div className="min-h-dvh px-4 pt-[calc(env(safe-area-inset-top)+24px)] pb-[calc(env(safe-area-inset-bottom)+24px)]">
      <main className="mx-auto max-w-md space-y-4">
        <h1 className="font-heading text-xl break-words">{title}</h1>
        <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
          {load.kind === "loading" && <p className="text-sm text-muted-foreground">讀取邀請中…</p>}
          {load.kind === "unavailable" && <p role="alert" className="text-sm text-destructive">目前無法連線,請稍後再開這個連結。</p>}
          {load.kind === "info" && load.info.status !== "valid" && <p role="alert" className="text-sm text-destructive">{STATUS_TEXT[load.info.status]}</p>}

          {load.kind === "info" && load.info.status === "valid" && (
            <>
              {account.status === "unknown" && <p className="text-sm text-muted-foreground">確認登入狀態…</p>}
              {account.status === "signedOut" && (
                <>
                  <p className="text-sm text-muted-foreground">用 Google 帳號登入後就能加入;只取名稱與 Email。</p>
                  {inLine && <p role="note" className="text-sm font-semibold text-destructive">LINE 內建瀏覽器無法登入 Google,請點右上角選單用 Safari 開啟。</p>}
                  <Button className="h-12 w-full rounded-pill text-base font-semibold" onClick={() => accountStore.signIn(`/join/${token}`)}>
                    <LogIn size={18} aria-hidden="true" />
                    用 Google 登入後繼續
                  </Button>
                </>
              )}
              {account.status === "ready" && (
                <p className="text-sm text-muted-foreground">
                  你已在「{account.household.name}」,需要先在
                  <Link to="/more/household" className="text-primary-strong underline">家庭與成員</Link>
                  離開,才能加入另一個家庭。
                </p>
              )}
              {account.status === "noHousehold" && load.info.mode === "join" && (
                <>
                  {(petCount ?? 0) > 0 && (
                    <>
                      <p className="text-sm text-muted-foreground">
                        這台手機上已有 {petCount} 隻寵物的資料。{fromOtherHousehold && "這台裝置的資料來自另一個家庭,建議清空。"}
                      </p>
                      <ChoiceChips<Merge>
                        ariaLabel="本機資料"
                        options={[
                          { value: "merge", label: "併入這個家庭" },
                          { value: "wipe", label: "先清空本機再加入" },
                        ]}
                        value={merge}
                        onChange={(v) => v && setMerge(v)}
                      />
                    </>
                  )}
                  <Button className="h-12 w-full rounded-pill text-base font-semibold" disabled={busy || petCount === undefined} onClick={() => accept()}>
                    加入「{load.info.householdName}」
                  </Button>
                </>
              )}
              {account.status === "noHousehold" && load.info.mode === "new" && <HouseholdNameForm submitLabel="建立家庭" onSubmit={(name) => accept(name)} />}
            </>
          )}
        </section>
        <p className="text-center text-xs text-muted-foreground">
          <Link to="/" className={FOOTER_LINK}>回首頁</Link> · <Link to="/more/privacy" className={FOOTER_LINK}>關於與隱私</Link>
        </p>
      </main>
    </div>
  );
}
