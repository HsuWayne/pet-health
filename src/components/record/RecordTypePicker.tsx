import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import type { Species } from "@/data/types";
import { CATEGORY_CLASS, listRecordTypes } from "@/record-types";

interface RecordTypePickerProps {
  open: boolean;
  species: Species | undefined; // undefined = all pets -> show every type
  onPick: (typeCode: string) => void;
  onClose: () => void;
}

export function RecordTypePicker({ open, species, onPick, onClose }: RecordTypePickerProps) {
  const types = listRecordTypes(species);
  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <DrawerContent className="pb-[env(safe-area-inset-bottom)]">
        <DrawerHeader>
          <DrawerTitle className="font-heading">要記錄什麼?</DrawerTitle>
        </DrawerHeader>
        <ul className="grid grid-cols-3 gap-3 px-4 pb-6">
          {types.map((def) => {
            const Icon = def.icon;
            const cls = CATEGORY_CLASS[def.category];
            return (
              <li key={def.code}>
                <button
                  type="button"
                  onClick={() => onPick(def.code)}
                  className="flex w-full cursor-pointer flex-col items-center gap-2 rounded-card bg-card py-3 shadow-card transition-colors active:bg-muted"
                >
                  <span className={`flex size-11 items-center justify-center rounded-pill ${cls.soft} ${cls.text}`}>
                    <Icon size={22} aria-hidden="true" />
                  </span>
                  <span className="text-sm font-semibold">{def.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </DrawerContent>
    </Drawer>
  );
}
