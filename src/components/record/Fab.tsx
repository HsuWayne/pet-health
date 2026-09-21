import { Plus } from "lucide-react";

export function Fab({ onClick, label = "新增紀錄" }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="fixed right-4 bottom-[calc(56px+env(safe-area-inset-bottom)+16px)] z-20 flex size-14 cursor-pointer items-center justify-center rounded-pill bg-primary text-primary-foreground shadow-card transition-transform active:scale-95"
    >
      <Plus size={28} aria-hidden="true" />
    </button>
  );
}
