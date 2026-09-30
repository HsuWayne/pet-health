import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

interface TopBarProps {
  title: string;
  right?: ReactNode;
  /** `true` goes back in history; a path goes there instead (for pages reached by a full-page redirect, e.g. after OAuth). */
  back?: boolean | string;
}

export function TopBar({ title, right, back = false }: TopBarProps) {
  const navigate = useNavigate();
  const goBack = () => (typeof back === "string" ? navigate(back) : navigate(-1));
  return (
    <header className="sticky top-0 z-20 bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur">
      <div className="flex h-13 items-center gap-2 px-4">
        {back && (
          <button
            type="button"
            aria-label="返回"
            onClick={goBack}
            className="-ml-2 flex size-11 cursor-pointer items-center justify-center rounded-pill text-foreground transition-colors active:bg-muted"
          >
            <ChevronLeft size={24} />
          </button>
        )}
        <h1 className="flex-1 truncate font-heading text-xl">{title}</h1>
        {right}
      </div>
    </header>
  );
}
