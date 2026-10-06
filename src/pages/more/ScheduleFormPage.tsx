import { zodResolver } from "@hookform/resolvers/zod";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus, Trash2 } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { toIntOrUndefined } from "@/components/form/formUtils";
import { ToggleChips } from "@/components/form/ToggleChips";
import { buildRecordFormSchema, initialFormValues } from "@/components/record/recordForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import type { Species } from "@/data/types";
import { WEEKDAY_LABEL } from "@/domain/schedule/ruleText";
import { dayKey } from "@/domain/time";
import { useCurrentPet } from "@/hooks/usePets";
import { type RecordForm, type RecordFormValues, type RecordTypeDef, getRecordType, listRecordTypes } from "@/record-types";
import {
  ALERT_LABEL,
  ALERT_OPTIONS,
  EMPTY_SCHEDULE_FORM,
  EVERY_UNITS,
  EVERY_UNIT_LABEL,
  RULE_KINDS,
  RULE_KIND_LABEL,
  type ScheduleFormValues,
  scheduleFormSchema,
  suggestedScheduleForm,
  suggestedStartDate,
  toFormValues,
  toNewSchedule,
  toSchedulePatch,
} from "./scheduleForm";

const input = "h-12 text-base";

interface TemplateSectionProps {
  def: RecordTypeDef;
  species: Species;
  petId: string;
  initialPayload: Record<string, unknown> | undefined;
  formRef: RefObject<RecordForm | null>;
  open: boolean;
  onToggle: (open: boolean) => void;
}

/** The type's own payload form, on a separate react-hook-form instance; remounted (keyed) when the type changes. */
function TemplateSection({ def, species, petId, initialPayload, formRef, open, onToggle }: TemplateSectionProps) {
  const form = useForm<RecordFormValues>({
    resolver: zodResolver(buildRecordFormSchema(def)),
    defaultValues: { ...initialFormValues(def), payload: { ...def.defaultPayload, ...def.formDefaults, ...initialPayload } },
  });
  useEffect(() => {
    formRef.current = form;
    return () => {
      formRef.current = null;
    };
  }, [form, formRef]);
  // react-hook-form only maintains a formState field that is read during a render; the schedule
  // form's submit reads isDirty off the ref, so subscribe to it here.
  const { isDirty } = form.formState;
  const Form = def.Form;
  if (!Form) return null;
  return (
    <details open={open} onToggle={(e) => onToggle(e.currentTarget.open)} className="rounded-card bg-card p-4 shadow-card">
      <summary className="cursor-pointer list-none font-heading text-base">打勾時的預設內容</summary>
      <p className="mt-1 text-xs text-muted-foreground">{isDirty ? "打勾後仍可點紀錄修改。" : "不填則用型別預設;打勾後仍可點紀錄修改。"}</p>
      <div className="mt-4 space-y-4">
        <Form form={form} species={species} petId={petId} />
      </div>
    </details>
  );
}

function ScheduleFormBody({ scheduleId }: { scheduleId: string | undefined }) {
  const navigate = useNavigate();
  const isEdit = Boolean(scheduleId);
  const [params] = useSearchParams();
  const { pets, pet: currentPet, loading: petsLoading } = useCurrentPet();
  const schedule = useLiveQuery(
    () => (scheduleId ? scheduleRepo.get(scheduleId).then((s) => (s && !s.deletedAt ? s : null)) : Promise.resolve(undefined)),
    [scheduleId],
  );

  const form = useForm<ScheduleFormValues>({ resolver: zodResolver(scheduleFormSchema), defaultValues: EMPTY_SCHEDULE_FORM });
  const times = useFieldArray({ control: form.control, name: "times" });
  const templateRef = useRef<RecordForm | null>(null);
  // Open on a new schedule so the fields are seen; an existing one opens only when it has a template.
  const [templateOpen, setTemplateOpen] = useState(!isEdit);
  const [templateError, setTemplateError] = useState<string>();
  const [showAllTypes, setShowAllTypes] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  /** The record's day when this form was opened from the reminder prompt. */
  const [suggestedFrom, setSuggestedFrom] = useState<string>();
  const loadedRef = useRef(false);

  useEffect(() => {
    if (loadedRef.current) return;
    if (isEdit) {
      if (!schedule) return;
      loadedRef.current = true;
      form.reset(toFormValues(schedule));
      setTemplateOpen(schedule.payloadTemplate !== undefined);
      return;
    }
    if (petsLoading) return;
    loadedRef.current = true;
    // Opened from the "建立提醒" prompt after saving a record: prefill pet, type and repeat.
    const suggestedDef = getRecordType(params.get("type") ?? "");
    const suggestedPet = pets.find((p) => p.id === params.get("petId"));
    const suggested =
      suggestedDef?.suggestSchedule && suggestedPet
        ? suggestedScheduleForm({ petId: suggestedPet.id, recordType: suggestedDef.code, title: suggestedDef.label, repeat: suggestedDef.suggestSchedule, from: params.get("from") ?? "" })
        : null;
    form.reset(suggested ?? { ...EMPTY_SCHEDULE_FORM, petId: currentPet?.id ?? pets[0]?.id ?? "", startDate: dayKey(new Date()) });
    if (suggested) setSuggestedFrom(params.get("from") ?? undefined);
  }, [isEdit, schedule, petsLoading, currentPet, pets, form, params]);

  const values = form.watch();

  // A prefilled reminder keeps its first date one period after the record while the user
  // changes the repeat, until they pick a start date themselves.
  useEffect(() => {
    if (!suggestedFrom || form.formState.dirtyFields.startDate) return;
    if (!Number.isInteger(values.everyN) || values.everyN < 1) return;
    const next = suggestedStartDate(suggestedFrom, { kind: values.kind, everyUnit: values.everyUnit, everyN: values.everyN });
    if (next !== form.getValues("startDate")) form.setValue("startDate", next);
  }, [suggestedFrom, values.kind, values.everyUnit, values.everyN, form]);
  const pet = pets.find((p) => p.id === values.petId);
  const species: Species = pet?.species ?? "dog";
  const def = getRecordType(values.recordType);
  const typeOptions = (showAllTypes ? listRecordTypes() : listRecordTypes(species)).map((d) => ({ value: d.code, label: d.label }));
  if (def && !typeOptions.some((o) => o.value === def.code)) typeOptions.push({ value: def.code, label: def.label });

  function pickType(code: string | undefined) {
    if (!code) return;
    const prev = getRecordType(form.getValues("recordType"));
    const title = form.getValues("title");
    form.setValue("recordType", code, { shouldValidate: true });
    // Keep a title the user typed; replace one that was only the previous type's label.
    if (!title || title === prev?.label) form.setValue("title", getRecordType(code)?.label ?? "");
  }

  async function onSubmit(v: ScheduleFormValues) {
    setTemplateError(undefined);
    let template: Record<string, unknown> | undefined;
    const tf = templateRef.current;
    const hadTemplate = schedule != null && schedule.recordType === v.recordType && schedule.payloadTemplate !== undefined;
    if (tf && def?.Form && (tf.formState.isDirty || hadTemplate)) {
      if (!(await tf.trigger("payload"))) {
        setTemplateOpen(true);
        setTemplateError("預設內容有錯,請修正");
        return;
      }
      template = tf.getValues().payload;
    }
    if (isEdit && scheduleId) await scheduleRepo.update(scheduleId, toSchedulePatch(v, template));
    else await scheduleRepo.add(toNewSchedule(v, template));
    toast.success(isEdit ? "已更新" : "已新增提醒");
    navigate("/more/schedules");
  }

  async function remove() {
    if (!scheduleId) return;
    await scheduleRepo.softDelete(scheduleId);
    toast.success("已刪除提醒");
    navigate("/more/schedules");
  }

  if (petsLoading || (isEdit && schedule === undefined)) return <TopBar title="提醒" back />;
  if (isEdit && schedule === null) {
    return (
      <>
        <TopBar title="提醒" back />
        <main className="px-4">
          <p className="text-sm text-muted-foreground">找不到這個提醒,可能已被刪除。</p>
        </main>
      </>
    );
  }
  if (pets.length === 0) {
    return (
      <>
        <TopBar title="新增提醒" back />
        <main className="px-4">
          <p className="text-sm text-muted-foreground">先新增一隻寵物,才能設定提醒。</p>
        </main>
      </>
    );
  }

  const err = form.formState.errors;
  return (
    <>
      <TopBar title={isEdit ? "編輯提醒" : "新增提醒"} back />
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 px-4 pb-8">
        {pets.length > 1 && (
          <Field label="寵物" error={err.petId?.message}>
            <Controller
              control={form.control}
              name="petId"
              render={({ field }) => (
                <ChoiceChips ariaLabel="寵物" options={pets.map((p) => ({ value: p.id, label: p.name }))} value={field.value} onChange={(v) => v && field.onChange(v)} />
              )}
            />
          </Field>
        )}

        <Field label="紀錄型別" error={err.recordType?.message}>
          <ChoiceChips ariaLabel="紀錄型別" options={typeOptions} value={values.recordType || undefined} onChange={pickType} />
          {!showAllTypes && (
            <button type="button" onClick={() => setShowAllTypes(true)} className="mt-2 min-h-11 cursor-pointer text-sm font-semibold text-primary-strong">
              顯示全部型別
            </button>
          )}
        </Field>

        <Field label="標題" htmlFor="sch-title" error={err.title?.message}>
          <Input id="sch-title" className={input} placeholder="心絲蟲藥、剪指甲…" {...form.register("title")} />
        </Field>

        <Field label="重複" error={err.kind?.message}>
          <Controller
            control={form.control}
            name="kind"
            render={({ field }) => (
              <ChoiceChips ariaLabel="重複" options={RULE_KINDS.map((k) => ({ value: k, label: RULE_KIND_LABEL[k] }))} value={field.value} onChange={(v) => v && field.onChange(v)} />
            )}
          />
        </Field>

        {values.kind === "daily" && (
          <div className="space-y-3">
            {times.fields.map((f, i) => (
              <div key={f.id} className="flex items-end gap-2">
                <div className="flex-1">
                  <Field label={`時段 ${i + 1}`} htmlFor={`sch-time-${i}`} error={err.times?.[i]?.value?.message}>
                    <Input id={`sch-time-${i}`} type="time" className={input} {...form.register(`times.${i}.value`)} />
                  </Field>
                </div>
                {times.fields.length > 1 && (
                  <Button type="button" variant="ghost" className="size-12" aria-label="刪除時段" onClick={() => times.remove(i)}>
                    <Trash2 size={18} />
                  </Button>
                )}
              </div>
            ))}
            {err.times?.message && (
              <p role="alert" className="text-sm text-destructive">
                {err.times.message}
              </p>
            )}
            {times.fields.length < 6 && (
              <Button type="button" variant="outline" className="h-11 rounded-pill" onClick={() => times.append({ value: "18:00" })}>
                <Plus size={16} /> 新增時段
              </Button>
            )}
          </div>
        )}

        {values.kind === "weekly" && (
          <Field label="星期" error={err.weekdays?.message}>
            <Controller
              control={form.control}
              name="weekdays"
              render={({ field }) => (
                <ToggleChips ariaLabel="星期" options={WEEKDAY_LABEL.map((l, i) => ({ value: String(i), label: `週${l}` }))} value={field.value} onChange={field.onChange} />
              )}
            />
          </Field>
        )}

        {values.kind === "monthly" && (
          <Field label="每月幾日" htmlFor="sch-dom" error={err.dayOfMonth?.message} hint="當月沒有這一天時,順延到月底">
            <Input id="sch-dom" type="number" inputMode="numeric" min="1" max="31" className={input} {...form.register("dayOfMonth", { setValueAs: toIntOrUndefined })} />
          </Field>
        )}

        {values.kind === "interval" && (
          <>
            <Field label="每幾" htmlFor="sch-every" error={err.everyN?.message}>
              <Input id="sch-every" type="number" inputMode="numeric" min="1" max="365" className={input} {...form.register("everyN", { setValueAs: toIntOrUndefined })} />
            </Field>
            <Field label="單位" error={err.everyUnit?.message}>
              <Controller
                control={form.control}
                name="everyUnit"
                render={({ field }) => (
                  <ChoiceChips ariaLabel="單位" options={EVERY_UNITS.map((u) => ({ value: u, label: EVERY_UNIT_LABEL[u] }))} value={field.value} onChange={(v) => v && field.onChange(v)} />
                )}
              />
            </Field>
          </>
        )}

        {values.kind === "once" && (
          <Field label="日期" htmlFor="sch-once" error={err.onceDate?.message}>
            <Input id="sch-once" type="date" className={input} {...form.register("onceDate")} />
          </Field>
        )}

        {values.kind !== "daily" && (
          <Field label="時間" htmlFor="sch-time" error={err.time?.message}>
            <Input id="sch-time" type="time" className={input} {...form.register("time")} />
          </Field>
        )}

        {values.kind !== "once" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="起始日" htmlFor="sch-start" error={err.startDate?.message} hint={values.kind === "interval" || values.kind === "yearly" ? "這天是第一次提醒日" : undefined}>
              <Input id="sch-start" type="date" className={input} {...form.register("startDate")} />
            </Field>
            <Field label="結束日(可空)" htmlFor="sch-end" error={err.endDate?.message}>
              <Input id="sch-end" type="date" className={input} {...form.register("endDate")} />
            </Field>
          </div>
        )}

        <Field label="行事曆提前提醒" error={err.alert?.message}>
          <Controller
            control={form.control}
            name="alert"
            render={({ field }) => (
              <ChoiceChips ariaLabel="行事曆提前提醒" options={ALERT_OPTIONS.map((a) => ({ value: a, label: ALERT_LABEL[a] }))} value={field.value} onChange={(v) => v && field.onChange(v)} />
            )}
          />
        </Field>

        {isEdit && (
          <div className="flex min-h-12 items-center justify-between rounded-card bg-card px-4 shadow-card">
            <span className="font-semibold">啟用</span>
            <Controller control={form.control} name="active" render={({ field }) => <Switch aria-label="啟用" checked={field.value} onCheckedChange={field.onChange} />} />
          </div>
        )}

        {def && (
          <TemplateSection
            key={def.code}
            def={def}
            species={species}
            petId={values.petId}
            initialPayload={schedule && schedule.recordType === def.code ? schedule.payloadTemplate : undefined}
            formRef={templateRef}
            open={templateOpen}
            onToggle={setTemplateOpen}
          />
        )}
        {templateError && (
          <p role="alert" className="text-sm text-destructive">
            {templateError}
          </p>
        )}

        <Button type="submit" className="h-12 w-full rounded-pill text-base font-semibold" disabled={form.formState.isSubmitting}>
          儲存
        </Button>
        {isEdit && (
          <Button type="button" variant="ghost" className="h-11 w-full rounded-pill text-destructive" onClick={() => setDeleteOpen(true)}>
            刪除提醒
          </Button>
        )}
      </form>
      <ConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} title="刪除這個提醒?" description="已經打勾產生的紀錄會保留。" confirmLabel="確定刪除" destructive onConfirm={remove} />
    </>
  );
}

export default function ScheduleFormPage() {
  const { scheduleId } = useParams();
  const [params] = useSearchParams();
  // A new form is keyed by its query string so the reminder offer can prefill a form that is already open.
  return <ScheduleFormBody key={scheduleId ?? `new?${params.toString()}`} scheduleId={scheduleId} />;
}
