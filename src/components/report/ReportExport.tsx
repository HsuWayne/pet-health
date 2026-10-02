import type { Ref } from "react";
import type { SectionView } from "@/components/report/sections";
import type { Pet } from "@/data/types";
import { ageText, SPECIES_LABEL } from "@/domain/pet";
import type { IsoRange } from "@/domain/report/range";
import { dayKey } from "@/domain/time";
import { MEDICAL_DISCLAIMER } from "@/record-types/skinCodes";

interface ReportExportProps {
  ref: Ref<HTMLDivElement>;
  pet: Pet;
  range: IsoRange;
  /** Only the sections to put in the image. */
  sections: SectionView[];
}

const day = (at: string | Date) => dayKey(at).replaceAll("-", "/");

/** The long-image layout: fixed width, every section expanded, no controls, no photos. */
export function ReportExport({ ref, pet, range, sections }: ReportExportProps) {
  const now = new Date();
  const age = ageText(pet.birthday, now);
  return (
    <div ref={ref} className="w-[390px] space-y-4 bg-card p-5 text-foreground">
      <header className="space-y-1">
        <p className="font-heading text-xl">{pet.name} 健康報告</p>
        <p className="text-sm text-muted-foreground">{`${SPECIES_LABEL[pet.species]}${age ? ` · ${age}` : ""}`}</p>
        <p className="text-sm text-muted-foreground">{`期間 ${day(range.from)}–${day(range.to)} · 產生日期 ${day(now)}`}</p>
      </header>
      {sections.map((s) => (
        <section key={s.key}>
          <h2 className="border-b border-border pb-1 font-heading text-base">{s.title}</h2>
          <div className="space-y-2 pt-2 text-sm">{s.body}</div>
        </section>
      ))}
      <p className="text-xs text-muted-foreground">{MEDICAL_DISCLAIMER}</p>
    </div>
  );
}
