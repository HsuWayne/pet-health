import { Plus } from "lucide-react";
import { Link } from "react-router";
import { PetAvatar } from "@/components/PetAvatar";
import type { Pet } from "@/data/types";
import { ALL_PETS } from "@/domain/pet";

interface PetSwitcherProps {
  pets: Pet[];
  selection: string;
  onSelect: (id: string) => void;
  /** The report is always for one pet. */
  hideAll?: boolean;
}

export function PetSwitcher({ pets, selection, onSelect, hideAll = false }: PetSwitcherProps) {
  const item = "flex min-w-11 cursor-pointer flex-col items-center gap-1 rounded-card px-1 py-1 transition-colors";
  return (
    <div className="-mx-4 flex gap-3 overflow-x-auto px-4 py-2" role="group" aria-label="切換寵物">
      {!hideAll && pets.length > 1 && (
        <button type="button" aria-pressed={selection === ALL_PETS} onClick={() => onSelect(ALL_PETS)} className={item}>
          <span
            className={`flex size-14 items-center justify-center rounded-pill border-2 font-heading text-sm ${
              selection === ALL_PETS ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground"
            }`}
          >
            全部
          </span>
          <span className="text-xs font-semibold">全部</span>
        </button>
      )}
      {pets.map((pet) => {
        const active = pet.id === selection;
        return (
          <button key={pet.id} type="button" aria-pressed={active} onClick={() => onSelect(pet.id)} className={item}>
            <span className={`rounded-pill border-2 p-0.5 ${active ? "border-primary" : "border-transparent"}`}>
              <PetAvatar pet={pet} size={52} />
            </span>
            <span className={`max-w-16 truncate text-xs font-semibold ${active ? "text-primary-strong" : "text-muted-foreground"}`}>{pet.name}</span>
          </button>
        );
      })}
      <Link to="/more/pets/new" aria-label="新增寵物" className={`${item} text-muted-foreground`}>
        <span className="flex size-14 items-center justify-center rounded-pill border-2 border-dashed border-border">
          <Plus size={22} aria-hidden="true" />
        </span>
        <span className="text-xs font-semibold">新增</span>
      </Link>
    </div>
  );
}
