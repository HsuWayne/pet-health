import { Cake, Droplets, ShoppingCart, TriangleAlert } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { CategoryDot } from "@/components/CategoryDot";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { RestockDialog } from "@/components/inventory/RestockDialog";
import { useRecordSheet } from "@/components/record/RecordSheetProvider";
import { Checkbox } from "@/components/ui/checkbox";
import { recordRepo } from "@/data/repos/recordRepo";
import { todoRepo } from "@/data/repos/todoRepo";
import { toyRepo } from "@/data/repos/toyRepo";
import { estimateInventory, linkedPetIds } from "@/domain/inventory/estimate";
import { ALL_PETS } from "@/domain/pet";
import { fromDayKey } from "@/domain/time";
import type { TodoItem } from "@/domain/todo/buildTodos";
import { useTodos } from "@/hooks/useTodos";
import { getRecordType, templateSummary } from "@/record-types";

interface TodoListProps {
  days: string[];
  selection: string;
  /** Home: 逾期 / 今天 groups with headings and an empty state. Calendar: flat list, nothing when empty. */
  showOverdueGroup: boolean;
}

type Toggle = (item: TodoItem, checked: boolean) => Promise<void>;
type Open = (item: TodoItem) => Promise<void>;

function shortDate(key: string): string {
  const d = fromDayKey(key);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function TodoList({ days, selection, showOverdueGroup }: TodoListProps) {
  const { items, schedules, pets, allPets, inventory, allSchedules, loading } = useTodos(days, selection);
  const sheet = useRecordSheet();
  const [confirmItem, setConfirmItem] = useState<TodoItem | null>(null);
  const [restockItem, setRestockItem] = useState<TodoItem | null>(null);
  const tickedHere = useRef<Set<string>>(new Set());
  if (loading) return null;
  const today = days[days.length - 1];

  const toggle: Toggle = async (item, checked) => {
    if (item.kind === "restock") {
      if (checked) setRestockItem(item);
      return;
    }
    if (item.kind === "toy_clean") {
      if (!checked || !item.toyId) return;
      try {
        await toyRepo.markCleaned(item.toyId, today);
        toast.success("已記清洗");
      } catch (err) {
        console.error(err);
        toast.error("沒記成");
      }
      return;
    }
    const schedule = schedules.find((s) => s.id === item.scheduleId);
    if (!schedule) return;
    if (checked) {
      const def = getRecordType(schedule.recordType);
      if (!def) {
        toast.error("這個提醒的紀錄型別不存在");
        return;
      }
      try {
        const result = await todoRepo.complete(item, schedule, def);
        if (result === "invalid-template") toast.error("範本已失效,請編輯排程");
        else tickedHere.current.add(item.key);
      } catch (err) {
        console.error(err);
        toast.error("無法建立紀錄");
      }
      return;
    }
    if (!item.recordId) return;
    try {
      const record = await recordRepo.get(item.recordId);
      if (record && (record.photoIds.length > 0 || record.note)) {
        setConfirmItem(item);
        return;
      }
      await todoRepo.uncomplete(item);
      tickedHere.current.delete(item.key);
    } catch (err) {
      console.error(err);
      toast.error("無法取消打勾");
    }
  };

  const open: Open = async (item) => {
    if (!item.recordId) return;
    const record = await recordRepo.get(item.recordId);
    if (record) sheet.openEdit(record);
  };

  const petName = (id: string | null) => pets.find((p) => p.id === id)?.name;
  // What ticking the row would record (the schedule's default content), shown under the title.
  const detailOf = (item: TodoItem) => {
    const schedule = schedules.find((s) => s.id === item.scheduleId);
    const def = schedule && getRecordType(schedule.recordType);
    return def ? templateSummary(def, schedule.payloadTemplate) : undefined;
  };
  const groupByPet = selection === ALL_PETS;

  // Home mode groups by day: 逾期 keeps only unfinished schedule rows (or ones just ticked this
  // mount, so they stay in place struck through instead of jumping away). Anniversaries never
  // show on a past day; they only appear on their own day (the calendar's job).
  const past = items.filter((i) => i.dayKey < today && i.kind === "schedule" && (!i.done || tickedHere.current.has(i.key)));
  const current = items.filter((i) => i.dayKey >= today);
  const homeEmpty = showOverdueGroup && past.length === 0 && current.length === 0;

  if (homeEmpty || items.length === 0) {
    if (!showOverdueGroup) return null;
    return (
      <section aria-label="待辦" className="rounded-card bg-card p-4 shadow-card">
        <p className="text-sm text-muted-foreground">今天沒有待辦。</p>
        {schedules.length === 0 && (
          <Link to="/more/schedules" className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-primary-strong">
            設定提醒
          </Link>
        )}
      </section>
    );
  }

  return (
    <section aria-label="待辦" className="space-y-3">
      {showOverdueGroup ? (
        <>
          {past.length > 0 && <Group heading="逾期" items={past} groupByPet={groupByPet} petName={petName} detailOf={detailOf} showDate onToggle={toggle} onOpen={open} />}
          {current.length > 0 && <Group heading="今天" items={current} groupByPet={groupByPet} petName={petName} detailOf={detailOf} showDate={false} onToggle={toggle} onOpen={open} />}
        </>
      ) : (
        <Group items={items} groupByPet={groupByPet} petName={petName} detailOf={detailOf} showDate={false} onToggle={toggle} onOpen={open} />
      )}
      {(() => {
        const inv = inventory.find((i) => i.id === restockItem?.inventoryId) ?? null;
        const activeIds = new Set(allPets.map((p) => p.id));
        const usable = allSchedules.filter((s) => activeIds.has(s.petId));
        const firstPetId = inv ? linkedPetIds(inv, usable)[0] : undefined;
        const expensePet = allPets.find((p) => p.id === firstPetId);
        return (
          <RestockDialog
            item={inv}
            estimate={inv ? estimateInventory(inv, usable, today) : null}
            expensePet={expensePet ? { id: expensePet.id, name: expensePet.name } : null}
            onClose={() => setRestockItem(null)}
          />
        );
      })()}
      <ConfirmDialog
        open={confirmItem !== null}
        onOpenChange={(o) => !o && setConfirmItem(null)}
        title="取消打勾?"
        description="這筆紀錄已有照片或備註,取消後會一併刪除。"
        confirmLabel="確定取消"
        destructive
        onConfirm={async () => {
          if (!confirmItem) return;
          try {
            await todoRepo.uncomplete(confirmItem);
            tickedHere.current.delete(confirmItem.key);
          } catch (err) {
            console.error(err);
            toast.error("無法取消打勾");
          }
        }}
      />
    </section>
  );
}

interface GroupProps {
  heading?: string;
  items: TodoItem[];
  groupByPet: boolean;
  petName: (id: string | null) => string | undefined;
  detailOf: (item: TodoItem) => string | undefined;
  showDate: boolean;
  onToggle: Toggle;
  onOpen: Open;
}

function Group({ heading, items, groupByPet, petName, detailOf, showDate, onToggle, onOpen }: GroupProps) {
  // Items arrive sorted; buckets keep first-seen pet order. The backup row (petId null) has no sub-heading.
  const buckets = new Map<string | null, TodoItem[]>();
  for (const item of items) {
    const key = groupByPet ? item.petId : null;
    const list = buckets.get(key);
    if (list) list.push(item);
    else buckets.set(key, [item]);
  }
  return (
    <div className="overflow-hidden rounded-card bg-card shadow-card">
      {heading && <h2 className="px-4 pt-3 font-heading text-base">{heading}</h2>}
      {[...buckets.entries()]
        .sort((a, b) => Number(a[0] !== null) - Number(b[0] !== null))
        .map(([petId, list]) => (
        <div key={petId ?? "none"}>
          {groupByPet && petId && <h3 className="px-4 pt-2 text-xs font-semibold text-muted-foreground">{petName(petId)}</h3>}
          <ul>
            {list.map((item) => (
              <Row key={item.key} item={item} detail={detailOf(item)} showDate={showDate} onToggle={onToggle} onOpen={onOpen} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Row({ item, detail, showDate, onToggle, onOpen }: { item: TodoItem; detail: string | undefined; showDate: boolean; onToggle: Toggle; onOpen: Open }) {
  if (item.kind === "backup") {
    const tone = item.tone === "danger" ? "bg-destructive/10 text-destructive" : "bg-primary-soft text-primary-foreground";
    return (
      <li role="status" aria-label="備份提醒" className={`flex min-h-12 items-center gap-3 px-4 py-2 ${tone}`}>
        <TriangleAlert size={20} aria-hidden="true" className="shrink-0" />
        <span className="flex-1 text-sm">{item.title}</span>
        <Link to="/more/backup" className="h-11 shrink-0 rounded-pill bg-card px-3 text-sm font-semibold leading-11 text-foreground shadow-card">
          去備份
        </Link>
      </li>
    );
  }
  if (item.kind === "anniversary") {
    return (
      <li className="flex min-h-12 items-center gap-3 border-b border-border px-4 last:border-b-0">
        <Cake size={20} aria-hidden="true" className="shrink-0 text-primary" />
        <span className="flex-1 text-sm font-semibold">{item.title}</span>
      </li>
    );
  }
  if (item.kind === "restock") {
    return (
      <li className="flex min-h-12 items-center gap-3 border-b border-border px-4 last:border-b-0">
        <Checkbox aria-label={item.title} checked={false} onCheckedChange={(checked) => void onToggle(item, checked)} className="size-5" />
        <ShoppingCart size={20} aria-hidden="true" className="shrink-0 text-primary" />
        <span className="min-w-0 flex-1 text-sm">
          <span className="block">{item.title}</span>
          {item.subtitle && <span className="block text-xs text-muted-foreground">{item.subtitle}</span>}
        </span>
      </li>
    );
  }
  if (item.kind === "toy_clean") {
    const sub = item.tone === "warn" ? "text-destructive" : "text-muted-foreground";
    return (
      <li className="flex min-h-12 items-center gap-3 border-b border-border px-4 last:border-b-0">
        <Checkbox aria-label={item.title} checked={false} onCheckedChange={(checked) => void onToggle(item, checked)} className="size-5" />
        <Droplets size={20} aria-hidden="true" className="shrink-0 text-primary" />
        <span className="min-w-0 flex-1 text-sm">
          <span className="block">{item.title}</span>
          {item.subtitle && <span className={`block text-xs ${sub}`}>{item.subtitle}</span>}
        </span>
      </li>
    );
  }
  const def = item.recordType ? getRecordType(item.recordType) : undefined;
  return (
    <li className="flex min-h-12 items-center gap-3 border-b border-border px-4 last:border-b-0">
      <Checkbox
        aria-label={showDate ? `${item.title} ${item.time} ${shortDate(item.dayKey)}` : `${item.title} ${item.time}`}
        checked={item.done}
        disabled={!item.editable || !def}
        onCheckedChange={(checked) => void onToggle(item, checked)}
        className="size-5"
      />
      {def ? <CategoryDot category={def.category} /> : <span className="text-xs text-muted-foreground">未知型別</span>}
      {item.done ? (
        <button type="button" onClick={() => void onOpen(item)} className="min-w-0 min-h-11 flex-1 cursor-pointer text-left text-sm text-muted-foreground line-through">
          <span className="block">{item.title}</span>
          {detail && <span className="block text-xs">{detail}</span>}
        </button>
      ) : (
        <span className="min-w-0 flex-1 text-sm">
          <span className="block">{item.title}</span>
          {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
        </span>
      )}
      {showDate && <span className="text-xs font-semibold text-destructive">{shortDate(item.dayKey)}</span>}
      <span className="text-sm text-muted-foreground">{item.time}</span>
    </li>
  );
}
