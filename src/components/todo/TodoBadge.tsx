import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ALL_PETS } from "@/domain/pet";
import { dueScheduleCount, nextDueAt, todoWindow } from "@/domain/todo/buildTodos";
import { useToday } from "@/hooks/useToday";
import { useTodos } from "@/hooks/useTodos";
import { getBadgePermission, setAppBadge, subscribeBadgePermission } from "@/platform/badge";

const serverPermission = () => "unsupported" as const;

/**
 * Keeps the home-screen icon badge equal to the unticked schedule todos whose time has come
 * (overdue days, and today up to now) across all pets. It only runs while the app is open:
 * a timer re-counts at the next due time, and resuming the app re-counts at once.
 */
export function TodoBadge() {
  const today = useToday();
  const days = useMemo(() => todoWindow(today), [today]);
  const { items, loading } = useTodos(days, ALL_PETS);
  const [now, setNow] = useState(() => new Date());
  const count = dueScheduleCount(items, now);
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    const next = nextDueAt(items, now);
    // Floor at 1 s so a timer never fires in a tight loop when `now` lags `items` (e.g. right after midnight).
    const timer = next ? setTimeout(refresh, Math.max(1000, next.getTime() - now.getTime())) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearTimeout(timer);
    };
  }, [items, now]);
  // iOS starts drawing the badge only after notification permission is granted; re-apply the count then.
  const permission = useSyncExternalStore(subscribeBadgePermission, getBadgePermission, serverPermission);
  useEffect(() => {
    if (!loading) void setAppBadge(count);
  }, [loading, count, permission]);
  return null;
}
