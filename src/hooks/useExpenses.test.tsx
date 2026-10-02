import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { recordRepo } from "@/data/repos/recordRepo";
import { monthRangeIso } from "@/domain/time";
import { useExpenses } from "@/hooks/useExpenses";

function Probe({ year, month }: { year: number; month: number }) {
  const rows = useExpenses("p1", ["p1"], monthRangeIso(year, month));
  return <span>{rows === undefined ? "loading" : String(rows.length)}</span>;
}

describe("useExpenses", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await db.records.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("never hands out another period's rows while the new query is loading", async () => {
    await recordRepo.add({ petId: "p1", type: "expense", occurredAt: new Date(2026, 9, 2, 12).toISOString(), photoIds: [], payload: { amount: 100, category: "food" }, source: "manual" });
    await act(async () => root.render(<Probe year={2026} month={10} />));
    await vi.waitFor(() => expect(host.textContent).toBe("1"));

    act(() => root.render(<Probe year={2026} month={9} />));
    expect(host.textContent).toBe("loading");
    await vi.waitFor(() => expect(host.textContent).toBe("0"));
  });
});
