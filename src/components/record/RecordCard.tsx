import { CircleAlert } from "lucide-react";
import { PhotoThumb } from "@/components/PhotoThumb";
import type { PetRecord } from "@/data/types";
import { timeLabel } from "@/domain/time";
import { CATEGORY_CLASS, getRecordType } from "@/record-types";
import { summaryText } from "./recordSummary";

interface RecordCardProps {
  record: PetRecord;
  /** Shown as a small tag when listing several pets together. */
  petName?: string;
  onClick: () => void;
}

export function RecordCard({ record, petName, onClick }: RecordCardProps) {
  const def = getRecordType(record.type);
  const Icon = def?.icon ?? CircleAlert;
  const cls = def ? CATEGORY_CLASS[def.category] : { soft: "bg-muted", text: "text-muted-foreground", dot: "bg-muted-foreground" };
  const label = def?.label ?? "未知型別";
  const summary = summaryText(def, record);
  const showNote = record.note && !def?.noteRequired;

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full cursor-pointer items-start gap-3 rounded-card bg-card p-4 text-left shadow-card transition-colors active:bg-muted"
    >
      <span className={`mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-pill ${cls.soft} ${cls.text}`}>
        <Icon size={20} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="font-semibold">{label}</span>
          {petName && <span className="rounded-pill bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary-foreground">{petName}</span>}
          <span className="ml-auto text-sm text-muted-foreground">{timeLabel(record.occurredAt)}</span>
        </span>
        <span className="mt-0.5 block truncate text-sm text-foreground">{summary}</span>
        {showNote && <span className="mt-0.5 block truncate text-sm text-muted-foreground">{record.note}</span>}
        {record.photoIds.length > 0 && (
          <span className="mt-2 flex gap-2">
            {record.photoIds.slice(0, 3).map((id) => (
              <PhotoThumb key={id} photoId={id} size={44} />
            ))}
            {record.photoIds.length > 3 && <span className="self-center text-xs text-muted-foreground">+{record.photoIds.length - 3}</span>}
          </span>
        )}
      </span>
    </button>
  );
}
