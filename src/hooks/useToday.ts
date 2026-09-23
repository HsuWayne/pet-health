import { useEffect, useState } from "react";
import { dayKey, msUntilNextMidnight } from "@/domain/time";

/**
 * Today's local dayKey as state: re-evaluated when the tab becomes visible again
 * (the app resumed the next morning) and at the next local midnight while it stays open.
 */
export function useToday(): string {
  const [today, setToday] = useState(() => dayKey(new Date()));
  useEffect(() => {
    const refresh = () => setToday(dayKey(new Date()));
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = setTimeout(refresh, msUntilNextMidnight(new Date()));
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearTimeout(timer);
    };
  }, [today]);
  return today;
}
