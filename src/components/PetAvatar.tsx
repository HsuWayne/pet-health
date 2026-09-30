import { Cat, Dog } from "lucide-react";
import type { Pet } from "@/data/types";
import { DEFAULT_FOCUS, focusStyle } from "@/domain/photoFocus";
import { usePhotoUrl } from "@/hooks/usePhotoUrl";

interface PetAvatarProps {
  pet: Pick<Pet, "name" | "species" | "photoId"> & Partial<Pick<Pet, "photoFocus">>;
  size?: number;
}

export function PetAvatar({ pet, size = 40 }: PetAvatarProps) {
  const url = usePhotoUrl(pet.photoId);
  const Icon = pet.species === "cat" ? Cat : Dog;
  return (
    <span
      title={!url && pet.photoId ? "照片尚未下載" : undefined}
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-pill bg-primary-soft text-primary"
      style={{ width: size, height: size }}
    >
      {url ? (
        <img src={url} alt={pet.name} width={size} height={size} className="size-full object-cover" style={focusStyle(pet.photoFocus ?? DEFAULT_FOCUS)} />
      ) : (
        <Icon size={Math.round(size * 0.55)} aria-hidden="true" />
      )}
    </span>
  );
}
