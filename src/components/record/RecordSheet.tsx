import { zodResolver } from "@hookform/resolvers/zod";
import { Trash2 } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { PhotoPicker } from "@/components/PhotoPicker";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { photoRepo } from "@/data/repos/photoRepo";
import { recordRepo } from "@/data/repos/recordRepo";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import type { Pet, PetRecord } from "@/data/types";
import { scheduleEnded } from "@/domain/schedule/occurrences";
import { dayKey, nowIso, toLocalInputValue } from "@/domain/time";
import { CATEGORY_CLASS, type RecordFormValues, type RecordTypeDef, getRecordType } from "@/record-types";
import { buildRecordFormSchema, editPatch, initialFormValues, toNewRecord } from "./recordForm";

export type SheetState = { kind: "create"; typeCode: string; petId: string } | { kind: "edit"; record: PetRecord } | null;

interface RecordSheetProps {
  state: SheetState;
  pets: Pet[];
  onClose: () => void;
}

/** Set by the typed sheet so a swipe/backdrop dismissal runs the same cleanup as 取消. */
type DismissRef = RefObject<(() => void) | null>;

export function RecordSheet({ state, pets, onClose }: RecordSheetProps) {
  const key = state ? (state.kind === "edit" ? `edit:${state.record.id}` : `create:${state.typeCode}:${state.petId}`) : "closed";
  const dismissRef = useRef<(() => void) | null>(null);
  return (
    <Drawer
      open={state !== null}
      onOpenChange={(open) => {
        if (open) return;
        const dismiss = dismissRef.current;
        if (dismiss) dismiss();
        else onClose();
      }}
    >
      <DrawerContent className="max-h-[92dvh]">{state && <SheetBody key={key} state={state} pets={pets} onClose={onClose} dismissRef={dismissRef} />}</DrawerContent>
    </Drawer>
  );
}

function SheetBody({ state, pets, onClose, dismissRef }: { state: NonNullable<SheetState>; pets: Pet[]; onClose: () => void; dismissRef: DismissRef }) {
  const record = state.kind === "edit" ? state.record : undefined;
  const typeCode = state.kind === "edit" ? state.record.type : state.typeCode;
  const def = getRecordType(typeCode);
  if (!def) return <UnknownType record={record} onClose={onClose} />;
  return <TypedSheet def={def} record={record} initialPetId={state.kind === "edit" ? state.record.petId : state.petId} pets={pets} onClose={onClose} dismissRef={dismissRef} />;
}

function UnknownType({ record, onClose }: { record: PetRecord | undefined; onClose: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="space-y-4 px-4 pb-8">
      <DrawerHeader className="px-0">
        <DrawerTitle className="font-heading">未知型別</DrawerTitle>
      </DrawerHeader>
      <p className="text-sm text-muted-foreground">這筆紀錄的型別「{record?.type}」不在目前版本的註冊表中,無法編輯。</p>
      {record && (
        <>
          <Button variant="ghost" className="h-11 w-full rounded-pill text-destructive" onClick={() => setConfirm(true)}>
            <Trash2 size={18} aria-hidden="true" /> 刪除這筆紀錄
          </Button>
          <ConfirmDialog
            open={confirm}
            onOpenChange={setConfirm}
            title="刪除這筆紀錄?"
            confirmLabel="確定刪除"
            destructive
            onConfirm={async () => {
              await recordRepo.softDelete(record.id);
              onClose();
            }}
          />
        </>
      )}
    </div>
  );
}

interface TypedSheetProps {
  def: RecordTypeDef;
  record: PetRecord | undefined;
  initialPetId: string;
  pets: Pet[];
  onClose: () => void;
  dismissRef: DismissRef;
}

function TypedSheet({ def, record, initialPetId, pets, onClose, dismissRef }: TypedSheetProps) {
  const navigate = useNavigate();
  const [petId, setPetId] = useState(initialPetId);
  const originalPhotoIds = record?.photoIds ?? [];
  const [photoIds, setPhotoIds] = useState<string[]>(originalPhotoIds);
  const addedIds = useRef<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const savedRef = useRef(false);
  const cleanedRef = useRef(false);
  const form = useForm<RecordFormValues>({ resolver: zodResolver(buildRecordFormSchema(def)), defaultValues: initialFormValues(def, record) });

  const pet = pets.find((p) => p.id === petId);
  // `species` is only the default visibility: users may enable any type per species,
  // so fall back to every pet when the chosen one is outside the type's default list.
  const eligible = pets.filter((p) => def.species.includes(p.species));
  const chipPets = eligible.some((p) => p.id === petId) ? eligible : pets;
  const species = pet?.species ?? "dog";
  const Icon = def.icon;
  const cls = CATEGORY_CLASS[def.category];
  const PayloadForm = def.Form;

  function updatePhotoIds(next: string[]) {
    for (const id of next) if (!photoIds.includes(id) && !addedIds.current.includes(id)) addedIds.current.push(id);
    setPhotoIds(next);
  }

  async function cancel() {
    // Photos picked in this session but not saved (whether or not later removed again).
    if (!cleanedRef.current) {
      cleanedRef.current = true;
      for (const id of addedIds.current) await photoRepo.remove(id);
    }
    onClose();
  }

  // A swipe-down or backdrop tap closes the drawer without going through 取消,
  // so run the same cleanup — unless the close came from a successful save.
  useEffect(() => {
    dismissRef.current = () => {
      if (!savedRef.current) void cancel();
    };
    return () => {
      dismissRef.current = null;
    };
  });

  async function submit(values: RecordFormValues) {
    if (!petId) {
      toast.error("請先選擇寵物");
      return;
    }
    const data = toNewRecord(values, def, petId, photoIds);
    if (record) {
      await recordRepo.update(record.id, editPatch(data));
      for (const id of originalPhotoIds) if (!photoIds.includes(id)) await photoRepo.remove(id);
      toast.success("已更新");
    } else {
      await recordRepo.add(data);
      // Only manual records pass through this sheet (todo ticks do not), so a ticked reminder is never asked again.
      const today = dayKey(new Date());
      const offerReminder = def.suggestSchedule !== undefined && !(await scheduleRepo.listActive(petId)).some((s) => s.recordType === def.code && !scheduleEnded(s, today));
      if (offerReminder) {
        const to = `/more/schedules/new?petId=${encodeURIComponent(petId)}&type=${def.code}&from=${dayKey(data.occurredAt)}`;
        toast.success("已記錄。要建立下次提醒嗎?", { duration: 10_000, classNames: { actionButton: "min-h-11 px-4" }, action: { label: "建立提醒", onClick: () => navigate(to) } });
      } else {
        toast.success("已記錄");
      }
    }
    for (const id of addedIds.current) if (!photoIds.includes(id)) await photoRepo.remove(id);
    savedRef.current = true;
    onClose();
  }

  async function remove() {
    if (!record) return;
    await recordRepo.softDelete(record.id);
    toast.success("已刪除");
    onClose();
  }

  return (
    <form onSubmit={form.handleSubmit(submit)} className="flex max-h-[92dvh] flex-col">
      <DrawerHeader className="flex-row items-center gap-3 text-left">
        <span className={`flex size-11 items-center justify-center rounded-pill ${cls.soft} ${cls.text}`}>
          <Icon size={22} aria-hidden="true" />
        </span>
        <div className="flex-1 text-left">
          <DrawerTitle className="font-heading">{def.label}</DrawerTitle>
          <p className="text-sm text-muted-foreground">{pet ? pet.name : "請選擇寵物"}</p>
        </div>
      </DrawerHeader>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 pb-4">
        {!record && pets.length > 1 && (
          <Field label="寵物">
            <ChoiceChips ariaLabel="寵物" options={chipPets.map((p) => ({ value: p.id, label: p.name }))} value={petId} onChange={(v) => v && setPetId(v)} />
          </Field>
        )}

        <div className={def.hasDuration ? "grid grid-cols-2 gap-3" : ""}>
          <Field label={def.hasDuration ? "開始" : "時間"} htmlFor="rec-occurred" error={form.formState.errors.occurredAt?.message}>
            <div className="flex gap-2">
              <Input id="rec-occurred" type="datetime-local" step={60} className="h-12 text-base" {...form.register("occurredAt")} />
              {!def.hasDuration && (
                <Button type="button" variant="outline" className="h-12 rounded-control px-3" onClick={() => form.setValue("occurredAt", toLocalInputValue(nowIso()), { shouldDirty: true })}>
                  現在
                </Button>
              )}
            </div>
          </Field>
          {def.hasDuration && (
            <Field label="結束(可留空)" htmlFor="rec-ended" error={form.formState.errors.endedAt?.message}>
              <Input id="rec-ended" type="datetime-local" step={60} className="h-12 text-base" {...form.register("endedAt")} />
            </Field>
          )}
        </div>

        {PayloadForm && <PayloadForm form={form} species={species} petId={petId} />}

        <Field label={def.noteRequired ? "備註" : "備註(可留空)"} htmlFor="rec-note" error={form.formState.errors.note?.message}>
          <Textarea id="rec-note" rows={2} className="text-base" {...form.register("note")} />
        </Field>

        <Field label="照片">
          <PhotoPicker value={photoIds} onChange={updatePhotoIds} />
        </Field>
      </div>

      <div className="space-y-2 border-t border-border px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+12px)]">
        <div className="flex gap-2">
          <Button type="button" variant="ghost" className="h-12 rounded-pill px-5" onClick={cancel}>
            取消
          </Button>
          <Button type="submit" className="h-12 flex-1 rounded-pill text-base font-semibold" disabled={form.formState.isSubmitting}>
            儲存
          </Button>
        </div>
        {record && (
          <Button type="button" variant="ghost" className="h-11 w-full rounded-pill text-destructive" onClick={() => setConfirmDelete(true)}>
            <Trash2 size={18} aria-hidden="true" /> 刪除這筆紀錄
          </Button>
        )}
      </div>

      <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} title="刪除這筆紀錄?" description="刪除後不會出現在時間軸與報告。" confirmLabel="確定刪除" destructive onConfirm={remove} />
    </form>
  );
}
