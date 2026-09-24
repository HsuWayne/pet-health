import { useEffect, useMemo, useSyncExternalStore } from "react";
import { ALL_PETS } from "@/domain/pet";
import { todoWindow } from "@/domain/todo/buildTodos";
import { useToday } from "@/hooks/useToday";
import { useTodos } from "@/hooks/useTodos";
import { getBadgePermission, setAppBadge, subscribeBadgePermission } from "@/platform/badge";

const serverPermission = () => "unsupported" as const;

/** Keeps the home-screen icon badge equal to the unticked schedule todos (today + overdue) across all pets. */
export function TodoBadge() {
  const today = useToday();
  const days = useMemo(() => todoWindow(today), [today]);
  const { items, loading } = useTodos(days, ALL_PETS);
  const count = items.filter((i) => i.kind === "schedule" && !i.done).length;
  // iOS starts drawing the badge only after notification permission is granted; re-apply the count then.
  const permission = useSyncExternalStore(subscribeBadgePermission, getBadgePermission, serverPermission);
  useEffect(() => {
    if (!loading) void setAppBadge(count);
  }, [loading, count, permission]);
  return null;
}
