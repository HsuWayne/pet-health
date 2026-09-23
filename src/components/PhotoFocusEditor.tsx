import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { PhotoFocus } from "@/data/types";
import { DEFAULT_FOCUS, clampFocus, focusStyle, panFocus, zoomFocus } from "@/domain/photoFocus";
import { usePhotoUrl } from "@/hooks/usePhotoUrl";

interface PhotoFocusEditorProps {
  open: boolean;
  photoId: string | undefined;
  focus: PhotoFocus;
  onChange: (focus: PhotoFocus) => void;
  onClose: () => void;
}

interface Point {
  x: number;
  y: number;
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Drag with one finger to move the photo, pinch with two to zoom; the slider does the same on a mouse. */
export function PhotoFocusEditor({ open, photoId, focus, onChange, onClose }: PhotoFocusEditorProps) {
  const url = usePhotoUrl(photoId);
  const viewRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  // Mirrors the focus prop so several pointer moves inside one frame still compose.
  const focusRef = useRef(focus);
  focusRef.current = focus;

  // Safari fires its own pinch gestures on top of pointer events; ignore them.
  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const stop = (e: Event) => e.preventDefault();
    el.addEventListener("gesturestart", stop);
    return () => el.removeEventListener("gesturestart", stop);
  }, [open]);

  function apply(next: PhotoFocus) {
    focusRef.current = next;
    onChange(next);
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const previous = pointers.current.get(e.pointerId);
    if (!previous) return;
    const before = [...pointers.current.values()];
    const next: Point = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    const viewport = viewRef.current?.clientWidth ?? 0;
    if (before.length === 1) {
      apply(panFocus(focusRef.current, next.x - previous.x, next.y - previous.y, viewport));
      return;
    }
    if (before.length !== 2) return;
    const after = [...pointers.current.values()];
    const spread = distance(before[0], before[1]);
    const zoomed = spread > 0 ? zoomFocus(focusRef.current, distance(after[0], after[1]) / spread) : focusRef.current;
    const from = midpoint(before[0], before[1]);
    const to = midpoint(after[0], after[1]);
    apply(panFocus(zoomed, to.x - from.x, to.y - from.y, viewport));
  }

  function endPointer(e: React.PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="rounded-card border border-border shadow-card">
        <DialogHeader>
          <DialogTitle className="font-heading">調整頭像位置</DialogTitle>
          <DialogDescription>拖曳移動,雙指縮放</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-4">
          <div
            ref={viewRef}
            className="size-64 touch-none select-none overflow-hidden rounded-pill bg-muted"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endPointer}
            onPointerCancel={endPointer}
          >
            {url && <img src={url} alt="" draggable={false} className="size-full object-cover" style={focusStyle(focus)} />}
          </div>
          <input
            type="range"
            aria-label="縮放"
            min={1}
            max={4}
            step={0.05}
            value={focus.scale}
            onChange={(e) => apply(clampFocus({ ...focusRef.current, scale: Number(e.target.value) }))}
            className="h-11 w-full accent-primary"
          />
        </div>
        <DialogFooter className="flex-row justify-end gap-2">
          <Button type="button" variant="ghost" className="h-11 rounded-pill px-5" onClick={() => apply(DEFAULT_FOCUS)}>
            重設
          </Button>
          <Button type="button" className="h-11 rounded-pill px-5 font-semibold" onClick={onClose}>
            完成
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
