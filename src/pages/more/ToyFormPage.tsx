import { zodResolver } from "@hookform/resolvers/zod";
import { useLiveQuery } from "dexie-react-hooks";
import { Camera, Images, ToyBrick, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { PhotoThumb } from "@/components/PhotoThumb";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { toNumberOrUndefined } from "@/components/form/formUtils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { petRepo } from "@/data/repos/petRepo";
import { photoRepo } from "@/data/repos/photoRepo";
import { toyRepo } from "@/data/repos/toyRepo";
import { TOY_CATEGORIES, TOY_CATEGORY_LABEL } from "@/data/types";
import { fromDayKey } from "@/domain/time";
import { cleaningText } from "@/domain/toys/cleaning";
import { usePhotoCapture } from "@/hooks/usePhotoCapture";
import { useToys } from "@/hooks/useToys";
import { EMPTY_TOY_FORM, SHARED_PET, type ToyFormValues, toFormValues, toNewToy, toPatch, toyFormSchema } from "./toyForm";

const input = "h-12 text-base";

function shortDate(key: string): string {
  const d = fromDayKey(key);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export default function ToyFormPage() {
  const { toyId } = useParams();
  const isEdit = Boolean(toyId);
  const navigate = useNavigate();
  const { views, pets, today, loading } = useToys();
  // Every pet that is not deleted, so a toy of an archived pet still shows its owner's name.
  const allPets = useLiveQuery(() => petRepo.listAll(), []);
  const view = views.find((v) => v.toy.id === toyId);
  const toy = view?.toy;
  const resolver = useMemo(() => zodResolver(toyFormSchema(today)), [today]);
  const form = useForm<ToyFormValues>({ resolver, defaultValues: EMPTY_TOY_FORM });
  const [photoId, setPhotoId] = useState<string>();
  const { busy: photoBusy, capture } = usePhotoCapture();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const addedPhotoIds = useRef<string[]>([]);
  const savedRef = useRef(false);
  const loadedRef = useRef(false);

  useEffect(() => {
    if (loadedRef.current || !isEdit || !toy) return;
    loadedRef.current = true;
    form.reset(toFormValues(toy));
    setPhotoId(toy.photoId);
  }, [isEdit, toy, form]);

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
  }

  async function onSubmit(v: ToyFormValues) {
    try {
      if (isEdit && toyId) {
        await toyRepo.update(toyId, toPatch(v, photoId));
        if (toy?.photoId && toy.photoId !== photoId) await photoRepo.remove(toy.photoId);
      } else {
        await toyRepo.add(toNewToy(v, photoId));
      }
      for (const id of addedPhotoIds.current) if (id !== photoId) await photoRepo.remove(id);
      savedRef.current = true;
    } catch (err) {
      console.error(err);
      toast.error("沒存成,請再試一次");
      return;
    }
    toast.success(isEdit ? "已更新" : "已新增玩具");
    navigate("/more/toys");
  }

  async function markCleaned() {
    if (!toyId) return;
    await toyRepo.markCleaned(toyId, today);
    toast.success("已記清洗");
  }

  async function toggleArchive() {
    if (!toyId || !toy) return;
    await toyRepo.update(toyId, { archivedAt: toy.archivedAt ? undefined : new Date().toISOString() });
    toast.success(toy.archivedAt ? "已取消封存" : "已封存");
  }

  async function remove() {
    if (!toyId) return;
    await toyRepo.softDelete(toyId);
    if (toy?.photoId) await photoRepo.remove(toy.photoId);
    savedRef.current = true;
    toast.success("已刪除玩具");
    navigate("/more/toys");
  }

  if (loading || allPets === undefined) return <TopBar title="玩具" back />;
  if (isEdit && !toy && !loadedRef.current) {
    return (
      <>
        <TopBar title="玩具" back />
        <EmptyState icon={ToyBrick} title="找不到這個玩具" description="它可能已經被刪除。" />
      </>
    );
  }

  const err = form.formState.errors;
  const activeIds = new Set(pets.map((p) => p.id));
  const chosenPet = form.watch("petId");
  // Chips: shared, every unarchived pet, plus the toy's own pet when it is archived or gone.
  const petOptions = [{ value: SHARED_PET, label: "共用" }, ...pets.map((p) => ({ value: p.id, label: p.name }))];
  if (chosenPet !== SHARED_PET && !activeIds.has(chosenPet)) {
    const owner = allPets.find((p) => p.id === chosenPet);
    petOptions.push({ value: chosenPet, label: owner ? `${owner.name}(已封存)` : "寵物已刪除" });
  }
  const cleanedToday = toy?.cleanings[0] === today;

  return (
    <>
      <TopBar title={isEdit ? "編輯玩具" : "新增玩具"} back />
      {/* noValidate: zod reports every rule (a decimal interval, a future date) with one wording; browsers differ on native constraint bubbles and iOS skips them. */}
      <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 px-4 pb-8">
        <div className="flex flex-col items-center gap-3 py-2">
          {photoId ? (
            <PhotoThumb photoId={photoId} size={96} alt="玩具照片" />
          ) : (
            <span className="flex size-24 items-center justify-center rounded-control bg-muted text-muted-foreground">
              <ToyBrick size={32} aria-hidden="true" />
            </span>
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-11 rounded-pill" disabled={photoBusy} onClick={() => changePhoto("camera")}>
              <Camera size={18} aria-hidden="true" /> 拍照
            </Button>
            <Button type="button" variant="outline" className="h-11 rounded-pill" disabled={photoBusy} onClick={() => changePhoto("library")}>
              <Images size={18} aria-hidden="true" /> 相簿
            </Button>
            {photoId && (
              <Button type="button" variant="ghost" className="h-11 rounded-pill" aria-label="移除照片" onClick={() => setPhotoId(undefined)}>
                <X size={18} />
              </Button>
            )}
          </div>
        </div>

        <Field label="名稱" htmlFor="toy-name" error={err.name?.message}>
          <Input id="toy-name" className={input} placeholder="繩結球、潔牙骨、逗貓棒…" {...form.register("name")} />
        </Field>

        <Field label="類別" error={err.category?.message}>
          <Controller control={form.control} name="category" render={({ field }) => <ChoiceChips ariaLabel="類別" options={TOY_CATEGORIES.map((c) => ({ value: c, label: TOY_CATEGORY_LABEL[c] }))} value={field.value} onChange={(v) => v && field.onChange(v)} />} />
        </Field>

        <Field label="歸屬" error={err.petId?.message}>
          <Controller control={form.control} name="petId" render={({ field }) => <ChoiceChips ariaLabel="歸屬" options={petOptions} value={field.value} onChange={(v) => v && field.onChange(v)} />} />
        </Field>

        <div className="flex min-h-11 items-center justify-between">
          <span className="text-sm font-semibold">最愛</span>
          <Controller control={form.control} name="favorite" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="最愛" />} />
        </div>

        <Field label="清洗週期(天,可留空)" htmlFor="toy-interval" error={err.cleaningIntervalDays?.message} hint={isEdit && view ? `目前:${cleaningText(view.status)}` : "到期時首頁會出現「該洗了」"}>
          <Input id="toy-interval" type="number" inputMode="numeric" min="1" max="365" className={input} {...form.register("cleaningIntervalDays", { setValueAs: toNumberOrUndefined })} />
        </Field>

        {!isEdit && (
          <Field label="上次清洗日(可留空)" htmlFor="toy-last" error={err.lastCleanedAt?.message}>
            <Input id="toy-last" type="date" max={today} className={input} {...form.register("lastCleanedAt", { setValueAs: (v: string) => v || undefined })} />
          </Field>
        )}

        <Button type="submit" className="h-12 w-full rounded-pill text-base font-semibold" disabled={form.formState.isSubmitting}>
          儲存
        </Button>
      </form>

      {isEdit && toy && (
        <section className="space-y-4 px-4 pb-8">
          <Button type="button" variant="outline" className="h-12 w-full rounded-pill text-base font-semibold" disabled={cleanedToday} onClick={() => void markCleaned()}>
            {cleanedToday ? "今天洗過了" : "今天洗了"}
          </Button>
          <div className="rounded-card bg-card p-4 shadow-card">
            <h2 className="font-heading text-base">清洗紀錄</h2>
            {toy.cleanings.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">還沒洗過</p>
            ) : (
              <ul aria-label="清洗紀錄">
                {toy.cleanings.map((day) => (
                  <li key={day} className="flex min-h-11 items-center justify-between border-b border-border text-sm last:border-b-0">
                    <span>{day}</span>
                    <Button type="button" variant="ghost" className="size-11" aria-label={`刪除 ${shortDate(day)} 的清洗紀錄`} onClick={() => void toyRepo.removeCleaning(toy.id, day)}>
                      <Trash2 size={18} />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Button type="button" variant="outline" className="h-12 w-full rounded-pill text-base font-semibold" onClick={() => void toggleArchive()}>
            {toy.archivedAt ? "取消封存" : "封存"}
          </Button>
          {toy.archivedAt && (
            <Button type="button" variant="ghost" className="h-12 w-full rounded-pill text-base text-destructive" onClick={() => setDeleteOpen(true)}>
              刪除
            </Button>
          )}
        </section>
      )}
      <ConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} title="刪除這個玩具?" description="清洗紀錄與照片會一起刪除。" confirmLabel="確定刪除" destructive onConfirm={remove} />
    </>
  );
}
