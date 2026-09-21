import { useLiveQuery } from "dexie-react-hooks";
import { PawPrint } from "lucide-react";
import { Link } from "react-router";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";
import { PetSwitcher } from "@/components/PetSwitcher";
import { Fab } from "@/components/record/Fab";
import { QuickRecordBar } from "@/components/record/QuickRecordBar";
import { RecordCard } from "@/components/record/RecordCard";
import { useRecordSheet } from "@/components/record/RecordSheetProvider";
import { recordRepo } from "@/data/repos/recordRepo";
import { ALL_PETS } from "@/domain/pet";
import { useCurrentPet } from "@/hooks/usePets";

export default function HomePage() {
  const { pets, selection, pet, loading, select } = useCurrentPet();
  const sheet = useRecordSheet();
  const recent = useLiveQuery(
    () => (selection ? recordRepo.listRecent(selection === ALL_PETS ? null : selection, 10) : Promise.resolve([])),
    [selection],
  );

  if (loading) return <TopBar title="首頁" />;

  if (pets.length === 0) {
    return (
      <>
        <TopBar title="首頁" />
        <main className="px-4">
          <EmptyState
            icon={PawPrint}
            title="還沒有寵物"
            description="先新增一隻,就可以開始記錄。"
            action={
              <Link to="/more/pets/new" className="inline-flex h-11 items-center rounded-pill bg-primary px-6 font-semibold text-primary-foreground">
                新增寵物
              </Link>
            }
          />
        </main>
      </>
    );
  }

  return (
    <>
      <TopBar title="首頁" />
      <main className="space-y-6 px-4">
        <PetSwitcher pets={pets} selection={selection} onSelect={(id) => void select(id)} />
        {pet ? (
          <QuickRecordBar pet={pet} />
        ) : (
          <p className="px-1 text-sm text-muted-foreground">選擇一隻寵物即可使用快速記錄。</p>
        )}
        <section>
          <h2 className="mb-2 px-1 font-heading text-base">最近紀錄</h2>
          {recent && recent.length === 0 && <p className="px-1 text-sm text-muted-foreground">還沒有紀錄,按右下角的 + 開始。</p>}
          <ul className="space-y-3">
            {recent?.map((r) => (
              <li key={r.id}>
                <RecordCard record={r} petName={selection === ALL_PETS ? pets.find((p) => p.id === r.petId)?.name : undefined} onClick={() => sheet.openEdit(r)} />
              </li>
            ))}
          </ul>
        </section>
      </main>
      <Fab onClick={() => sheet.openTypePicker(pet ? pet.id : null)} />
    </>
  );
}
