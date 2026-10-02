import { useLiveQuery } from "dexie-react-hooks";
import { recordRepo } from "@/data/repos/recordRepo";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import type { PetRecord } from "@/data/types";
import type { IsoRange } from "@/domain/report/range";
import { buildReport, PREVENTIVE_TYPES, type PreventiveType, type ReportData } from "@/domain/report/report";

/** Newest feeding records read for the new-food rule. */
const FEEDING_HISTORY_LIMIT = 5000;

/** The report of one pet for the ISO range. undefined while loading, without a pet, or without a valid range. */
export function useReport(petId: string | undefined, range: IsoRange | null): ReportData | undefined {
  const queryKey = [petId ?? "", range?.from ?? "", range?.to ?? ""].join("|");
  const result = useLiveQuery(async () => {
    if (!petId || !range) return { queryKey, data: undefined };
    const [records, feedingHistory, latest] = await Promise.all([
      recordRepo.listBetween(petId, range.from, range.to),
      recordRepo.listOfType([petId], "feeding", FEEDING_HISTORY_LIMIT),
      Promise.all(PREVENTIVE_TYPES.map((type) => recordRepo.latestOfType(petId, type))),
    ]);
    const latestPreventive: Partial<Record<PreventiveType, PetRecord>> = {};
    PREVENTIVE_TYPES.forEach((type, i) => {
      const record = latest[i];
      if (record) latestPreventive[type] = record;
    });
    return { queryKey, data: buildReport({ records, feedingHistory, latestPreventive, range }) };
  }, [queryKey]);
  // useLiveQuery keeps the previous result until the new query settles; never hand out another period's report.
  return result?.queryKey === queryKey ? result.data : undefined;
}

export type ReportDays = 30 | 90;

/** The remembered period of the report page. days is undefined while loading. */
export function useReportDefaultDays(): { days: ReportDays | undefined; save: (days: ReportDays) => Promise<void> } {
  const stored = useLiveQuery(async () => ({ value: await settingsRepo.get<unknown>(SETTING_KEYS.reportDefaultRangeDays, 30) }), []);
  return {
    days: stored === undefined ? undefined : stored.value === 90 ? 90 : 30,
    save: (days) => settingsRepo.set(SETTING_KEYS.reportDefaultRangeDays, days),
  };
}
