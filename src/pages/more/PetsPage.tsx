import { ChevronRight, PawPrint, Plus } from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import { Link } from "react-router";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";
import { PetAvatar } from "@/components/PetAvatar";
import { petRepo } from "@/data/repos/petRepo";
import type { Pet } from "@/data/types";
import { SPECIES_LABEL, ageText } from "@/domain/pet";

function PetRow({ pet }: { pet: Pet }) {
  const age = ageText(pet.birthday, new Date());
  return (
    <li>
      <Link
        to={`/more/pets/${pet.id}`}
        className="flex min-h-16 cursor-pointer items-center gap-3 rounded-card bg-card px-4 py-3 shadow-card transition-colors active:bg-muted"
      >
        <PetAvatar pet={pet} size={44} />
        <span className="flex-1">
          <span className="block font-heading text-base">{pet.name}</span>
          <span className="block text-sm text-muted-foreground">
            {SPECIES_LABEL[pet.species]}
            {age ? ` · ${age}` : ""}
            {pet.archivedAt ? " · 已封存" : ""}
          </span>
        </span>
        <ChevronRight size={20} aria-hidden="true" className="text-muted-foreground" />
      </Link>
    </li>
  );
}

export default function PetsPage() {
  const pets = useLiveQuery(() => petRepo.listAll(), []);
  const active = pets?.filter((p) => !p.archivedAt) ?? [];
  const archived = pets?.filter((p) => p.archivedAt) ?? [];
  const addLink = (
    <Link to="/more/pets/new" aria-label="新增寵物" className="flex size-11 cursor-pointer items-center justify-center rounded-pill text-primary-strong transition-colors active:bg-muted">
      <Plus size={24} />
    </Link>
  );

  return (
    <>
      <TopBar title="寵物" back right={addLink} />
      <main className="space-y-6 px-4">
        {pets && pets.length === 0 && (
          <EmptyState
            icon={PawPrint}
            title="還沒有寵物"
            description="先新增一隻,之後的紀錄都會掛在牠名下。"
            action={
              <Link to="/more/pets/new" className="inline-flex h-11 items-center rounded-pill bg-primary px-6 font-semibold text-primary-foreground">
                新增寵物
              </Link>
            }
          />
        )}
        {active.length > 0 && (
          <ul className="space-y-3">
            {active.map((p) => (
              <PetRow key={p.id} pet={p} />
            ))}
          </ul>
        )}
        {archived.length > 0 && (
          <section>
            <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">已封存</h2>
            <ul className="space-y-3 opacity-70">
              {archived.map((p) => (
                <PetRow key={p.id} pet={p} />
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  );
}
