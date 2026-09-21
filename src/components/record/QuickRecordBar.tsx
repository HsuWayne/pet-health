import { SlidersHorizontal } from "lucide-react";
import { Link } from "react-router";
import type { Pet } from "@/data/types";
import { useQuickTypes } from "@/hooks/useQuickTypes";
import { CATEGORY_CLASS, getRecordType } from "@/record-types";
import { useRecordSheet } from "./RecordSheetProvider";

export function QuickRecordBar({ pet }: { pet: Pet }) {
  const { codes } = useQuickTypes(pet.species);
  const sheet = useRecordSheet();
  return (
    <div role="group" aria-label="快速記錄" className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1">
      {codes.map((code) => {
        const def = getRecordType(code);
        if (!def) return null;
        const Icon = def.icon;
        return (
          <button
            key={code}
            type="button"
            onClick={() => sheet.openCreate(code, pet.id)}
            className="flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-pill border border-border bg-card px-4 text-sm font-semibold text-foreground shadow-card transition-colors active:bg-muted"
          >
            <Icon size={18} aria-hidden="true" className={CATEGORY_CLASS[def.category].text} />
            {def.label}
          </button>
        );
      })}
      <Link
        to="/more/quick-record"
        aria-label="快速記錄設定"
        className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-pill border border-border bg-card text-muted-foreground transition-colors active:bg-muted"
      >
        <SlidersHorizontal size={18} aria-hidden="true" />
      </Link>
    </div>
  );
}
