import { useLiveQuery } from "dexie-react-hooks";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import type { Species } from "@/data/types";
import { type QuickTypeSettings, resolveQuickTypes } from "@/domain/quickRecord";
import { listRecordTypes } from "@/record-types";

// Serialises setCodes calls across renders/hook instances so a second rapid toggle
// always builds on the result of the first, instead of racing it with a stale read.
let queue: Promise<void> = Promise.resolve();

export function useQuickTypes(species: Species): {
  codes: string[];
  loading: boolean;
  setCodes: (next: string[] | ((current: string[]) => string[])) => Promise<void>;
} {
  const stored = useLiveQuery(() => settingsRepo.get<QuickTypeSettings | null>(SETTING_KEYS.quickRecordTypes, null), []);
  const known = listRecordTypes().map((d) => d.code);
  const loading = stored === undefined;
  const codes = loading ? [] : resolveQuickTypes(stored, species, known);
  return {
    codes,
    loading,
    setCodes(next) {
      const run = async () => {
        const stored = await settingsRepo.get<QuickTypeSettings>(SETTING_KEYS.quickRecordTypes, {});
        const current = resolveQuickTypes(stored, species, known);
        const resolved = typeof next === "function" ? next(current) : next;
        await settingsRepo.set(SETTING_KEYS.quickRecordTypes, { ...stored, [species]: resolved });
      };
      queue = queue.then(run, run);
      return queue;
    },
  };
}
