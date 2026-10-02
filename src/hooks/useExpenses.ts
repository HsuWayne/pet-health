import { useLiveQuery } from "dexie-react-hooks";
import { recordRepo } from "@/data/repos/recordRepo";
import { type ExpenseRow, toExpenseRows } from "@/domain/expense/expense";
import { ALL_PETS } from "@/domain/pet";

/**
 * Expense rows in the ISO range. selection: a pet id, ALL_PETS, or "" (no pets yet).
 * In all-pets mode only the given (active) pets' records are kept. undefined while loading.
 */
export function useExpenses(selection: string, petIds: string[], range: { from: string; to: string }): ExpenseRow[] | undefined {
  // Arrays are compared by identity; join them so callers can pass a fresh array each render.
  const petIdsKey = petIds.join(",");
  const queryKey = [selection, petIdsKey, range.from, range.to].join("|");
  const result = useLiveQuery(async () => {
    if (!selection) return { queryKey, rows: [] as ExpenseRow[] };
    const all = selection === ALL_PETS;
    const records = await recordRepo.listBetween(all ? null : selection, range.from, range.to);
    const keep = new Set(petIdsKey.split(","));
    return { queryKey, rows: toExpenseRows(all ? records.filter((r) => keep.has(r.petId)) : records) };
  }, [queryKey]);
  // useLiveQuery keeps the previous result until the new query settles; never hand out another period's rows.
  return result?.queryKey === queryKey ? result.rows : undefined;
}
