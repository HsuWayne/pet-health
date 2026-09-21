import { Image } from "lucide-react";
import { usePhotoUrl } from "@/hooks/usePhotoUrl";

interface PhotoThumbProps {
  photoId: string;
  size?: number;
  alt?: string;
  onClick?: () => void;
}

export function PhotoThumb({ photoId, size = 64, alt = "照片", onClick }: PhotoThumbProps) {
  const url = usePhotoUrl(photoId);
  const content = url ? (
    <img src={url} alt={alt} width={size} height={size} className="size-full object-cover" />
  ) : (
    <Image size={20} aria-hidden="true" className="text-muted-foreground" />
  );
  const cls = "flex shrink-0 items-center justify-center overflow-hidden rounded-control bg-muted";
  if (!onClick) {
    return (
      <div className={cls} style={{ width: size, height: size }}>
        {content}
      </div>
    );
  }
  return (
    <button type="button" aria-label="查看照片" onClick={onClick} className={`${cls} cursor-pointer`} style={{ width: size, height: size }}>
      {content}
    </button>
  );
}
