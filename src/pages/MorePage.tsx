import { BellRing, ChevronRight, Database, PawPrint, SlidersHorizontal, UserRound, type LucideIcon } from "lucide-react";
import { Link } from "react-router";
import { TopBar } from "@/app/TopBar";

interface Row {
  to: string;
  label: string;
  icon: LucideIcon;
  hint: string;
}

const ROWS: Row[] = [
  { to: "/more/account", label: "帳號與同步", icon: UserRound, hint: "登入後與家人共用資料" },
  { to: "/more/pets", label: "寵物", icon: PawPrint, hint: "新增、編輯、封存" },
  { to: "/more/schedules", label: "提醒設定", icon: BellRing, hint: "排程、待辦、匯出行事曆" },
  { to: "/more/quick-record", label: "快速記錄設定", icon: SlidersHorizontal, hint: "快速記錄列顯示哪些型別" },
  { to: "/more/backup", label: "備份與還原", icon: Database, hint: "匯出 zip 到「檔案」,或從備份還原" },
];

export default function MorePage() {
  return (
    <>
      <TopBar title="更多" />
      <main className="px-4">
        <ul className="overflow-hidden rounded-card bg-card shadow-card">
          {ROWS.map(({ to, label, icon: Icon, hint }) => (
            <li key={to} className="border-b border-border last:border-b-0">
              <Link to={to} className="flex min-h-14 cursor-pointer items-center gap-3 px-4 transition-colors active:bg-muted">
                <Icon size={22} aria-hidden="true" className="text-primary" />
                <span className="flex-1">
                  <span className="block font-semibold">{label}</span>
                  <span className="block text-xs text-muted-foreground">{hint}</span>
                </span>
                <ChevronRight size={20} aria-hidden="true" className="text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
