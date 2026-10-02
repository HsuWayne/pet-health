import { useState } from "react";
import { ReportSection } from "@/components/report/ReportSection";
import { NO_RECORDS, reportSections, type SectionView } from "@/components/report/sections";
import type { IsoRange } from "@/domain/report/range";
import type { ReportData } from "@/domain/report/report";

interface ReportBodyProps {
  data: ReportData;
  range: IsoRange;
}

/** Mounted with a key of pet + range, so a new pet or period starts from the default open state. */
export function ReportBody({ data, range }: ReportBodyProps) {
  const sections = reportSections(data, range);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const isOpen = (s: SectionView) => toggled[s.key] ?? s.hasData;

  return (
    <div className="space-y-3">
      {sections.map((s) => (
        <ReportSection key={s.key} title={s.title} summary={s.hasData ? s.summary : NO_RECORDS} open={isOpen(s)} onToggle={() => setToggled((t) => ({ ...t, [s.key]: !isOpen(s) }))}>
          {s.hasData ? s.body : <p className="text-muted-foreground">{NO_RECORDS}</p>}
        </ReportSection>
      ))}
    </div>
  );
}
