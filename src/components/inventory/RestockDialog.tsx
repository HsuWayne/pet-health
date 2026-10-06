import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { inventoryRepo } from "@/data/repos/inventoryRepo";
import { recordRepo } from "@/data/repos/recordRepo";
import type { InventoryItem } from "@/data/types";
import type { InventoryEstimate } from "@/domain/inventory/estimate";
import { parseRestockInput, restockPatch } from "@/domain/inventory/restock";
import { dayKey, nowIso } from "@/domain/time";

interface RestockDialogProps {
  /** The item being restocked; null keeps the dialog closed. */
  item: InventoryItem | null;
  estimate: InventoryEstimate | null;
  /** The pet an expense record goes under (the item's first linked pet); null when none is linked. */
  expensePet: { id: string; name: string } | null;
  /** Called on cancel and after a restock alike. */
  onClose: () => void;
  /** Called only after the stock was added (before onClose). */
  onDone?: () => void;
}

/** "買了一包": adds packages to the stock from today and, when an amount is given, records an expense. */
export function RestockDialog({ item, estimate, expensePet, onClose, onDone }: RestockDialogProps) {
  const [packs, setPacks] = useState("1");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<{ field: "packs" | "amount"; message: string }>();
  const [busy, setBusy] = useState(false);

  function close() {
    setPacks("1");
    setAmount("");
    setError(undefined);
    onClose();
  }

  async function confirm() {
    if (!item) return;
    const input = parseRestockInput(packs, amount);
    if (!input.ok) {
      setError({ field: input.field, message: input.message });
      return;
    }
    setBusy(true);
    try {
      await inventoryRepo.update(item.id, restockPatch(item, estimate, input.packs, dayKey(new Date())));
    } catch (err) {
      console.error(err);
      toast.error("入庫失敗");
      setBusy(false);
      return;
    }
    if (input.amount !== undefined) {
      // A separate table, so a separate write: the stock is in even if this fails.
      try {
        if (!expensePet) throw new Error("no linked pet");
        await recordRepo.add({ petId: expensePet.id, type: "expense", occurredAt: nowIso(), photoIds: [], payload: { amount: input.amount, category: item.expenseCategory, item: item.name }, source: "manual" });
      } catch (err) {
        console.error(err);
        toast.error("已入庫,但支出沒記成");
        setBusy(false);
        onDone?.();
        close();
        return;
      }
    }
    toast.success("已入庫");
    setBusy(false);
    onDone?.();
    close();
  }

  return (
    <Dialog open={item !== null} onOpenChange={(o) => !o && close()}>
      <DialogContent className="rounded-card border border-border shadow-card">
        <DialogHeader>
          <DialogTitle className="font-heading">{item ? `買了 ${item.name}` : ""}</DialogTitle>
          <DialogDescription>
            {item && `每包 ${item.packageSize}${item.unit}。`}
            {expensePet && `填了金額會在 ${expensePet.name} 名下記一筆支出。`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="restock-packs" className="text-sm font-semibold">
              包數
            </Label>
            <Input id="restock-packs" type="number" inputMode="numeric" min="1" step="1" className="h-12 text-base" value={packs} onChange={(e) => setPacks(e.target.value)} />
            {error?.field === "packs" && (
              <p role="alert" className="text-sm text-destructive">
                {error.message}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="restock-amount" className="text-sm font-semibold">
              金額(元,可留空)
            </Label>
            <Input id="restock-amount" type="number" inputMode="numeric" min="0" step="1" className="h-12 text-base" value={amount} onChange={(e) => setAmount(e.target.value)} />
            {error?.field === "amount" && (
              <p role="alert" className="text-sm text-destructive">
                {error.message}
              </p>
            )}
          </div>
        </div>
        <DialogFooter className="flex-row justify-end gap-2">
          <Button variant="ghost" className="h-11 rounded-pill px-5" onClick={close}>
            取消
          </Button>
          <Button className="h-11 rounded-pill px-5 font-semibold" disabled={busy} onClick={() => void confirm()}>
            確定入庫
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
