import { ImageDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ReportExport } from "@/components/report/ReportExport";
import { ReportSection } from "@/components/report/ReportSection";
import { NO_RECORDS, reportSections, type SectionView } from "@/components/report/sections";
import type { Pet } from "@/data/types";
import { exportScale } from "@/domain/report/chart";
import { exportFileName, type IsoRange } from "@/domain/report/range";
import type { ReportData } from "@/domain/report/report";
import { nodeToPngFile } from "@/platform/exportImage";
import { shareOrDownload } from "@/platform/share";

interface ReportBodyProps {
  pet: Pet;
  data: ReportData;
  range: IsoRange;
}

/** Mounted with a key of pet + range, so a new pet or period starts from the default open state. */
export function ReportBody({ pet, data, range }: ReportBodyProps) {
  const sections = reportSections(data, range);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [exporting, setExporting] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);
  const isOpen = (s: SectionView) => toggled[s.key] ?? s.hasData;
  // A collapsed section is the owner's choice not to send it.
  const exportable = sections.filter((s) => s.hasData && isOpen(s));
  const fileName = exportFileName(pet.name, range);

  // The export layout only exists while exporting; it is in the DOM by the time this effect runs.
  useEffect(() => {
    if (!exporting) return;
    void (async () => {
      try {
        await document.fonts.ready;
        const node = exportRef.current;
        if (!node) throw new Error("export layout is not mounted");
        const file = await nodeToPngFile(node, fileName, exportScale(node.offsetWidth, node.offsetHeight));
        await shareOrDownload(file);
      } catch {
        toast.error("長圖產生失敗");
      } finally {
        setExporting(false);
      }
    })();
  }, [exporting, fileName]);

  return (
    <div className="space-y-3">
      <button
        type="button"
        disabled={exporting || exportable.length === 0}
        onClick={() => setExporting(true)}
        className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-pill bg-primary font-semibold text-primary-foreground transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
      >
        <ImageDown size={20} aria-hidden="true" />
        {exporting ? "產生中…" : "輸出長圖"}
      </button>

      {sections.map((s) => (
        <ReportSection key={s.key} title={s.title} summary={s.hasData ? s.summary : NO_RECORDS} open={isOpen(s)} onToggle={() => setToggled((t) => ({ ...t, [s.key]: !isOpen(s) }))}>
          {s.hasData ? s.body : <p className="text-muted-foreground">{NO_RECORDS}</p>}
        </ReportSection>
      ))}

      {exporting && (
        <div aria-hidden="true" className="pointer-events-none fixed top-0 -left-[10000px]">
          <ReportExport ref={exportRef} pet={pet} range={range} sections={exportable} />
        </div>
      )}
    </div>
  );
}
