import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { recordRepo } from "@/data/repos/recordRepo";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { monthRangeIso } from "@/domain/time";
import { useReport, useReportDefaultDays } from "@/hooks/useReport";

function Probe({ month }: { month: number }) {
  const data = useReport("p1", monthRangeIso(2026, month));
  return <span>{data === undefined ? "loading" : `${data.weight.points.length}|${data.preventive.rows[0].latestAt ? "dewormed" : "never"}`}</span>;
}

function DaysProbe() {
  const { days } = useReportDefaultDays();
  return <span>{days === undefined ? "loading" : String(days)}</span>;
}

const add = (type: string, at: Date, payload: Record<string, unknown>) =>
  recordRepo.add({ petId: "p1", type, occurredAt: at.toISOString(), photoIds: [], payload, source: "manual" });

describe("useReport", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await db.records.clear();
    await db.settings.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("never hands out another period's report while the new query is loading", async () => {
    await add("weight", new Date(2026, 9, 2, 12), { kg: 12 });
    await act(async () => root.render(<Probe month={10} />));
    await vi.waitFor(() => expect(host.textContent).toBe("1|never"));

    act(() => root.render(<Probe month={9} />));
    expect(host.textContent).toBe("loading");
    await vi.waitFor(() => expect(host.textContent).toBe("0|never"));
  });

  it("reads the latest preventive record even when it is outside the period", async () => {
    await add("deworming", new Date(2026, 6, 1, 12), { product: "全能狗 S" });
    await act(async () => root.render(<Probe month={10} />));
    await vi.waitFor(() => expect(host.textContent).toBe("0|dewormed"));
  });

  it("is undefined without a pet or a range", async () => {
    function Empty() {
      const data = useReport(undefined, null);
      return <span>{data === undefined ? "none" : "data"}</span>;
    }
    await act(async () => root.render(<Empty />));
    expect(host.textContent).toBe("none");
  });

  it("falls back to 30 days for a stored value that is not 90", async () => {
    await settingsRepo.set(SETTING_KEYS.reportDefaultRangeDays, 45);
    await act(async () => root.render(<DaysProbe />));
    await vi.waitFor(() => expect(host.textContent).toBe("30"));
    await act(async () => settingsRepo.set(SETTING_KEYS.reportDefaultRangeDays, 90));
    await vi.waitFor(() => expect(host.textContent).toBe("90"));
  });
});
