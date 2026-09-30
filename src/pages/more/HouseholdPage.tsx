import { Link2, LogOut, Trash2, UserPlus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { WipeLocalDialog } from "@/components/account/WipeLocalDialog";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/data/api";
import { formatMb, usageRatio } from "@/domain/photoUsage";
import type { InviteCreated, InviteMode, InvitePending } from "@/domain/sync/types";
import { dayKey } from "@/domain/time";
import { useAccount } from "@/hooks/useAccount";
import { shareText } from "@/platform/share";
import { accountStore } from "@/sync/account";

interface Member { id: string; displayName: string; email: string; joinedAt: string }

export default function HouseholdPage() {
  const account = useAccount();
  const navigate = useNavigate();
  const [members, setMembers] = useState<Member[]>();
  const [invites, setInvites] = useState<InvitePending[]>();
  const [loadError, setLoadError] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [wipeOpen, setWipeOpen] = useState(false);
  const [wipeReason, setWipeReason] = useState<string>();

  const load = useCallback(async () => {
    try {
      const [m, i] = await Promise.all([api.get<Member[]>("/api/households/members"), api.get<InvitePending[]>("/api/households/invites")]);
      setMembers(m);
      setInvites(i);
      setLoadError(false);
    } catch (err) {
      console.error(err);
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    if (account.status === "ready") {
      void load();
      void accountStore.refresh();
    }
  }, [account.status, load]);

  // Kept mounted in every branch: after leave/delete the account leaves `ready` while this dialog is open.
  const wipeDialog = (
    <WipeLocalDialog key="wipe" open={wipeOpen} onOpenChange={(o) => { setWipeOpen(o); if (!o) navigate("/more/account"); }} reason={wipeReason} />
  );

  if (account.status !== "ready") {
    return (
      <>
        <TopBar title="家庭與成員" back />
        <main className="px-4">
          {account.status === "unknown" ? (
            <p className="px-1 text-sm text-muted-foreground">讀取中…</p>
          ) : (
            <p className="px-1 text-sm text-muted-foreground">
              目前不在任何家庭中。到<Link to="/more/account" className="text-primary-strong underline">帳號與同步</Link>登入或建立家庭。
            </p>
          )}
        </main>
        {wipeDialog}
      </>
    );
  }
  const me = account.user;
  const householdName = account.household.name;
  const lastMember = members !== undefined && members.length <= 1;
  const ratio = usageRatio(account.household.photoBytesUsed, account.household.photoQuotaBytes);
  const quotaFull = ratio >= 1;

  async function invite(mode: InviteMode) {
    setInviting(true);
    try {
      const created = await api.post<InviteCreated>("/api/households/invites", { mode });
      const text = `${me.displayName} 邀請你${mode === "join" ? `加入「${householdName}」` : "建立自己的家庭"}(寵物健康記錄):${created.url}(7 天內有效)`;
      const outcome = await shareText(text);
      if (outcome === "copied") toast.success("已複製邀請連結,貼給對方即可");
      else if (outcome === "failed") toast.error("無法分享,請到「待接受的邀請」複製");
      await load();
    } catch (err) {
      console.error(err);
      toast.error("產生邀請失敗,請再試一次");
    } finally {
      setInviting(false);
    }
  }

  async function copyInvite(token: string) {
    const outcome = await shareText(`${window.location.origin}/join/${token}`);
    if (outcome === "copied") toast.success("已複製");
    else if (outcome === "failed") toast.error("無法複製邀請連結");
  }

  async function revoke(token: string) {
    try {
      await api.delete(`/api/households/invites/${token}`);
      await load();
    } catch (err) {
      console.error(err);
      toast.error("撤銷失敗");
    }
  }

  async function afterExit(reason: string) {
    await accountStore.refresh();
    setWipeReason(reason);
    setWipeOpen(true);
  }

  async function leave() {
    try {
      await api.post("/api/households/leave");
      toast.success("已離開家庭,同步已停止");
      await afterExit("你已離開家庭,這台裝置上還留著一份資料。");
    } catch (err) {
      if (err instanceof ApiError && err.code === "last_member") {
        toast.error("你是最後一名成員,請改用「刪除家庭」");
        await load();
        return;
      }
      console.error(err);
      toast.error("離開失敗,請再試一次");
    }
  }

  async function remove() {
    try {
      await api.delete("/api/households");
      toast.success("已刪除家庭與伺服器上的資料");
      await afterExit("家庭已刪除,這台裝置上還留著一份資料。");
    } catch (err) {
      if (err instanceof ApiError && err.code === "not_last_member") {
        toast.error("家庭裡還有其他成員,要等他們都離開後才能刪除");
        await load();
        return;
      }
      console.error(err);
      toast.error("刪除失敗,請再試一次");
    }
  }

  return (
    <>
      <TopBar title="家庭與成員" back />
      <main className="space-y-4 px-4">
        <section className="rounded-card bg-card shadow-card">
          <h2 className="px-4 pt-4 font-heading text-base">{householdName}</h2>
          {loadError && <p role="alert" className="px-4 pb-4 text-sm text-destructive">無法讀取成員,請檢查連線。</p>}
          {members === undefined && !loadError && <p className="px-4 pb-4 text-sm text-muted-foreground">讀取中…</p>}
          <ul>
            {members?.map((m) => (
              <li key={m.id} className="flex min-h-14 items-center gap-3 border-b border-border px-4 last:border-b-0">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{m.displayName}{m.id === me.id && <span className="ml-2 text-xs font-normal text-muted-foreground">你</span>}</span>
                  <span className="block truncate text-xs text-muted-foreground">{m.email} · {dayKey(m.joinedAt)} 加入</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-2 rounded-card bg-card p-4 shadow-card">
          <h2 className="font-heading text-base">照片用量</h2>
          <p className={`text-sm ${quotaFull ? "text-destructive" : "text-muted-foreground"}`}>
            {formatMb(account.household.photoBytesUsed)} / {formatMb(account.household.photoQuotaBytes)}
            {quotaFull && " · 空間已滿,刪掉不需要的照片後隔天會釋放"}
          </p>
          <div role="progressbar" aria-label="照片用量" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)} className="h-2 overflow-hidden rounded-pill bg-muted">
            <div className={`h-full ${quotaFull ? "bg-destructive" : "bg-primary"}`} style={{ width: `${ratio * 100}%` }} />
          </div>
        </section>

        <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
          <h2 className="font-heading text-base">邀請</h2>
          <p className="text-sm text-muted-foreground">連結 7 天內有效、只能用一次。對方需要 Google 帳號。</p>
          <Button className="h-12 w-full rounded-pill text-base font-semibold" disabled={inviting} onClick={() => invite("join")}>
            <UserPlus size={18} aria-hidden="true" />
            邀請加入我的家庭
          </Button>
          <Button variant="outline" className="h-12 w-full rounded-pill text-base font-semibold" disabled={inviting} onClick={() => invite("new")}>
            <Link2 size={18} aria-hidden="true" />
            邀請對方建立新家庭
          </Button>
          <h3 className="pt-1 text-sm font-semibold">待接受的邀請</h3>
          {invites === undefined ? (
            !loadError && <p className="text-sm text-muted-foreground">讀取中…</p>
          ) : invites.length === 0 ? (
            <p className="text-sm text-muted-foreground">目前沒有待接受的邀請。</p>
          ) : (
            <ul className="divide-y divide-border rounded-control bg-muted/50">
              {invites.map((i) => (
                <li key={i.token} className="flex min-h-12 items-center gap-2 px-3">
                  <span className="min-w-0 flex-1 text-sm">
                    {i.mode === "join" ? "加入家庭" : "建立新家庭"} · {dayKey(i.expiresAt)} 到期
                  </span>
                  <Button variant="ghost" className="size-11 rounded-pill" aria-label="複製邀請連結" onClick={() => copyInvite(i.token)}>
                    <Link2 size={18} aria-hidden="true" />
                  </Button>
                  <Button variant="ghost" className="size-11 rounded-pill" aria-label="撤銷邀請" onClick={() => revoke(i.token)}>
                    <X size={18} aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
          {lastMember ? (
            <>
              <p className="text-sm text-muted-foreground">你是最後一名成員。刪除家庭會一併刪除伺服器上的所有資料;建議先匯出備份。</p>
              <Button variant="destructive" className="h-12 w-full rounded-pill text-base font-semibold" onClick={() => setDeleteOpen(true)}>
                <Trash2 size={18} aria-hidden="true" />
                刪除家庭
              </Button>
            </>
          ) : (
            <Button variant="outline" className="h-12 w-full rounded-pill text-base text-destructive" disabled={members === undefined} onClick={() => setLeaveOpen(true)}>
              <LogOut size={18} aria-hidden="true" />
              離開家庭
            </Button>
          )}
        </section>
      </main>

      <ConfirmDialog open={leaveOpen} onOpenChange={setLeaveOpen} title="離開家庭?" description="離開後看不到家庭的更新,這台裝置的資料會保留;之後可以再受邀加入。" confirmLabel="離開" destructive onConfirm={leave} />
      <ConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} title="刪除家庭?" description="伺服器上的所有寵物、紀錄與提醒會被刪除,家人的行事曆訂閱也會失效,無法復原。" confirmLabel="確定刪除" destructive onConfirm={remove} />
      {wipeDialog}
    </>
  );
}
