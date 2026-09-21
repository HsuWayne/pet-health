import { differenceInCalendarDays } from "date-fns";

export type BackupLevel = "ok" | "warn" | "danger";

/** Spec 8.3: yellow after 30 days without a backup, red after 90. */
export function backupStatus(lastBackupAt: string | null, hasData: boolean, today: Date): { level: BackupLevel; message: string } {
  if (!lastBackupAt) return hasData ? { level: "warn", message: "還沒有備份過,建議先備份一次。" } : { level: "ok", message: "" };
  const days = differenceInCalendarDays(today, new Date(lastBackupAt));
  if (days >= 90) return { level: "danger", message: `已 ${days} 天沒有備份。` };
  if (days >= 30) return { level: "warn", message: `已 ${days} 天沒有備份。` };
  return { level: "ok", message: "" };
}
