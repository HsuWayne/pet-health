import { ChevronRight, Package, Plus } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";
import { estimateText } from "@/domain/inventory/format";
import { type InventoryView, useInventory } from "@/hooks/useInventory";

function ItemRow({ view }: { view: InventoryView }) {
  const due = view.estimate?.needsRestock === true;
  return (
    <li className="border-b border-border last:border-b-0">
      <Link to={`/more/inventory/${view.item.id}`} className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2 transition-colors active:bg-muted">
        <span className="min-w-0 flex-1">
          <span className={`block truncate font-semibold ${due ? "text-destructive" : ""}`}>{view.item.name}</span>
          <span className={`block text-sm ${due ? "text-destructive" : "text-muted-foreground"}`}>
            {view.titles.join("、")} · {estimateText(view.estimate)}
          </span>
        </span>
        <ChevronRight size={20} aria-hidden="true" className="text-muted-foreground" />
      </Link>
    </li>
  );
}

function Section({ title, views }: { title: string; views: InventoryView[] }) {
  if (views.length === 0) return null;
  return (
    <section>
      <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{title}</h2>
      <ul className="overflow-hidden rounded-card bg-card shadow-card">
        {views.map((v) => (
          <ItemRow key={v.item.id} view={v} />
        ))}
      </ul>
    </section>
  );
}

export default function InventoryPage() {
  const navigate = useNavigate();
  const { views, pets, schedules, loading } = useInventory();
  if (loading) return <TopBar title="庫存" back />;
  const activeIds = new Set(pets.map((p) => p.id));
  const canAdd = schedules.some((s) => s.active && activeIds.has(s.petId));

  function add() {
    if (canAdd) navigate("/more/inventory/new");
    else toast.error("先建一個提醒排程,再把它用的東西加進來");
  }
  const addButton = (
    <button type="button" onClick={add} aria-label="新增庫存" className="flex size-11 cursor-pointer items-center justify-center rounded-pill text-primary-strong transition-colors active:bg-muted">
      <Plus size={24} />
    </button>
  );

  return (
    <>
      <TopBar title="庫存" back right={addButton} />
      <main className="space-y-5 px-4">
        {views.length === 0 ? (
          <EmptyState
            icon={Package}
            title="還沒有庫存項目"
            description="先建好提醒排程,再把它用的東西加進來;快用完時首頁會出現「該買了」。"
            action={
              <button type="button" onClick={add} className="inline-flex h-11 cursor-pointer items-center rounded-pill bg-primary px-6 font-semibold text-primary-foreground">
                新增庫存
              </button>
            }
          />
        ) : (
          <>
            {pets.map((p) => (
              <Section key={p.id} title={p.name} views={views.filter((v) => v.petIds.length === 1 && v.petIds[0] === p.id)} />
            ))}
            <Section title="共用" views={views.filter((v) => v.petIds.length !== 1)} />
          </>
        )}
      </main>
    </>
  );
}
