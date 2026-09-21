import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import type { PetRecord } from "@/data/types";
import { ALL_PETS } from "@/domain/pet";
import { usePets } from "@/hooks/usePets";
import { getRecordType } from "@/record-types";
import { RecordSheet, type SheetState } from "./RecordSheet";
import { RecordTypePicker } from "./RecordTypePicker";

interface RecordSheetApi {
  openCreate: (typeCode: string, petId: string) => void;
  openEdit: (record: PetRecord) => void;
  /** petId null or ALL_PETS = let the user pick the pet inside the sheet. */
  openTypePicker: (petId: string | null) => void;
}

const Ctx = createContext<RecordSheetApi | null>(null);

export function useRecordSheet(): RecordSheetApi {
  const api = useContext(Ctx);
  if (!api) throw new Error("useRecordSheet must be used inside RecordSheetProvider");
  return api;
}

export function RecordSheetProvider({ children }: { children: ReactNode }) {
  const pets = usePets() ?? [];
  const [sheet, setSheet] = useState<SheetState>(null);
  const [picker, setPicker] = useState<{ petId: string | null } | null>(null);

  const openCreate = useCallback((typeCode: string, petId: string) => setSheet({ kind: "create", typeCode, petId }), []);
  const openEdit = useCallback((record: PetRecord) => setSheet({ kind: "edit", record }), []);
  const openTypePicker = useCallback((petId: string | null) => setPicker({ petId: petId === ALL_PETS ? null : petId }), []);
  const api = useMemo(() => ({ openCreate, openEdit, openTypePicker }), [openCreate, openEdit, openTypePicker]);

  const pickerPet = picker?.petId ? pets.find((p) => p.id === picker.petId) : undefined;

  return (
    <Ctx.Provider value={api}>
      {children}
      <RecordTypePicker
        open={picker !== null}
        species={pickerPet?.species}
        onClose={() => setPicker(null)}
        onPick={(code) => {
          // All-pets mode: start on a pet the type is shown for by default, else the first pet.
          const def = getRecordType(code);
          const petId = picker?.petId ?? pets.find((p) => def?.species.includes(p.species))?.id ?? pets[0]?.id;
          setPicker(null);
          if (petId) openCreate(code, petId);
        }}
      />
      <RecordSheet state={sheet} pets={pets} onClose={() => setSheet(null)} />
    </Ctx.Provider>
  );
}
