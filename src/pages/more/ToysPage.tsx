import { ChevronRight, Plus, Star, ToyBrick } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";
import { PhotoThumb } from "@/components/PhotoThumb";
import { TOY_CATEGORY_ICON } from "@/components/toys/toyIcons";
import { TOY_CATEGORY_LABEL } from "@/data/types";
import { cleaningText } from "@/domain/toys/cleaning";
import { type ToyView, useToys } from "@/hooks/useToys";

function ToyRow({ view }: { view: ToyView }) {
  const { toy, status } = view;
  const due = status?.needsClean === true;
  const Icon = TOY_CATEGORY_ICON[toy.category];
  const muted = toy.archivedAt ? "text-muted-foreground" : "";
  return (
    <li className="border-b border-border last:border-b-0">
      <Link to={`/more/toys/${toy.id}`} className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2 transition-colors active:bg-muted">
        {toy.photoId ? (
          <PhotoThumb photoId={toy.photoId} size={48} alt={toy.name} />
        ) : (
          <span className="flex size-12 shrink-0 items-center justify-center rounded-control bg-muted text-muted-foreground">
            <Icon size={20} aria-hidden="true" />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className={`flex items-center gap-1 font-semibold ${due ? "text-destructive" : muted}`}>
            {toy.favorite && <Star size={14} aria-label="最愛" className="shrink-0 fill-current text-primary" />}
            <span className="truncate">{toy.name}</span>
          </span>
          <span className={`block text-sm ${due ? "text-destructive" : "text-muted-foreground"}`}>
            {TOY_CATEGORY_LABEL[toy.category]} · {cleaningText(status)}
          </span>
        </span>
        <ChevronRight size={20} aria-hidden="true" className="text-muted-foreground" />
      </Link>
    </li>
  );
}

function Section({ title, views }: { title: string; views: ToyView[] }) {
  if (views.length === 0) return null;
  return (
    <section>
      <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{title}</h2>
      <ul className="overflow-hidden rounded-card bg-card shadow-card">
        {views.map((v) => (
          <ToyRow key={v.toy.id} view={v} />
        ))}
      </ul>
    </section>
  );
}

export default function ToysPage() {
  const navigate = useNavigate();
  const { views, pets, loading } = useToys();
  if (loading) return <TopBar title="玩具箱" back />;
  const live = views.filter((v) => !v.toy.archivedAt);
  const archived = views.filter((v) => v.toy.archivedAt);
  const addButton = (
    <button type="button" onClick={() => navigate("/more/toys/new")} aria-label="新增玩具" className="flex size-11 cursor-pointer items-center justify-center rounded-pill text-primary-strong transition-colors active:bg-muted">
      <Plus size={24} />
    </button>
  );

  return (
    <>
      <TopBar title="玩具箱" back right={addButton} />
      <main className="space-y-5 px-4">
        {views.length === 0 ? (
          <EmptyState
            icon={ToyBrick}
            title="還沒有玩具"
            description="把玩具加進來,設清洗週期,到期時首頁會出現「該洗了」。"
            action={
              <Link to="/more/toys/new" className="inline-flex h-11 items-center rounded-pill bg-primary px-6 font-semibold text-primary-foreground">
                新增玩具
              </Link>
            }
          />
        ) : (
          <>
            <Section title="共用" views={live.filter((v) => v.group === "shared")} />
            {pets.map((p) => (
              <Section key={p.id} title={p.name} views={live.filter((v) => v.group === p.id)} />
            ))}
            <Section title="其他" views={live.filter((v) => v.group === "other")} />
            {archived.length > 0 && (
              <details className="rounded-card bg-card shadow-card">
                <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold text-muted-foreground">已封存({archived.length})</summary>
                <ul className="border-t border-border">
                  {archived.map((v) => (
                    <ToyRow key={v.toy.id} view={v} />
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </main>
    </>
  );
}
