import { useLiveQuery } from "dexie-react-hooks";
import { BellRing, CalendarPlus, ChevronRight, LoaderCircle, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { CategoryDot } from "@/components/CategoryDot";
import { EmptyState } from "@/components/EmptyState";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Button } from "@/components/ui/button";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import type { Schedule } from "@/data/types";
import { buildIcs, icsFileName } from "@/domain/ics/buildIcs";
import { ruleText } from "@/domain/schedule/ruleText";
import { useCurrentPet } from "@/hooks/usePets";
import { navigateIcsDataUrl, openIcsBlobUrl, openIcsDataUrl, openWebcalSubscription } from "@/platform/calendarOpen";
import { shareOrDownload } from "@/platform/share";
import { getRecordType } from "@/record-types";

type Scope = "current" | "all";

function ScheduleRow({ schedule }: { schedule: Schedule }) {
  const def = getRecordType(schedule.recordType);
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
            {def?.label ?? "未知型別"} · {ruleText(schedule.rule)}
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
  const [exporting, setExporting] = useState(false);

  if (loading || schedules === undefined) return <TopBar title="提醒設定" back />;

  // In all-pets mode there is no "current" pet; the whole household is the only scope.
  const effectiveScope: Scope = pet ? scope : "all";
  const scopePets = effectiveScope === "all" ? pets : pets.filter((p) => p.id === pet?.id);
  const exportable = schedules.filter((s) => s.active && scopePets.some((p) => p.id === s.petId));
  const visible = schedules.filter((s) => pets.some((p) => p.id === s.petId));

  const icsText = () => buildIcs({ schedules: exportable, pets: scopePets, now: new Date() });

  async function exportIcs() {
    setExporting(true);
    try {
      const now = new Date();
      const file = new File([buildIcs({ schedules: exportable, pets: scopePets, now })], icsFileName(now), { type: "text/calendar" });
      const outcome = await shareOrDownload(file);
      if (outcome === "shared") toast.success("已交給分享面板,請選「行事曆」");
      else if (outcome === "downloaded") toast.success("已下載行事曆檔");
    } catch (err) {
      console.error(err);
      toast.error("匯出失敗");
    } finally {
      setExporting(false);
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
            <h2 className="font-heading text-base">匯出行事曆(.ics)</h2>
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
            <p className="text-sm text-muted-foreground">iPhone 上會開啟分享面板,選「行事曆」加入;建議先為寵物建立一個專用行事曆,之後要清掉重匯,刪掉那個行事曆即可。</p>
            <p className="text-sm text-muted-foreground">修改排程後需重新匯出;舊事件請在行事曆中自行刪除。</p>
            <Button className="h-12 w-full rounded-pill text-base font-semibold" disabled={exporting || exportable.length === 0} onClick={exportIcs}>
              {exporting ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <CalendarPlus size={18} aria-hidden="true" />}
              匯出行事曆
            </Button>
          </section>
        )}

        {/* SPIKE: which hand-off opens iOS Calendar from a home-screen web app? Remove after the test. */}
        {exportable.length > 0 && (
          <section className="space-y-2 rounded-card border border-border bg-card p-4 shadow-card">
            <h2 className="font-heading text-base">實驗:直接開啟行事曆</h2>
            <p className="text-xs text-muted-foreground">每個按鈕各試一次,記下哪個跳出行事曆。</p>
            <Button variant="outline" className="h-11 w-full rounded-pill" onClick={() => { if (!openIcsDataUrl(icsText())) toast.error("A1:視窗被擋"); }}>
              A1 新視窗 data URL
            </Button>
            <Button variant="outline" className="h-11 w-full rounded-pill" onClick={() => { if (!openIcsBlobUrl(icsText())) toast.error("A2:視窗被擋"); }}>
              A2 新視窗 blob URL
            </Button>
            <Button variant="outline" className="h-11 w-full rounded-pill" onClick={() => navigateIcsDataUrl(icsText())}>
              A3 本頁跳轉 data URL
            </Button>
            <Button variant="outline" className="h-11 w-full rounded-pill" onClick={() => openWebcalSubscription(icsText())}>
              B webcal 訂閱
            </Button>
          </section>
        )}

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
