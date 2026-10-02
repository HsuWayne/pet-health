import { KeyRound, LogIn, LogOut, MonitorOff, Trash2, UserX, Users } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DeleteAccountDialog } from "@/components/account/DeleteAccountDialog";
import { HouseholdNameForm } from "@/components/account/HouseholdNameForm";
import { PasskeyCard } from "@/components/account/PasskeyCard";
import { SyncStatusCard } from "@/components/account/SyncStatusCard";
import { WipeLocalDialog } from "@/components/account/WipeLocalDialog";
import { Field } from "@/components/form/Field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError, isOffline } from "@/data/api";
import { syncRepo } from "@/data/repos/syncRepo";
import type { AccountHousehold } from "@/domain/sync/types";
import { extractInviteToken } from "@/domain/sync/invite";
import { useAccount } from "@/hooks/useAccount";
import { passkeySupported } from "@/platform/passkey";
import { accountStore } from "@/sync/account";

const RETURN_PATH = "/more/account";

function Card({ children }: { children: ReactNode }) {
  return <section className="space-y-3 rounded-card bg-card p-4 shadow-card">{children}</section>;
}

export default function AccountPage() {
  const account = useAccount();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [wipeOpen, setWipeOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [signOutAllOpen, setSignOutAllOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [inviteText, setInviteText] = useState("");
  const [inviteError, setInviteError] = useState<string>();
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  async function createHousehold(name: string) {
    try {
      const { household } = await api.post<{ household: AccountHousehold }>("/api/households", { name });
      await syncRepo.markAllDirty();
      await syncRepo.setSyncHouseholdId(household.id);
      await accountStore.refresh();
      toast.success(`已建立「${household.name}」,開始同步`);
    } catch (err) {
      console.error(err);
      toast.error(err instanceof ApiError && err.code === "invite_required" ? "需要家人或朋友的邀請連結才能建立家庭" : "建立失敗,請再試一次");
    }
  }

  function openInvite() {
    const token = extractInviteToken(inviteText);
    if (!token) {
      setInviteError("這不是有效的邀請連結");
      return;
    }
    navigate(`/join/${token}`);
  }

  async function signOut() {
    try {
      await accountStore.signOut();
      toast.success("已登出,資料仍在這台手機上");
    } catch (err) {
      console.error(err);
      toast.error("登出失敗,請檢查連線後再試");
    }
  }

  async function signOutAll() {
    try {
      await accountStore.signOutAll();
      toast.success("已登出所有裝置,資料仍在這台手機上");
    } catch (err) {
      console.error(err);
      toast.error("登出失敗,請檢查連線後再試");
    }
  }

  async function passkeySignIn() {
    setPasskeyBusy(true);
    try {
      await accountStore.signInWithPasskey();
    } catch (err) {
      console.error(err);
      // No fixed wait: the per-address limit clears in a minute, the sign-in challenge cap in up to five.
      if (err instanceof ApiError && err.status === 429) toast.error("嘗試次數太多,請稍後再試");
      else if (isOffline(err)) toast.error("無法連線,請檢查連線後再試");
      else toast.error("Face ID 登入失敗,請改用 Google 登入");
    } finally {
      setPasskeyBusy(false);
    }
  }

  const wipeButton = (
    <Button variant="outline" className="h-11 w-full rounded-pill text-destructive" onClick={() => setWipeOpen(true)}>
      <Trash2 size={16} aria-hidden="true" />
      清空本機資料
    </Button>
  );

  const signOutAllButton = (
    <Button variant="ghost" className="h-11 w-full rounded-pill" onClick={() => setSignOutAllOpen(true)}>
      <MonitorOff size={16} aria-hidden="true" />
      登出所有裝置
    </Button>
  );

  const deleteAccountCard = (
    <Card>
      <Button variant="ghost" className="h-11 w-full rounded-pill text-destructive" onClick={() => setDeleteOpen(true)}>
        <UserX size={16} aria-hidden="true" />
        刪除帳號
      </Button>
    </Card>
  );

  return (
    <>
      <TopBar title="帳號與同步" back="/more" />
      <main className="space-y-4 px-4">
        {params.get("login") === "error" && (
          <p role="alert" className="rounded-control bg-destructive/10 p-3 text-sm text-destructive">登入失敗,請再試一次。</p>
        )}
        {params.get("login") === "rate" && (
          <p role="alert" className="rounded-control bg-destructive/10 p-3 text-sm text-destructive">嘗試次數太多,請一分鐘後再試。</p>
        )}

        {account.status === "unknown" && <p className="px-1 text-sm text-muted-foreground">讀取中…</p>}

        {account.status === "signedOut" && (
          <>
            <Card>
              <h2 className="font-heading text-base">還沒登入</h2>
              <ul className="list-inside list-disc space-y-1 text-sm text-muted-foreground">
                <li>資料仍在這台手機上,不登入也能繼續用。</li>
                <li>登入後可以和家人共用同一批紀錄與提醒。</li>
                <li>用 Google 帳號登入,只取名稱與 Email。</li>
              </ul>
              <Button className="h-12 w-full rounded-pill text-base font-semibold" onClick={() => accountStore.signIn(RETURN_PATH)}>
                <LogIn size={18} aria-hidden="true" />
                用 Google 登入
              </Button>
              {passkeySupported() && (
                <Button variant="outline" className="h-12 w-full rounded-pill text-base" disabled={passkeyBusy} onClick={passkeySignIn}>
                  <KeyRound size={18} aria-hidden="true" />
                  用 Face ID / Passkey 登入
                </Button>
              )}
              <Link to="/more/privacy" className="block text-center text-sm text-primary-strong underline">關於與隱私</Link>
            </Card>
            <Card>{wipeButton}</Card>
          </>
        )}

        {account.status === "noHousehold" && (
          <>
            <Card>
              <h2 className="font-heading text-base">建立我的家庭</h2>
              {account.user.canCreateHousehold === false ? (
                <p className="text-sm text-muted-foreground">已登入 {account.user.email}。需要家人或朋友的邀請連結才能建立家庭。</p>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">已登入 {account.user.email}。建立家庭後,這台手機的資料會上傳並開始同步。</p>
                  <HouseholdNameForm submitLabel="建立家庭" onSubmit={createHousehold} />
                </>
              )}
            </Card>
            <Card>
              <h2 className="font-heading text-base">我有邀請連結</h2>
              <Field label="邀請連結" htmlFor="invite-link" error={inviteError}>
                <Input id="invite-link" className="h-12" placeholder="貼上 https://…/join/…" value={inviteText} onChange={(e) => { setInviteText(e.target.value); setInviteError(undefined); }} />
              </Field>
              <Button variant="outline" className="h-11 w-full rounded-pill" onClick={openInvite}>
                <Users size={16} aria-hidden="true" />
                前往加入
              </Button>
            </Card>
            <PasskeyCard />
            <Card>
              <Button variant="ghost" className="h-11 w-full rounded-pill" onClick={() => setSignOutOpen(true)}>
                <LogOut size={16} aria-hidden="true" />
                登出
              </Button>
              {signOutAllButton}
            </Card>
            {deleteAccountCard}
          </>
        )}

        {account.status === "ready" && (
          <>
            <Card>
              <h2 className="font-heading text-base">{account.household.name}</h2>
              <p className="text-sm text-muted-foreground">{account.user.displayName} · {account.user.email}</p>
              <Link to="/more/household" className="block text-sm text-primary-strong underline">家庭與成員</Link>
            </Card>
            <SyncStatusCard />
            <PasskeyCard />
            <Card>
              <Button variant="ghost" className="h-11 w-full rounded-pill" onClick={() => setSignOutOpen(true)}>
                <LogOut size={16} aria-hidden="true" />
                登出這台裝置
              </Button>
              {signOutAllButton}
              {wipeButton}
            </Card>
            {deleteAccountCard}
          </>
        )}
      </main>

      <ConfirmDialog
        open={signOutOpen}
        onOpenChange={setSignOutOpen}
        title="登出這台裝置?"
        description="只登出這台,本機資料保留,同步會停止;再登入即可繼續。"
        confirmLabel="登出"
        onConfirm={signOut}
      />
      <ConfirmDialog
        open={signOutAllOpen}
        onOpenChange={setSignOutAllOpen}
        title="登出所有裝置?"
        description="所有裝置都會登出,包含這一台;各裝置上的資料保留。"
        confirmLabel="全部登出"
        onConfirm={signOutAll}
      />
      <DeleteAccountDialog open={deleteOpen} onOpenChange={setDeleteOpen} />
      <WipeLocalDialog open={wipeOpen} onOpenChange={setWipeOpen} />
    </>
  );
}
