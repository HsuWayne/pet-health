import { useState } from "react";
import { TopBar } from "@/app/TopBar";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import type { Species } from "@/data/types";
import { SPECIES_LABEL, defaultQuickTypes } from "@/domain/pet";
import { useQuickTypes } from "@/hooks/useQuickTypes";
import { CATEGORY_CLASS, type RecordTypeDef, listRecordTypes } from "@/record-types";

function TypeList({ title, defs, codes, onToggle }: { title: string; defs: RecordTypeDef[]; codes: string[]; onToggle: (code: string) => void }) {
  if (defs.length === 0) return null;
  return (
    <section>
      <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{title}</h2>
      <ul className="overflow-hidden rounded-card bg-card shadow-card">
        {defs.map((def) => {
          const Icon = def.icon;
          const id = `qt-${def.code}`;
          return (
            <li key={def.code} className="flex min-h-12 items-center gap-3 border-b border-border px-4 last:border-b-0">
              <Checkbox id={id} checked={codes.includes(def.code)} onCheckedChange={() => onToggle(def.code)} className="size-5" />
              <Label htmlFor={id} className="flex min-h-12 flex-1 cursor-pointer items-center gap-2 text-base font-normal">
                <Icon size={18} aria-hidden="true" className={CATEGORY_CLASS[def.category].text} />
                {def.label}
              </Label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function QuickRecordSettingsPage() {
  const [species, setSpecies] = useState<Species>("dog");
  const { codes, loading, setCodes } = useQuickTypes(species);
  const all = listRecordTypes();
  const forSpecies = listRecordTypes(species);
  const others = all.filter((d) => !d.species.includes(species));

  function toggle(code: string) {
    void setCodes((current) => {
      const next = current.includes(code) ? current.filter((c) => c !== code) : [...current, code];
      // Keep registry order so the bar is stable.
      return all.map((d) => d.code).filter((c) => next.includes(c));
    });
  }

  return (
    <>
      <TopBar title="快速記錄設定" back />
      <main className="space-y-5 px-4">
        <ChoiceChips
          ariaLabel="物種"
          options={(["dog", "cat"] as const).map((s) => ({ value: s, label: SPECIES_LABEL[s] }))}
          value={species}
          onChange={(v) => v && setSpecies(v)}
        />
        <p className="px-1 text-sm text-muted-foreground">勾選的型別會出現在首頁的快速記錄列;狗與貓分開設定。</p>
        {!loading && (
          <>
            <TypeList title="適用型別" defs={forSpecies} codes={codes} onToggle={toggle} />
            <TypeList title="其他物種的型別(手動開啟)" defs={others} codes={codes} onToggle={toggle} />
            <Button variant="outline" className="h-11 rounded-pill" onClick={() => void setCodes(defaultQuickTypes(species))}>
              恢復預設
            </Button>
          </>
        )}
      </main>
    </>
  );
}
