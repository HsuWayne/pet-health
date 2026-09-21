import { X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { usePhotoUrl } from "@/hooks/usePhotoUrl";

interface PhotoViewerProps {
  photoId: string | undefined;
  onClose: () => void;
}

export function PhotoViewer({ photoId, onClose }: PhotoViewerProps) {
  const url = usePhotoUrl(photoId);
  return (
    <Dialog open={Boolean(photoId)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false} className="max-w-none border-0 bg-black/95 p-0 sm:max-w-none">
        <DialogTitle className="sr-only">照片</DialogTitle>
        {url && <img src={url} alt="照片" className="max-h-[90dvh] w-full object-contain" />}
        <button
          type="button"
          aria-label="關閉"
          onClick={onClose}
          className="absolute right-3 top-[calc(env(safe-area-inset-top)+12px)] flex size-11 cursor-pointer items-center justify-center rounded-pill bg-black/50 text-white"
        >
          <X size={22} />
        </button>
      </DialogContent>
    </Dialog>
  );
}
