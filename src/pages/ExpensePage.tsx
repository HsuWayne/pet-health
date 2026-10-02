import { ChevronLeft, ChevronRight, PawPrint, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";
import { PetSwitcher } from "@/components/PetSwitcher";
import { CategoryBars } from "@/components/expense/CategoryBars";
import { ExpenseList } from "@/components/expense/ExpenseList";
import { MonthBars } from "@/components/expense/MonthBars";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Fab } from "@/components/record/Fab";
import { useRecordSheet } from "@/components/record/RecordSheetProvider";
import { recordRepo } from "@/data/repos/recordRepo";
import { type ExpenseRow, formatAmount, monthSummary, yearSummary } from "@/domain/expense/expense";
import { ALL_PETS } from "@/domain/pet";
import { monthRangeIso, yearRangeIso } from "@/domain/time";
import { useExpenses } from "@/hooks/useExpenses";
import { useCurrentPet } from "@/hooks/usePets";

type Mode = "month" | "year";
const MODES: { value: Mode; label: string }[] = [
  { value: "month", label: "月" },
  { value: "year", label: "年" },
];
const stepButton = "flex size-11 cursor-pointer items-center justify-center rounded-pill transition-colors active:bg-muted";

export default function ExpensePage() {
  const { pets, selection, pet, loading, select } = useCurrentPet();
  const sheet = useRecordSheet();
  const [mode, setMode] = useState<Mode>("month");
  const [period, setPeriod] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });
  const range = useMemo(() => (mode === "month" ? monthRangeIso(period.year, period.month) : yearRangeIso(period.year)), [mode, period.year, period.month]);
  const petIds = useMemo(() => pets.map((p) => p.id), [pets]);
  const rows = useExpenses(selection, petIds, range);

  if (loading) return <TopBar title="記帳" />;

  if (pets.length === 0) {
    return (
      <>
        <TopBar title="記帳" />
        <main className="px-4">
          <EmptyState
            icon={PawPrint}
            title="還沒有寵物"
            description="先新增一隻毛孩,就可以開始記帳。"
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

  function step(delta: number) {
    setPeriod((p) => {
      if (mode === "year") return { ...p, year: p.year + delta };
      const d = new Date(p.year, p.month - 1 + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() + 1 };
    });
  }

  async function open(row: ExpenseRow) {
    const record = await recordRepo.get(row.recordId);
    if (record && !record.deletedAt) sheet.openEdit(record);
  }

  const list = rows ?? [];
  const yearly = mode === "year" ? yearSummary(list, period.year) : null;
  const summary = yearly ?? monthSummary(list);
  const unit = mode === "month" ? "月" : "年";
  const petNameById = selection === ALL_PETS ? new Map(pets.map((p) => [p.id, p.name])) : undefined;

  return (
    <>
      <TopBar title="記帳" />
      <main className="space-y-5 px-4 pb-20">
        <PetSwitcher pets={pets} selection={selection} onSelect={(id) => void select(id)} />

        <ChoiceChips ariaLabel="檢視" options={MODES} value={mode} onChange={(v) => v && setMode(v)} />

        <div className="flex items-center justify-between">
          <button type="button" aria-label={`上一${unit}`} onClick={() => step(-1)} className={stepButton}>
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <h2 className="font-heading text-lg">{mode === "month" ? `${period.year} 年 ${period.month} 月` : `${period.year} 年`}</h2>
          <button type="button" aria-label={`下一${unit}`} onClick={() => step(1)} className={stepButton}>
            <ChevronRight size={22} aria-hidden="true" />
          </button>
        </div>

        <section aria-label="支出總額" className="rounded-card bg-card p-4 shadow-card">
          <p className="text-xs font-semibold text-muted-foreground">{mode === "month" ? "當月支出" : "全年支出"}</p>
          <p className="mt-1 font-heading text-3xl leading-none">{rows === undefined ? "…" : formatAmount(summary.total)}</p>
        </section>

        {rows !== undefined && list.length === 0 && (
          <EmptyState icon={Wallet} title={mode === "month" ? "這個月沒有支出" : "這一年沒有支出"} description="按右下角的 + 記一筆;有填費用的就醫紀錄也會算進來。" />
        )}
        {list.length > 0 && (
          <>
            {yearly && (
              <MonthBars
                byMonth={yearly.byMonth}
                onPick={(month) => {
                  setPeriod({ year: period.year, month });
                  setMode("month");
                }}
              />
            )}
            <CategoryBars summary={summary} />
            {mode === "month" && <ExpenseList rows={list} petNameById={petNameById} onOpen={(row) => void open(row)} />}
          </>
        )}
      </main>
      <Fab label="新增支出" onClick={() => sheet.openCreate("expense", pet?.id ?? pets[0].id)} />
    </>
  );
}
