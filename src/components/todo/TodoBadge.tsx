import { useEffect, useMemo } from "react";
import { ALL_PETS } from "@/domain/pet";
import { dayKey } from "@/domain/time";
import { todoWindow } from "@/domain/todo/buildTodos";
import { useTodos } from "@/hooks/useTodos";
import { setAppBadge } from "@/platform/badge";

/** Keeps the home-screen icon badge equal to the unticked schedule todos (today + overdue) across all pets. */
export function TodoBadge() {
  const today = dayKey(new Date());
  const days = useMemo(() => todoWindow(today), [today]);
  const { items, loading } = useTodos(days, ALL_PETS);
  const count = items.filter((i) => i.kind === "schedule" && !i.done).length;
  useEffect(() => {
    if (!loading) void setAppBadge(count);
  }, [loading, count]);
  return null;
}
