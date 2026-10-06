import { zodResolver } from "@hookform/resolvers/zod";
import { Package, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { toIntOrUndefined, toNumberOrUndefined } from "@/components/form/formUtils";
import { RestockDialog } from "@/components/inventory/RestockDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { inventoryRepo } from "@/data/repos/inventoryRepo";
import { INVENTORY_UNITS } from "@/data/types";
import { EXPENSE_CATEGORIES } from "@/domain/expense/categories";
import { estimateText } from "@/domain/inventory/format";
import { useInventory } from "@/hooks/useInventory";
import { EMPTY_INVENTORY_FORM, type InventoryFormValues, inventoryFormSchema, suggestedQty, toFormValues, toNewItem, toPatch } from "./inventoryForm";

const input = "h-12 text-base";
const select = "h-12 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export default function InventoryFormPage() {
  const { itemId } = useParams();
  const isEdit = Boolean(itemId);
  const navigate = useNavigate();
  const { views, pets, schedules, today, loading } = useInventory();
  const view = views.find((v) => v.item.id === itemId);
  const form = useForm<InventoryFormValues>({ resolver: zodResolver(inventoryFormSchema), defaultValues: EMPTY_INVENTORY_FORM });
  const links = useFieldArray({ control: form.control, name: "links" });
  const loadedRef = useRef(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [restockOpen, setRestockOpen] = useState(false);

  useEffect(() => {
    if (loadedRef.current || !isEdit || !view) return;
    loadedRef.current = true;
    form.reset(toFormValues(view.item, view.estimate));
  }, [isEdit, view, form]);

  const err = form.formState.errors;
  const activeIds = new Set(pets.map((p) => p.id));
  const chosen = form.watch("links").map((l) => l.scheduleId);
  // Pickable: active schedules of unarchived pets. A link the item already holds stays listed even when
  // its schedule is now inactive or gone, marked so, instead of showing an empty "請選排程".
  const options = schedules
    .filter((s) => (s.active && !s.deletedAt && activeIds.has(s.petId)) || chosen.includes(s.id))
    .map((s) => ({ value: s.id, label: `${pets.find((p) => p.id === s.petId)?.name ?? ""} · ${s.title}${s.active && !s.deletedAt ? "" : "(已停用)"}` }));
  for (const id of chosen) if (id && !options.some((o) => o.value === id)) options.push({ value: id, label: "排程已刪除" });

  function pickSchedule(i: number, scheduleId: string) {
    form.setValue(`links.${i}.scheduleId`, scheduleId, { shouldValidate: true, shouldDirty: true });
    const s = schedules.find((x) => x.id === scheduleId);
    const qty = s && suggestedQty(s);
    if (qty !== undefined && form.getValues(`links.${i}.qtyPerEvent`) === undefined) form.setValue(`links.${i}.qtyPerEvent`, qty, { shouldValidate: true });
  }

  async function onSubmit(v: InventoryFormValues) {
    if (isEdit && itemId) await inventoryRepo.update(itemId, toPatch(v, today));
    else await inventoryRepo.add(toNewItem(v, today));
    toast.success(isEdit ? "已更新" : "已新增庫存");
    navigate("/more/inventory");
  }

  async function remove() {
    if (!itemId) return;
    await inventoryRepo.softDelete(itemId);
    toast.success("已刪除庫存項目");
    navigate("/more/inventory");
  }

  if (loading) return <TopBar title="庫存" back />;
  if (isEdit && !view && !loadedRef.current) {
    return (
      <>
        <TopBar title="庫存" back />
        <EmptyState icon={Package} title="找不到這個項目" description="它可能已經被刪除。" />
      </>
    );
  }

  const firstPetId = view?.petIds[0];
  const expensePet = pets.find((p) => p.id === firstPetId);

  return (
    <>
      <TopBar title={isEdit ? "編輯庫存" : "新增庫存"} back />
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 px-4 pb-8">
        <Field label="名稱" htmlFor="inv-name" error={err.name?.message}>
          <Input id="inv-name" className={input} placeholder="皇家處方糧、心絲蟲藥、貓砂…" {...form.register("name")} />
        </Field>

        <Field label="單位" error={err.unit?.message}>
          <Controller control={form.control} name="unit" render={({ field }) => <ChoiceChips ariaLabel="單位" options={INVENTORY_UNITS.map((u) => ({ value: u, label: u }))} value={field.value} onChange={(v) => v && field.onChange(v)} />} />
        </Field>

        <Field label="一包多少" htmlFor="inv-package" error={err.packageSize?.message}>
          <Input id="inv-package" type="number" inputMode="decimal" min="0" step="any" className={input} {...form.register("packageSize", { setValueAs: toNumberOrUndefined })} />
        </Field>

        <div className="space-y-3 rounded-card bg-card p-4 shadow-card">
          <h2 className="font-heading text-base">用這包的排程</h2>
          <p className="text-xs text-muted-foreground">每次打勾用掉多少;兩隻共用就各加一個排程。</p>
          {links.fields.map((f, i) => (
            <div key={f.id} className="flex items-end gap-2">
              <div className="min-w-0 flex-1 space-y-3">
                <Field label={`排程 ${i + 1}`} htmlFor={`inv-link-${i}-schedule`} error={err.links?.[i]?.scheduleId?.message}>
                  <select id={`inv-link-${i}-schedule`} className={select} value={chosen[i] ?? ""} onChange={(e) => pickSchedule(i, e.target.value)}>
                    <option value="">請選排程</option>
                    {options
                      .filter((o) => o.value === chosen[i] || !chosen.includes(o.value))
                      .map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label={`每次用量 ${i + 1}`} htmlFor={`inv-link-${i}-qty`} error={err.links?.[i]?.qtyPerEvent?.message}>
                  <Input id={`inv-link-${i}-qty`} type="number" inputMode="decimal" min="0" step="any" className={input} {...form.register(`links.${i}.qtyPerEvent`, { setValueAs: toNumberOrUndefined })} />
                </Field>
              </div>
              {links.fields.length > 1 && (
                <Button type="button" variant="ghost" className="size-12" aria-label={`刪除排程 ${i + 1}`} onClick={() => links.remove(i)}>
                  <Trash2 size={18} />
                </Button>
              )}
            </div>
          ))}
          {err.links?.message && (
            <p role="alert" className="text-sm text-destructive">
              {err.links.message}
            </p>
          )}
          {links.fields.length < options.length && (
            <Button type="button" variant="outline" className="h-11 rounded-pill" onClick={() => links.append({ scheduleId: "", qtyPerEvent: undefined as unknown as number })}>
              <Plus size={16} /> 加一個排程
            </Button>
          )}
        </div>

        <Field label={isEdit ? "校正剩餘量" : "目前剩餘量"} htmlFor="inv-stock" error={err.stockQty?.message} hint={isEdit && view ? `目前推估:${estimateText(view.estimate)}` : undefined}>
          <Input id="inv-stock" type="number" inputMode="decimal" min="0" step="any" className={input} {...form.register("stockQty", { setValueAs: toNumberOrUndefined })} />
        </Field>

        <Field label="前置天數" htmlFor="inv-lead" error={err.leadDays?.message} hint="用完前幾天提醒該買了">
          <Input id="inv-lead" type="number" inputMode="numeric" min="0" max="60" step="1" className={input} {...form.register("leadDays", { setValueAs: toIntOrUndefined })} />
        </Field>

        <Field label="支出分類" error={err.expenseCategory?.message}>
          <Controller control={form.control} name="expenseCategory" render={({ field }) => <ChoiceChips ariaLabel="支出分類" options={EXPENSE_CATEGORIES.map((c) => ({ value: c.code, label: c.label }))} value={field.value} onChange={(v) => v && field.onChange(v)} />} />
        </Field>

        <Button type="submit" className="h-12 w-full rounded-pill text-base font-semibold" disabled={form.formState.isSubmitting}>
          儲存
        </Button>
        {isEdit && (
          <>
            <Button type="button" variant="outline" className="h-12 w-full rounded-pill text-base font-semibold" onClick={() => setRestockOpen(true)}>
              買了一包
            </Button>
            <Button type="button" variant="ghost" className="h-12 w-full rounded-pill text-base text-destructive" onClick={() => setDeleteOpen(true)}>
              刪除
            </Button>
          </>
        )}
      </form>
      {view && (
        <RestockDialog
          item={restockOpen ? view.item : null}
          estimate={view.estimate}
          expensePet={expensePet ? { id: expensePet.id, name: expensePet.name } : null}
          onClose={() => setRestockOpen(false)}
          onDone={() => navigate("/more/inventory")}
        />
      )}
      <ConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} title="刪除這個庫存項目?" description="不會動到排程與紀錄。" confirmLabel="確定刪除" destructive onConfirm={remove} />
    </>
  );
}
