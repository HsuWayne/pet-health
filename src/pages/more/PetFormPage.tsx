import { zodResolver } from "@hookform/resolvers/zod";
import { useLiveQuery } from "dexie-react-hooks";
import { Camera, Images, Plus, Trash2, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { PetAvatar } from "@/components/PetAvatar";
import { PhotoFocusEditor } from "@/components/PhotoFocusEditor";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { toIntOrUndefined } from "@/components/form/formUtils";
import { SearchSelect } from "@/components/form/SearchSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { petRepo } from "@/data/repos/petRepo";
import { photoRepo } from "@/data/repos/photoRepo";
import type { PhotoFocus } from "@/data/types";
import { usePhotoCapture } from "@/hooks/usePhotoCapture";
import { searchBreeds } from "@/domain/breeds";
import { SEX_LABEL, SPECIES_LABEL, ageText, daysSince, daysUntilAnniversary } from "@/domain/pet";
import { DEFAULT_FOCUS } from "@/domain/photoFocus";
import { EMPTY_PET_FORM, type PetFormValues, petFormSchema, toFormValues, toPetInput, toPetPatch } from "./petForm";

const input = "h-12 text-base";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="rounded-card bg-card p-4 shadow-card">
      <summary className="cursor-pointer list-none font-heading text-base">{title}</summary>
      <div className="mt-4 space-y-4">{children}</div>
    </details>
  );
}

function PetFormBody({ petId }: { petId: string | undefined }) {
  const navigate = useNavigate();
  const isEdit = Boolean(petId);
  const pet = useLiveQuery(() => (petId ? petRepo.get(petId) : Promise.resolve(undefined)), [petId]);

  const form = useForm<PetFormValues>({ resolver: zodResolver(petFormSchema), defaultValues: EMPTY_PET_FORM });
  const anniversaries = useFieldArray({ control: form.control, name: "anniversaries" });
  const chipHistory = useFieldArray({ control: form.control, name: "chipHistory" });

  const [photoId, setPhotoId] = useState<string>();
  const [photoFocus, setPhotoFocus] = useState<PhotoFocus>();
  const [focusOpen, setFocusOpen] = useState(false);
  const { busy: photoBusy, capture } = usePhotoCapture();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const addedPhotoIds = useRef<string[]>([]);
  const savedRef = useRef(false);
  const loadedRef = useRef(false);

  useEffect(() => {
    if (pet && !loadedRef.current) {
      loadedRef.current = true;
      form.reset(toFormValues(pet));
      setPhotoId(pet.photoId);
      setPhotoFocus(pet.photoFocus);
    }
  }, [pet, form]);

  // Photos added but not saved are deleted when leaving the page.
  useEffect(
    () => () => {
      if (!savedRef.current) addedPhotoIds.current.forEach((id) => void photoRepo.remove(id));
    },
    [],
  );

  async function changePhoto(source: "camera" | "library") {
    const id = await capture(source);
    if (!id) return;
    addedPhotoIds.current.push(id);
    setPhotoId(id);
    // A new photo frames differently; start from the centre again.
    setPhotoFocus(undefined);
  }

  async function onSubmit(values: PetFormValues) {
    const data = toPetInput(values, photoId, photoFocus);
    if (isEdit && petId) {
      await petRepo.update(petId, toPetPatch(values, photoId, photoFocus));
      if (pet?.photoId && pet.photoId !== photoId) await photoRepo.remove(pet.photoId);
    } else {
      await petRepo.create(data);
    }
    // Delete photos picked during this visit that are not the final one.
    for (const id of addedPhotoIds.current) if (id !== photoId) await photoRepo.remove(id);
    savedRef.current = true;
    toast.success(isEdit ? "已更新" : "已新增寵物");
    navigate("/more/pets");
  }

  async function toggleArchive() {
    if (!petId || !pet) return;
    if (pet.archivedAt) await petRepo.unarchive(petId);
    else await petRepo.archive(petId);
    navigate("/more/pets");
  }

  const today = new Date();
  const values = form.watch();
  const nextAnniversary = values.anniversaries
    .filter((a) => /^\d{4}-\d{2}-\d{2}$/.test(a.date))
    .map((a) => ({ name: a.name, days: daysUntilAnniversary(a.date, today) }))
    .sort((a, b) => a.days - b.days)[0];

  if (isEdit && pet === undefined) return <TopBar title="寵物" back />;

  return (
    <>
      <TopBar title={isEdit ? (pet?.name ?? "寵物") : "新增寵物"} back />
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 px-4 pb-8">
        <div className="flex flex-col items-center gap-3 py-2">
          {photoId ? (
            <button
              type="button"
              aria-label="調整頭像位置"
              className="rounded-pill outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              onClick={() => setFocusOpen(true)}
            >
              <PetAvatar pet={{ name: values.name, species: values.species, photoId, photoFocus }} size={96} />
            </button>
          ) : (
            <PetAvatar pet={{ name: values.name, species: values.species }} size={96} />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-11 rounded-pill" disabled={photoBusy} onClick={() => changePhoto("camera")}>
              <Camera size={18} aria-hidden="true" /> 拍照
            </Button>
            <Button type="button" variant="outline" className="h-11 rounded-pill" disabled={photoBusy} onClick={() => changePhoto("library")}>
              <Images size={18} aria-hidden="true" /> 相簿
            </Button>
            {photoId && (
              <Button
                type="button"
                variant="ghost"
                className="h-11 rounded-pill"
                aria-label="移除照片"
                onClick={() => {
                  setPhotoId(undefined);
                  setPhotoFocus(undefined);
                }}
              >
                <X size={18} />
              </Button>
            )}
          </div>
        </div>

        {isEdit && pet && (
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-card bg-card p-3 text-center shadow-card">
              <p className="font-heading text-lg">{ageText(pet.birthday, today) ?? "—"}</p>
              <p className="text-xs text-muted-foreground">年齡</p>
            </div>
            <div className="rounded-card bg-card p-3 text-center shadow-card">
              <p className="font-heading text-lg">{pet.homecomingDate ? `${daysSince(pet.homecomingDate, today)} 天` : "—"}</p>
              <p className="text-xs text-muted-foreground">到家</p>
            </div>
            <div className="rounded-card bg-card p-3 text-center shadow-card">
              <p className="font-heading text-lg">{nextAnniversary ? `${nextAnniversary.days} 天` : "—"}</p>
              <p className="truncate text-xs text-muted-foreground">{nextAnniversary ? nextAnniversary.name : "紀念日"}</p>
            </div>
          </div>
        )}

        <div className="space-y-4 rounded-card bg-card p-4 shadow-card">
          <Field label="名字" htmlFor="pet-name" error={form.formState.errors.name?.message}>
            <Input id="pet-name" className={input} {...form.register("name")} />
          </Field>
          <Field label="物種">
            <Controller
              control={form.control}
              name="species"
              render={({ field }) => (
                <ChoiceChips ariaLabel="物種" options={(["dog", "cat"] as const).map((s) => ({ value: s, label: SPECIES_LABEL[s] }))} value={field.value} onChange={(v) => v && field.onChange(v)} />
              )}
            />
          </Field>
          <Field label="性別">
            <Controller
              control={form.control}
              name="sex"
              render={({ field }) => (
                <ChoiceChips ariaLabel="性別" options={(["male", "female", "unknown"] as const).map((s) => ({ value: s, label: SEX_LABEL[s] }))} value={field.value} onChange={(v) => v && field.onChange(v)} />
              )}
            />
          </Field>
          <Field label="品種" htmlFor="pet-breed" error={form.formState.errors.breed?.message}>
            <Controller
              control={form.control}
              name="breed"
              render={({ field }) => (
                <SearchSelect
                  id="pet-breed"
                  ariaLabel="品種"
                  value={field.value ?? ""}
                  onChange={field.onChange}
                  options={searchBreeds(values.species, field.value ?? "", Infinity).map((b) => ({ value: b.zh, label: b.zh, hint: b.en }))}
                  placeholder="搜尋或直接輸入"
                />
              )}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="生日" htmlFor="pet-birthday" error={form.formState.errors.birthday?.message}>
              <Input id="pet-birthday" type="date" className={input} {...form.register("birthday")} />
            </Field>
            <Field label="到家日" htmlFor="pet-homecoming" error={form.formState.errors.homecomingDate?.message}>
              <Input id="pet-homecoming" type="date" className={input} {...form.register("homecomingDate")} />
            </Field>
          </div>
          <Controller
            control={form.control}
            name="neutered"
            render={({ field }) => (
              <label className="flex min-h-11 cursor-pointer items-center justify-between rounded-control bg-muted px-4">
                <span className="text-sm font-semibold">已結紮</span>
                <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="已結紮" />
              </label>
            )}
          />
        </div>

        <Section title="晶片與登記">
          <Field label="晶片號碼" htmlFor="chip-number" error={form.formState.errors.chipNumber?.message}>
            <Input id="chip-number" inputMode="numeric" className={input} {...form.register("chipNumber")} />
          </Field>
          <Field label="廠牌" htmlFor="chip-brand">
            <Input id="chip-brand" className={input} {...form.register("chipBrand")} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="登記日" htmlFor="chip-date" error={form.formState.errors.chipRegisteredAt?.message}>
              <Input id="chip-date" type="date" className={input} {...form.register("chipRegisteredAt")} />
            </Field>
            <Field label="登記單位" htmlFor="chip-by">
              <Input id="chip-by" className={input} {...form.register("chipRegisteredBy")} />
            </Field>
          </div>
          <div className="space-y-3">
            <p className="text-sm font-semibold">晶片歷程</p>
            {chipHistory.fields.map((f, i) => (
              <div key={f.id} className="grid grid-cols-[7.5rem_1fr_auto] items-end gap-2">
                <Field label="日期" error={form.formState.errors.chipHistory?.[i]?.date?.message}>
                  <Input type="date" className={input} {...form.register(`chipHistory.${i}.date`)} />
                </Field>
                <Field label="事件" error={form.formState.errors.chipHistory?.[i]?.event?.message}>
                  <Input className={input} placeholder="植入、轉讓…" {...form.register(`chipHistory.${i}.event`)} />
                </Field>
                <Button type="button" variant="ghost" className="size-11" aria-label="刪除歷程" onClick={() => chipHistory.remove(i)}>
                  <Trash2 size={18} />
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" className="h-11 rounded-pill" onClick={() => chipHistory.append({ date: "", event: "", note: "" })}>
              <Plus size={18} aria-hidden="true" /> 加一筆歷程
            </Button>
          </div>
        </Section>

        <Section title="母親資訊">
          <Field label="母親晶片號碼" htmlFor="mother-chip">
            <Input id="mother-chip" inputMode="numeric" className={input} {...form.register("motherChipNumber")} />
          </Field>
          <Field label="母親品種" htmlFor="mother-breed">
            <Controller
              control={form.control}
              name="motherBreed"
              render={({ field }) => (
                <SearchSelect
                  id="mother-breed"
                  ariaLabel="母親品種"
                  value={field.value ?? ""}
                  onChange={field.onChange}
                  options={searchBreeds(values.species, field.value ?? "", Infinity).map((b) => ({ value: b.zh, label: b.zh, hint: b.en }))}
                  placeholder="搜尋或直接輸入"
                />
              )}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="母親出生年" htmlFor="mother-year" error={form.formState.errors.motherBirthYear?.message}>
              <Input id="mother-year" type="number" inputMode="numeric" className={input} {...form.register("motherBirthYear", { setValueAs: toIntOrUndefined })} />
            </Field>
            <Field label="第幾胎" htmlFor="mother-litter" error={form.formState.errors.motherLitterNo?.message}>
              <Input id="mother-litter" type="number" inputMode="numeric" className={input} {...form.register("motherLitterNo", { setValueAs: toIntOrUndefined })} />
            </Field>
          </div>
        </Section>

        <Section title="紀念日">
          {anniversaries.fields.map((f, i) => (
            <div key={f.id} className="space-y-2 rounded-control bg-muted p-3">
              <div className="grid grid-cols-[1fr_7.5rem] gap-2">
                <Field label="名稱" error={form.formState.errors.anniversaries?.[i]?.name?.message}>
                  <Input className={input} placeholder="結紮日、領養日…" {...form.register(`anniversaries.${i}.name`)} />
                </Field>
                <Field label="日期" error={form.formState.errors.anniversaries?.[i]?.date?.message}>
                  <Input type="date" className={input} {...form.register(`anniversaries.${i}.date`)} />
                </Field>
              </div>
              <div className="flex items-center justify-between">
                <Controller
                  control={form.control}
                  name={`anniversaries.${i}.remind`}
                  render={({ field }) => (
                    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                      <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="提醒" /> 提醒(M2 起生效)
                    </label>
                  )}
                />
                <Button type="button" variant="ghost" className="size-11" aria-label="刪除紀念日" onClick={() => anniversaries.remove(i)}>
                  <Trash2 size={18} />
                </Button>
              </div>
            </div>
          ))}
          <Button type="button" variant="outline" className="h-11 rounded-pill" onClick={() => anniversaries.append({ id: crypto.randomUUID(), name: "", date: "", remind: true })}>
            <Plus size={18} aria-hidden="true" /> 加一個紀念日
          </Button>
        </Section>

        <Button type="submit" className="h-12 w-full rounded-pill text-base font-semibold" disabled={form.formState.isSubmitting}>
          儲存
        </Button>

        {isEdit && pet && (
          <Button type="button" variant="ghost" className="h-11 w-full rounded-pill text-destructive" onClick={() => (pet.archivedAt ? toggleArchive() : setArchiveOpen(true))}>
            {pet.archivedAt ? "取消封存" : "封存這隻寵物"}
          </Button>
        )}
      </form>
      <PhotoFocusEditor open={focusOpen} photoId={photoId} focus={photoFocus ?? DEFAULT_FOCUS} onChange={setPhotoFocus} onClose={() => setFocusOpen(false)} />
      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title="封存這隻寵物?"
        description="封存後不會出現在切換列,紀錄會保留,之後可取消封存。"
        confirmLabel="確定封存"
        destructive
        onConfirm={toggleArchive}
      />
    </>
  );
}

export default function PetFormPage() {
  const { petId } = useParams();
  return <PetFormBody key={petId ?? "new"} petId={petId} />;
}
