import { Camera, Images, LoaderCircle, X } from "lucide-react";
import { useState } from "react";
import { PhotoThumb } from "@/components/PhotoThumb";
import { PhotoViewer } from "@/components/PhotoViewer";
import { usePhotoCapture } from "@/hooks/usePhotoCapture";

interface PhotoPickerProps {
  value: string[];
  onChange: (ids: string[]) => void;
  max?: number;
}

export function PhotoPicker({ value, onChange, max = 4 }: PhotoPickerProps) {
  const { busy, capture } = usePhotoCapture();
  const [viewing, setViewing] = useState<string>();
  const full = value.length >= max;

  async function add(source: "camera" | "library") {
    const id = await capture(source);
    if (id) onChange([...value, id]);
  }

  const btn = "flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-control border border-border bg-card text-sm font-semibold transition-colors active:bg-muted disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <button type="button" className={btn} disabled={busy || full} onClick={() => add("camera")}>
          {busy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <Camera size={18} aria-hidden="true" />}
          拍照
        </button>
        <button type="button" className={btn} disabled={busy || full} onClick={() => add("library")}>
          <Images size={18} aria-hidden="true" />
          相簿
        </button>
      </div>
      {value.length > 0 && (
        <ul className="flex gap-2 overflow-x-auto py-1">
          {value.map((id) => (
            <li key={id} className="relative shrink-0">
              <PhotoThumb photoId={id} size={72} onClick={() => setViewing(id)} />
              <button
                type="button"
                aria-label="移除照片"
                onClick={() => onChange(value.filter((x) => x !== id))}
                className="absolute -right-3 -top-3 flex size-11 cursor-pointer items-center justify-center"
              >
                <span className="flex size-6 items-center justify-center rounded-pill bg-foreground text-background shadow-card">
                  <X size={14} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">最多 {max} 張,存前會壓縮到長邊 1600px。</p>
      <PhotoViewer photoId={viewing} onClose={() => setViewing(undefined)} />
    </div>
  );
}
