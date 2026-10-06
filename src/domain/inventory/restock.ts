import type { InventoryItem, NewInventoryItem } from "@/data/types";
import type { InventoryEstimate } from "@/domain/inventory/estimate";

/** The row patch for "bought `packs` packages today": what is estimated to be left plus the new stock, counted from today. */
export function restockPatch(item: InventoryItem, estimate: InventoryEstimate | null, packs: number, today: string): Partial<NewInventoryItem> {
  const base = estimate ? estimate.remaining : item.stockQty;
  return { stockQty: base + packs * item.packageSize, stockAt: today, lastPurchasedAt: today };
}

export type RestockInput = { ok: true; packs: number; amount?: number } | { ok: false; field: "packs" | "amount"; message: string };

/** The restock dialog's two text inputs. A blank amount means "no expense record". */
export function parseRestockInput(packs: string, amount: string): RestockInput {
  const p = Number(packs);
  if (packs.trim() === "" || !Number.isInteger(p) || p < 1 || p > 99) return { ok: false, field: "packs", message: "請填 1 到 99 包" };
  if (amount.trim() === "") return { ok: true, packs: p };
  const a = Number(amount);
  if (!Number.isInteger(a) || a < 1 || a > 9_999_999) return { ok: false, field: "amount", message: "請填整數金額" };
  return { ok: true, packs: p, amount: a };
}
