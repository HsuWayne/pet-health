import { useLiveQuery } from "dexie-react-hooks";
import { ChevronRight, PawPrint } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";
import { PetAvatar } from "@/components/PetAvatar";
import { PetSwitcher } from "@/components/PetSwitcher";
import { StatTile } from "@/components/StatTile";
import { Fab } from "@/components/record/Fab";
import { QuickRecordBar } from "@/components/record/QuickRecordBar";
import { RecordCard } from "@/components/record/RecordCard";
import { useRecordSheet } from "@/components/record/RecordSheetProvider";
import { TodoList } from "@/components/todo/TodoList";
import { recordRepo } from "@/data/repos/recordRepo";
import type { PetRecord } from "@/data/types";
import { ALL_PETS, SPECIES_LABEL, ageText, daysSince, daysUntilAnniversary } from "@/domain/pet";
import { dayKey, dayRangeIso } from "@/domain/time";
import { todoWindow } from "@/domain/todo/buildTodos";
import { useCurrentPet } from "@/hooks/usePets";
import { useToday } from "@/hooks/useToday";

export default function HomePage() {
  const { pets, selection, pet, loading, select } = useCurrentPet();
  const sheet = useRecordSheet();
  const today = new Date();
  const petQuery = selection === ALL_PETS ? null : selection;
  const todayKey = useToday();
  const todoDays = useMemo(() => todoWindow(todayKey), [todayKey]);

  const allTodayRecords = useLiveQuery(() => {
    if (!selection) return Promise.resolve([]);
    const { from, to } = dayRangeIso(todayKey);
    return recordRepo.listBetween(petQuery, from, to);
  }, [selection, todayKey]);
  const petIdsKey = pets.map((p) => p.id).join(",");
  const recent = useLiveQuery(
    () => (selection ? recordRepo.listRecent(petQuery, 3, selection === ALL_PETS ? petIdsKey.split(",") : undefined) : Promise.resolve([])),
    [selection, petIdsKey],
  );
  const latestWeight = useLiveQuery(() => (pet ? recordRepo.latestOfType(pet.id, "weight") : Promise.resolve(undefined)), [pet?.id]);

  // An all-pets query (petId = null) also returns archived pets' records; drop those.
  const activeIds = useMemo(() => new Set(pets.map((p) => p.id)), [pets]);
  const keepActive = (list: PetRecord[] | undefined) => (list && selection === ALL_PETS ? list.filter((r) => activeIds.has(r.petId)) : list);
  const todayRecords = useMemo(() => keepActive(allTodayRecords), [allTodayRecords, selection, activeIds]);

  if (loading) return <TopBar title="首頁" />;

  if (pets.length === 0) {
    return (
      <>
        <TopBar title="首頁" />
        <main className="px-4">
          <EmptyState
            icon={PawPrint}
            title="還沒有寵物"
            description="先新增一隻毛孩,就可以開始記錄。"
            action={
              <Link to="/more/pets/new" className="inline-flex h-11 items-center rounded-pill bg-primary px-6 font-semibold text-primary-foreground">
                新增寵物
              </Link>
            }
          />
        </main>
      </>
    );
  }

  const nextAnniversary = pet?.anniversaries
    .map((a) => ({ name: a.name, days: daysUntilAnniversary(a.date, today) }))
    .sort((a, b) => a.days - b.days)[0];
  const weightKg = latestWeight ? (latestWeight.payload as { kg: number }).kg : undefined;

  return (
    <>
      <TopBar title="首頁" />
      <main className="space-y-5 px-4 pb-20">
        <PetSwitcher pets={pets} selection={selection} onSelect={(id) => void select(id)} />

        {pet ? (
          <section aria-label="寵物摘要" className="flex items-center gap-4 rounded-card bg-card p-4 shadow-card">
            <PetAvatar pet={pet} size={64} />
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-heading text-xl">{pet.name}</h2>
              <p className="text-sm text-muted-foreground">
                {SPECIES_LABEL[pet.species]}
                {ageText(pet.birthday, today) ? ` · ${ageText(pet.birthday, today)}` : ""}
                {pet.breed ? ` · ${pet.breed}` : ""}
              </p>
              {pet.homecomingDate && <p className="text-sm text-muted-foreground">到家第 {daysSince(pet.homecomingDate, today) + 1} 天</p>}
            </div>
            <Link to={`/more/pets/${pet.id}`} aria-label="編輯寵物" className="flex size-11 items-center justify-center rounded-pill text-muted-foreground active:bg-muted">
              <ChevronRight size={22} />
            </Link>
          </section>
        ) : (
          <section aria-label="寵物摘要" className="rounded-card bg-card p-4 shadow-card">
            <h2 className="font-heading text-xl">全部寵物</h2>
            <p className="text-sm text-muted-foreground">{pets.map((p) => p.name).join("、")}</p>
          </section>
        )}

        <TodoList days={todoDays} selection={selection} showOverdueGroup />

        <div className="grid grid-cols-3 gap-2">
          <StatTile value={todayRecords?.length ?? 0} unit="筆" label="今日紀錄" />
          {pet ? (
            <>
              <StatTile value={weightKg ?? "—"} unit={weightKg ? "kg" : undefined} label="最近體重" sub={latestWeight ? dayKey(latestWeight.occurredAt) : "尚未記錄"} />
              <StatTile value={nextAnniversary ? nextAnniversary.days : "—"} unit={nextAnniversary ? "天" : undefined} label="下個紀念日" sub={nextAnniversary?.name ?? "未設定"} />
            </>
          ) : (
            <StatTile value={pets.length} unit="隻" label="寵物" />
          )}
        </div>

        {pet ? <QuickRecordBar pet={pet} /> : <p className="px-1 text-sm text-muted-foreground">選擇一隻寵物即可使用快速記錄。</p>}

        <section>
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="font-heading text-base">最近紀錄</h2>
            <Link to="/calendar" className="inline-flex min-h-11 items-center px-2 -mr-2 text-sm font-semibold text-primary-strong">
              查看全部
            </Link>
          </div>
          {recent && recent.length === 0 && <p className="px-1 text-sm text-muted-foreground">還沒有紀錄,用上面的快速記錄或右下角的 + 開始。</p>}
          <ul className="space-y-3">
            {recent?.map((r) => (
              <li key={r.id}>
                <RecordCard record={r} petName={selection === ALL_PETS ? pets.find((p) => p.id === r.petId)?.name : undefined} onClick={() => sheet.openEdit(r)} />
              </li>
            ))}
          </ul>
        </section>
      </main>
      <Fab onClick={() => sheet.openTypePicker(pet ? pet.id : null)} />
    </>
  );
}
