import { PawPrint } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";
import { PetSwitcher } from "@/components/PetSwitcher";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { ReportBody } from "@/components/report/ReportBody";
import { Input } from "@/components/ui/input";
import { customRange, lastDaysRange, type RangeError } from "@/domain/report/range";
import { dayKey } from "@/domain/time";
import { useCurrentPet } from "@/hooks/usePets";
import { useReport, useReportDefaultDays } from "@/hooks/useReport";
import { useToday } from "@/hooks/useToday";
import { MEDICAL_DISCLAIMER } from "@/record-types/skinCodes";

type Preset = "30" | "90" | "custom";
const PRESETS: { value: Preset; label: string }[] = [
  { value: "30", label: "近 30 天" },
  { value: "90", label: "近 90 天" },
  { value: "custom", label: "自訂" },
];
const RANGE_ERROR_TEXT: Record<RangeError, string> = { order: "開始日不能晚於結束日", tooLong: "最長一年" };

export default function ReportPage() {
  const { pets, pet, loading, select } = useCurrentPet();
  const today = useToday();
  const { days, save } = useReportDefaultDays();
  /** null follows the remembered period. */
  const [choice, setChoice] = useState<Preset | null>(null);
  const [custom, setCustom] = useState({ from: "", to: "" });

  const preset: Preset | undefined = choice ?? (days === undefined ? undefined : days === 90 ? "90" : "30");
  const resolved = useMemo(() => {
    if (!preset) return null;
    return preset === "custom" ? customRange(custom.from, custom.to) : lastDaysRange(today, Number(preset));
  }, [preset, custom.from, custom.to, today]);
  const range = resolved && !("error" in resolved) ? resolved : null;
  const rangeError = resolved && "error" in resolved ? resolved.error : null;

  // The report is for one pet: in all-pets mode show the first one without changing the setting.
  const viewPet = pet ?? pets[0] ?? null;
  const data = useReport(viewPet?.id, range);

  if (loading) return <TopBar title="報告" />;

  if (!viewPet) {
    return (
      <>
        <TopBar title="報告" />
        <main className="px-4">
          <EmptyState
            icon={PawPrint}
            title="還沒有寵物"
            description="先新增一隻毛孩,就可以看報告。"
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

  function pick(value: Preset | undefined) {
    if (!value) return;
    if (value === "custom") {
      // Start from the period on screen; the chips only render once a preset range exists.
      if (range) setCustom({ from: dayKey(range.from), to: dayKey(range.to) });
    } else {
      void save(value === "90" ? 90 : 30);
    }
    setChoice(value);
  }

  // A cleared date input reports ""; keep the last valid day instead.
  function setDay(field: "from" | "to", value: string) {
    if (value) setCustom((c) => ({ ...c, [field]: value }));
  }

  return (
    <>
      <TopBar title="報告" />
      <main className="space-y-4 px-4 pb-20">
        <PetSwitcher hideAll pets={pets} selection={viewPet.id} onSelect={(id) => void select(id)} />

        {preset && <ChoiceChips ariaLabel="期間" options={PRESETS} value={preset} onChange={pick} />}

        {preset === "custom" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="開始" htmlFor="report-from" error={rangeError ? RANGE_ERROR_TEXT[rangeError] : undefined}>
              <Input id="report-from" type="date" className="h-12 text-base" value={custom.from} max={today} onChange={(e) => setDay("from", e.target.value)} />
            </Field>
            <Field label="結束" htmlFor="report-to">
              <Input id="report-to" type="date" className="h-12 text-base" value={custom.to} max={today} onChange={(e) => setDay("to", e.target.value)} />
            </Field>
          </div>
        )}

        {range && data && <ReportBody key={`${viewPet.id}|${range.from}|${range.to}`} pet={viewPet} data={data} range={range} />}

        <p className="text-xs text-muted-foreground">{MEDICAL_DISCLAIMER}</p>
      </main>
    </>
  );
}
