import { LogIn } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { TopBar } from "@/app/TopBar";
import { Button } from "@/components/ui/button";
import { api, ApiError, NetworkError } from "@/data/api";
import type { AccountInfo } from "@/domain/sync/types";

type State = { kind: "loading" } | { kind: "signedOut" } | { kind: "offline" } | { kind: "error"; message: string } | { kind: "signedIn"; info: AccountInfo };

export default function AccountPage() {
  const [params] = useSearchParams();
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    api
      .get<AccountInfo>("/api/me")
      .then((info) => setState({ kind: "signedIn", info }))
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) setState({ kind: "signedOut" });
        else if (err instanceof NetworkError) setState({ kind: "offline" });
        else if (err instanceof ApiError) setState({ kind: "error", message: err.message === err.code ? err.code : `${err.code}: ${err.message}` });
        else setState({ kind: "error", message: err instanceof Error ? err.message : String(err) });
      });
  }, []);

  function signIn() {
    window.location.assign(`/api/auth/google/start?return=${encodeURIComponent("/more/account")}`);
  }

  return (
    <>
      <TopBar title="帳號與同步" back />
      <main className="space-y-4 px-4">
        {params.get("login") === "error" && (
          <p role="alert" className="rounded-control bg-destructive/10 p-3 text-sm text-destructive">
            登入失敗,請再試一次。
          </p>
        )}
        <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
          {state.kind === "loading" && <p className="text-sm text-muted-foreground">讀取中…</p>}
          {state.kind === "offline" && <p className="text-sm text-muted-foreground">目前無法連線,資料仍在這台手機上。</p>}
          {state.kind === "error" && (
            <p role="alert" className="text-sm text-destructive">
              發生錯誤:{state.message}
            </p>
          )}
          {state.kind === "signedOut" && (
            <>
              <p className="text-sm text-muted-foreground">資料仍在這台手機上。登入後可以與家人共用;只取 Google 帳號的名稱與 Email。</p>
              <Button className="h-12 w-full rounded-pill text-base font-semibold" onClick={signIn}>
                <LogIn size={18} aria-hidden="true" />
                用 Google 登入
              </Button>
            </>
          )}
          {state.kind === "signedIn" && (
            <p className="text-sm">
              已登入:{state.info.user.displayName}({state.info.user.email})
            </p>
          )}
        </section>
      </main>
    </>
  );
}
