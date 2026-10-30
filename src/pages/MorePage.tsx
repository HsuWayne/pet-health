import { BellRing, ChevronRight, Database, Info, Package, PawPrint, SlidersHorizontal, ToyBrick, UserRound, Users, type LucideIcon } from "lucide-react";
import { Link } from "react-router";
import { TopBar } from "@/app/TopBar";
import { describeSync } from "@/domain/sync/statusText";
import { useAccount } from "@/hooks/useAccount";
import { useSyncStatus } from "@/hooks/useSyncStatus";

interface Row {
  to: string;
  label: string;
  icon: LucideIcon;
  hint: string;
}

function accountHint(status: ReturnType<typeof useAccount>["status"], sync: string): string {
  if (status === "ready") return sync;
  if (status === "noHousehold") return "尚未加入家庭";
  if (status === "signedOut") return "未登入,資料只在這台手機";
  return "…";
}

export default function MorePage() {
  const account = useAccount();
  const sync = useSyncStatus();
  const rows: Row[] = [
    { to: "/more/account", label: "帳號與同步", icon: UserRound, hint: accountHint(account.status, describeSync(sync)) },
    ...(account.status === "ready" ? [{ to: "/more/household", label: "家庭與成員", icon: Users, hint: account.household.name }] : []),
    { to: "/more/pets", label: "寵物", icon: PawPrint, hint: "新增、編輯、封存" },
    { to: "/more/schedules", label: "提醒設定", icon: BellRing, hint: "排程、待辦、行事曆訂閱" },
    { to: "/more/inventory", label: "庫存", icon: Package, hint: "快用完時「該買了」進今日待辦" },
    { to: "/more/toys", label: "玩具箱", icon: ToyBrick, hint: "清洗週期到了「該洗了」進今日待辦" },
    { to: "/more/quick-record", label: "快速記錄設定", icon: SlidersHorizontal, hint: "快速記錄列顯示哪些型別" },
    { to: "/more/backup", label: "備份與還原", icon: Database, hint: "匯出 zip 到「檔案」,或從備份還原" },
    { to: "/more/privacy", label: "關於與隱私", icon: Info, hint: "資料存在哪、誰看得到" },
  ];
  return (
    <>
      <TopBar title="更多" />
      <main className="px-4">
        <ul className="overflow-hidden rounded-card bg-card shadow-card">
          {rows.map(({ to, label, icon: Icon, hint }) => (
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
