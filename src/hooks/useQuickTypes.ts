import { useLiveQuery } from "dexie-react-hooks";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import type { Species } from "@/data/types";
import { type QuickTypeSettings, resolveQuickTypes } from "@/domain/quickRecord";
import { listRecordTypes } from "@/record-types";

export function useQuickTypes(species: Species): { codes: string[]; loading: boolean; setCodes: (codes: string[]) => Promise<void> } {
  const stored = useLiveQuery(() => settingsRepo.get<QuickTypeSettings | null>(SETTING_KEYS.quickRecordTypes, null), []);
  const known = listRecordTypes().map((d) => d.code);
  const loading = stored === undefined;
  const codes = loading ? [] : resolveQuickTypes(stored, species, known);
  return {
    codes,
    loading,
    async setCodes(next) {
      const current = await settingsRepo.get<QuickTypeSettings>(SETTING_KEYS.quickRecordTypes, {});
      await settingsRepo.set(SETTING_KEYS.quickRecordTypes, { ...current, [species]: next });
    },
  };
}
