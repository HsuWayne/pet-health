import { useLiveQuery } from "dexie-react-hooks";
import { BellRing, CalendarPlus, ChevronRight, Copy, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { BadgePermission } from "@/components/todo/BadgePermission";
import { CategoryDot } from "@/components/CategoryDot";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/data/api";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import type { Schedule } from "@/data/types";
import { buildIcs } from "@/domain/ics/buildIcs";
import { fixedSubscriptionUrls, subscriptionUrls } from "@/domain/ics/subscription";
import { ruleText } from "@/domain/schedule/ruleText";
import { useAccount } from "@/hooks/useAccount";
import { useCurrentPet } from "@/hooks/usePets";
import { copyText, openWebcal } from "@/platform/calendarOpen";
import { getRecordType, templateSummary } from "@/record-types";
import { accountStore } from "@/sync/account";

type Scope = "current" | "all";

function ScheduleRow({ schedule }: { schedule: Schedule }) {
  const def = getRecordType(schedule.recordType);
  const detail = def && templateSummary(def, schedule.payloadTemplate);
  return (
    <li className="border-b border-border last:border-b-0">
      <Link
        to={`/more/schedules/${schedule.id}`}
        className={`flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2 transition-colors active:bg-muted ${schedule.active ? "" : "opacity-60"}`}
      >
        {def ? <CategoryDot category={def.category} size={10} /> : <span className="text-xs text-muted-foreground">?</span>}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">
            {schedule.title}
            {!schedule.active && <span className="ml-2 text-xs font-normal text-muted-foreground">已停用</span>}
          </span>
          <span className="block text-sm text-muted-foreground">
            {def?.label ?? "未知型別"} · {ruleText(schedule.rule, schedule.startDate)}
            {detail && ` · ${detail}`}
          </span>
        </span>
        <ChevronRight size={20} aria-hidden="true" className="text-muted-foreground" />
      </Link>
    </li>
  );
}

export default function SchedulesPage() {
  const { pets, pet, loading } = useCurrentPet();
  const schedules = useLiveQuery(() => scheduleRepo.listAll(null), []);
  const [scope, setScope] = useState<Scope>("current");
  const account = useAccount();
  const [resetOpen, setResetOpen] = useState(false);

  if (loading || schedules === undefined) return <TopBar title="提醒設定" back />;

  // In all-pets mode there is no "current" pet; the whole household is the only scope.
  const effectiveScope: Scope = pet ? scope : "all";
  const scopePets = effectiveScope === "all" ? pets : pets.filter((p) => p.id === pet?.id);
  const exportable = schedules.filter((s) => s.active && scopePets.some((p) => p.id === s.petId));
  const visible = schedules.filter((s) => pets.some((p) => p.id === s.petId));

  // The subscription URL carries the whole calendar, so it is rebuilt from the current scope on every render.
  const calendarName = effectiveScope === "all" || !pet ? "寵物健康記錄" : `${pet.name} 提醒`;
  const fixed = account.status === "ready";
  const urls = fixed
    ? fixedSubscriptionUrls(window.location.host, account.household.icsToken, effectiveScope === "all" || !pet ? undefined : pet.id)
    : exportable.length > 0
      ? subscriptionUrls(buildIcs({ schedules: exportable, pets: scopePets, now: new Date(), calendarName }), window.location.host)
      : null;
  const canSubscribe = urls !== null && !urls.tooLong && (fixed || exportable.length > 0);

  async function copyUrl() {
    if (!urls) return;
    if (await copyText(urls.https)) toast.success("已複製訂閱網址");
    else toast.error("無法複製,請長按網址欄選取");
  }

  async function resetToken() {
    try {
      await api.post("/api/households/ics-token/reset");
      await accountStore.refresh();
      toast.success("已換新的訂閱網址,請重新加入行事曆");
    } catch (err) {
      console.error(err);
      toast.error("重設失敗,請再試一次");
    }
  }

  const addLink = (
    <Link to="/more/schedules/new" aria-label="新增提醒" className="flex size-11 cursor-pointer items-center justify-center rounded-pill text-primary-strong transition-colors active:bg-muted">
      <Plus size={24} />
    </Link>
  );

  return (
    <>
      <TopBar title="提醒設定" back right={addLink} />
      <main className="space-y-5 px-4">
        {pets.length > 0 && (
          <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
            <h2 className="font-heading text-base">加入行事曆(訂閱)</h2>
            {pets.length > 1 && pet && (
              <ChoiceChips
                ariaLabel="匯出範圍"
                options={[
                  { value: "current", label: `目前寵物(${pet.name})` },
                  { value: "all", label: "全部寵物" },
                ]}
                value={effectiveScope}
                onChange={(v) => v && setScope(v)}
              />
            )}
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>按下「加入行事曆」,行事曆會打開「加入訂閱行事曆」,網址已經填好,按「尋找」。</li>
              <li>看到名稱「寵物名 提醒」後,點下面的「訂閱詳細資訊」,把「移除提示」關掉,再完成加入。沒關的話行事曆不會通知。</li>
              <li>{fixed ? "之後新增或修改排程,行事曆會自己更新,不用重新加入。" : "修改排程後要重新加入:先在行事曆 App 取消訂閱舊的,再從第 1 步做一次。"}</li>
            </ol>
            {urls?.tooLong && (
              <p role="alert" className="text-sm text-destructive">
                提醒太多,網址超過長度限制;請改用單一寵物加入。
              </p>
            )}
            <Button className="h-12 w-full rounded-pill text-base font-semibold" disabled={!canSubscribe} onClick={() => urls && openWebcal(urls.webcal)}>
              <CalendarPlus size={18} aria-hidden="true" />
              加入行事曆
            </Button>
            <details className="rounded-control bg-muted/50 p-3">
              <summary className="min-h-11 cursor-pointer list-none text-sm font-semibold leading-11">Google 日曆或電腦上使用</summary>
              <p className="mb-2 text-xs text-muted-foreground">在電腦版 Google 日曆選「設定 → 新增日曆 → 從網址新增」貼上這個網址。</p>
              <div className="flex gap-2">
                <Input aria-label="訂閱網址" readOnly value={urls?.https ?? ""} className="h-11 min-w-0 flex-1 text-xs" onFocus={(e) => e.currentTarget.select()} />
                <Button type="button" variant="outline" className="h-11 shrink-0 rounded-pill" disabled={!canSubscribe} onClick={copyUrl}>
                  <Copy size={16} aria-hidden="true" />
                  複製訂閱網址
                </Button>
              </div>
            </details>
            {fixed && (
              <>
                <Button type="button" variant="ghost" className="h-11 w-full rounded-pill text-destructive" onClick={() => setResetOpen(true)}>
                  重設訂閱網址
                </Button>
                <ConfirmDialog
                  open={resetOpen}
                  onOpenChange={setResetOpen}
                  title="重設訂閱網址?"
                  description="舊網址會立刻失效,你和家人都要重新加入行事曆。只有在連結外流時才需要這麼做。"
                  confirmLabel="重設"
                  destructive
                  onConfirm={resetToken}
                />
              </>
            )}
          </section>
        )}

        <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
          <h2 className="font-heading text-base">App 圖示角標</h2>
          <p className="text-sm text-muted-foreground">iPhone 要先允許通知,主畫面圖示才會顯示已到時間、還沒打勾的待辦數;數字只在 App 開著或下次打開時更新,App 不會發送任何推播。</p>
          <BadgePermission />
        </section>

        {visible.length === 0 ? (
          <EmptyState
            icon={BellRing}
            title="還沒有提醒"
            description="設定餵藥、心絲蟲、剪指甲等重複提醒,每天在首頁打勾。"
            action={
              <Link to="/more/schedules/new" className="inline-flex h-11 items-center rounded-pill bg-primary px-6 font-semibold text-primary-foreground">
                新增提醒
              </Link>
            }
          />
        ) : (
          pets.map((p) => {
            const list = visible.filter((s) => s.petId === p.id);
            if (list.length === 0) return null;
            return (
              <section key={p.id}>
                <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{p.name}</h2>
                <ul className="overflow-hidden rounded-card bg-card shadow-card">
                  {list.map((s) => (
                    <ScheduleRow key={s.id} schedule={s} />
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </main>
    </>
  );
}
