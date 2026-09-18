import { CalendarDays, ClipboardList, Ellipsis, Home, Wallet, type LucideIcon } from "lucide-react";
import { NavLink } from "react-router";

interface Tab {
  to: string;
  label: string;
  icon: LucideIcon;
}

const TABS: Tab[] = [
  { to: "/", label: "首頁", icon: Home },
  { to: "/calendar", label: "日曆", icon: CalendarDays },
  { to: "/report", label: "報告", icon: ClipboardList },
  { to: "/expense", label: "記帳", icon: Wallet },
  { to: "/more", label: "更多", icon: Ellipsis },
];

export function BottomNav() {
  return (
    <nav
      aria-label="主要導覽"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="flex h-14 items-stretch">
        {TABS.map(({ to, label, icon: Icon }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `flex h-full min-w-11 cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                  isActive ? "text-primary-strong" : "text-muted-foreground"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon size={24} strokeWidth={isActive ? 2.5 : 2} aria-hidden="true" />
                  <span>{label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
