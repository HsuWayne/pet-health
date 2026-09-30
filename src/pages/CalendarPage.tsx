import { useLiveQuery } from "dexie-react-hooks";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { TopBar } from "@/app/TopBar";
import { CategoryDot } from "@/components/CategoryDot";
import { EmptyState } from "@/components/EmptyState";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Fab } from "@/components/record/Fab";
import { RecordCard } from "@/components/record/RecordCard";
import { useRecordSheet } from "@/components/record/RecordSheetProvider";
import { TodoList } from "@/components/todo/TodoList";
import { recordRepo } from "@/data/repos/recordRepo";
import type { PetRecord } from "@/data/types";
import { categoryDots, dayHeading, groupByDay, monthGrid, monthRange, monthTitle, shiftMonth } from "@/domain/calendar";
import { ALL_PETS } from "@/domain/pet";
import { dayKey, nowIso } from "@/domain/time";
import { useCurrentPet } from "@/hooks/usePets";
import { getRecordType, listRecordTypes } from "@/record-types";

type Mode = "month" | "timeline";
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
const TIMELINE_STEP_DAYS = 90;

export default function CalendarPage() {
  const { pets, selection, pet, loading } = useCurrentPet();
  const sheet = useRecordSheet();
  const today = new Date();
  const [mode, setMode] = useState<Mode>("month");
  const [ym, setYm] = useState({ year: today.getFullYear(), month: today.getMonth() + 1 });
  const [selectedDay, setSelectedDay] = useState(dayKey(today));
  const [typeFilter, setTypeFilter] = useState("all");
  const [timelineDays, setTimelineDays] = useState(TIMELINE_STEP_DAYS);

  const petQuery = selection === ALL_PETS ? null : selection;
  const petName = (r: PetRecord) => (selection === ALL_PETS ? pets.find((p) => p.id === r.petId)?.name : undefined);

  function goToMonth(delta: number) {
    const next = shiftMonth(ym.year, ym.month, delta);
    setYm(next);
    const isCurrentMonth = next.year === today.getFullYear() && next.month === today.getMonth() + 1;
    setSelectedDay(isCurrentMonth ? dayKey(today) : `${next.year}-${String(next.month).padStart(2, "0")}-01`);
  }

  const allMonthRecords = useLiveQuery(() => {
    if (!selection || mode !== "month") return Promise.resolve([] as PetRecord[]);
    const { from, to } = monthRange(ym.year, ym.month);
    return recordRepo.listBetween(petQuery, from, to);
  }, [selection, mode, ym.year, ym.month]);

  const allTimelineRecords = useLiveQuery(() => {
    if (!selection || mode !== "timeline") return Promise.resolve([] as PetRecord[]);
    const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - timelineDays).toISOString();
    return recordRepo.listBetween(petQuery, from, nowIso());
  }, [selection, mode, timelineDays]);

  // An all-pets query (petId = null) also returns archived pets' records; drop those.
  const activeIds = useMemo(() => new Set(pets.map((p) => p.id)), [pets]);
  const keepActive = (list: PetRecord[] | undefined) => (list && selection === ALL_PETS ? list.filter((r) => activeIds.has(r.petId)) : list);
  const monthRecords = useMemo(() => keepActive(allMonthRecords), [allMonthRecords, selection, activeIds]);
  const timelineRecords = useMemo(() => keepActive(allTimelineRecords), [allTimelineRecords, selection, activeIds]);

  const cells = useMemo(() => monthGrid(ym.year, ym.month), [ym]);
  const dots = useMemo(() => categoryDots(monthRecords ?? [], (t) => getRecordType(t)?.category), [monthRecords]);
  const byDay = useMemo(() => groupByDay(monthRecords ?? []), [monthRecords]);
  const dayRecords = byDay.get(selectedDay) ?? [];
  const todoDays = useMemo(() => [selectedDay], [selectedDay]);

  // Default-for-this-species types, plus any type actually present in the loaded records
  // (a cat may have an outing record). Registry order.
  const filterOptions = useMemo(() => {
    const codes = new Set(listRecordTypes(pet?.species).map((d) => d.code));
    for (const r of monthRecords ?? []) codes.add(r.type);
    for (const r of timelineRecords ?? []) codes.add(r.type);
    const defs = listRecordTypes().filter((d) => codes.has(d.code));
    return [{ value: "all", label: "全部" }, ...defs.map((d) => ({ value: d.code, label: d.label }))];
  }, [pet?.species, monthRecords, timelineRecords]);
  const timelineGroups = useMemo(() => {
    const filtered = (timelineRecords ?? []).filter((r) => typeFilter === "all" || r.type === typeFilter);
    return [...groupByDay(filtered.slice().reverse()).entries()];
  }, [timelineRecords, typeFilter]);

  if (loading) return <TopBar title="日曆" />;

  return (
    <>
      <TopBar title="日曆" />
      <main className="space-y-4 px-4">
        <ChoiceChips ariaLabel="檢視模式" options={[{ value: "month", label: "月曆" }, { value: "timeline", label: "時間軸" }]} value={mode} onChange={(v) => v && setMode(v)} />

        {mode === "month" && (
          <>
            <div className="flex items-center justify-between">
              <button type="button" aria-label="上個月" onClick={() => goToMonth(-1)} className="flex size-11 cursor-pointer items-center justify-center rounded-pill active:bg-muted">
                <ChevronLeft size={24} />
              </button>
              <div className="flex items-center gap-2">
                <h2 className="font-heading text-lg">{monthTitle(ym.year, ym.month)}</h2>
                <button
                  type="button"
                  onClick={() => {
                    setYm({ year: today.getFullYear(), month: today.getMonth() + 1 });
                    setSelectedDay(dayKey(today));
                  }}
                  className="h-11 cursor-pointer rounded-pill bg-primary-soft px-4 text-sm font-semibold text-primary-foreground"
                >
                  今天
                </button>
              </div>
              <button type="button" aria-label="下個月" onClick={() => goToMonth(1)} className="flex size-11 cursor-pointer items-center justify-center rounded-pill active:bg-muted">
                <ChevronRight size={24} />
              </button>
            </div>

            <div className="rounded-card bg-card p-2 shadow-card">
              <div className="grid grid-cols-7 text-center text-xs font-semibold text-muted-foreground">
                {WEEKDAYS.map((w) => (
                  <div key={w} className="py-1">
                    {w}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {cells.map((cell) => {
                  const isToday = cell.key === dayKey(today);
                  const selected = cell.key === selectedDay;
                  const d = cell.key.split("-");
                  return (
                    <button
                      key={cell.key}
                      type="button"
                      aria-label={`${Number(d[1])}月${Number(d[2])}日`}
                      aria-pressed={selected}
                      onClick={() => setSelectedDay(cell.key)}
                      className={`flex min-h-12 cursor-pointer flex-col items-center justify-start gap-1 rounded-control py-1 transition-colors ${
                        selected ? "bg-primary-soft" : "active:bg-muted"
                      } ${cell.inMonth ? "text-foreground" : "text-muted-foreground/60"}`}
                    >
                      <span className={`flex size-7 items-center justify-center rounded-pill text-sm ${isToday ? "bg-primary font-semibold text-primary-foreground" : ""}`}>{cell.day}</span>
                      <span className="flex h-2 gap-0.5">
                        {(dots.get(cell.key) ?? []).map((c) => (
                          <span key={c} data-category={c} className="flex">
                            <CategoryDot category={c} size={6} />
                          </span>
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <TodoList days={todoDays} selection={selection} showOverdueGroup={false} />

            <section>
              <h2 className="mb-2 px-1 font-heading text-base">{dayHeading(selectedDay, today)}</h2>
              {dayRecords.length === 0 ? (
                <p className="px-1 text-sm text-muted-foreground">這天沒有紀錄。</p>
              ) : (
                <ul className="space-y-3">
                  {dayRecords.map((r) => (
                    <li key={r.id}>
                      <RecordCard record={r} petName={petName(r)} onClick={() => sheet.openEdit(r)} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}

        {mode === "timeline" && (
          <>
            <ChoiceChips ariaLabel="型別篩選" options={filterOptions} value={typeFilter} onChange={(v) => setTypeFilter(v ?? "all")} />
            {timelineRecords && timelineGroups.length === 0 && <EmptyState icon={CalendarDays} title="這段期間沒有紀錄" description={`最近 ${timelineDays} 天`} />}
            {timelineGroups.map(([key, list]) => (
              <section key={key}>
                <h2 className="mb-2 px-1 font-heading text-base">{dayHeading(key, today)}</h2>
                <ul className="space-y-3">
                  {list.map((r) => (
                    <li key={r.id}>
                      <RecordCard record={r} petName={petName(r)} onClick={() => sheet.openEdit(r)} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <button
              type="button"
              onClick={() => setTimelineDays((d) => d + TIMELINE_STEP_DAYS)}
              className="h-11 w-full cursor-pointer rounded-pill border border-border bg-card text-sm font-semibold transition-colors active:bg-muted"
            >
              載入更早(目前顯示最近 {timelineDays} 天)
            </button>
          </>
        )}
      </main>
      {pets.length > 0 && <Fab onClick={() => sheet.openTypePicker(pet ? pet.id : null)} />}
    </>
  );
}
