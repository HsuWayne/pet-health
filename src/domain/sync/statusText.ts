import type { SyncStatus } from "@/sync/engine";
import { timeLabel } from "@/domain/time";

export function describeSync(s: SyncStatus): string {
  if (s.phase === "householdChanged") return "家庭已變更,請到帳號頁處理";
  if (s.phase === "syncing") return "同步中…";
  if (s.phase === "offline") return "離線";
  if (s.phase === "error") return "同步失敗";
  if (s.pendingCount > 0) return `待上傳 ${s.pendingCount} 筆`;
  return s.lastSyncedAt ? `已同步 ${timeLabel(s.lastSyncedAt)}` : "尚未同步";
}
