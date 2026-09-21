import { useLiveQuery } from "dexie-react-hooks";
import { TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { backupStatus } from "@/domain/backupStatus";

export function BackupStatusCard({ hasData }: { hasData: boolean }) {
  const lastBackupAt = useLiveQuery(() => settingsRepo.get<string | null>(SETTING_KEYS.lastBackupAt, null), []);
  if (lastBackupAt === undefined) return null;
  const status = backupStatus(lastBackupAt, hasData, new Date());
  if (status.level === "ok") return null;
  const tone = status.level === "danger" ? "bg-destructive/10 text-destructive" : "bg-primary-soft text-primary-foreground";
  return (
    <div role="status" aria-label="備份提醒" className={`flex items-center gap-3 rounded-card p-4 ${tone}`}>
      <TriangleAlert size={22} aria-hidden="true" className="shrink-0" />
      <p className="flex-1 text-sm">{status.message}</p>
      <Link to="/more/backup" className="h-11 shrink-0 rounded-pill bg-card px-3 text-sm font-semibold leading-11 text-foreground shadow-card">
        立即備份
      </Link>
    </div>
  );
}
