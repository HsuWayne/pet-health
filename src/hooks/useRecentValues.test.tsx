import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { petRepo } from "@/data/repos/petRepo";
import { recordRepo } from "@/data/repos/recordRepo";
import { useRecentValues } from "@/hooks/useRecentValues";

function Probe({ type, field, petId }: { type: string; field: string; petId?: string }) {
  const values = useRecentValues(type, field, petId);
  return <span>{values.join("|")}</span>;
}

const add = (petId: string, type: string, day: number, payload: Record<string, unknown>) =>
  recordRepo.add({ petId, type, occurredAt: new Date(2026, 9, day, 12).toISOString(), photoIds: [], payload, source: "manual" });

describe("useRecentValues", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await db.records.clear();
    await db.pets.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("lists one pet's values newest first and follows later writes", async () => {
    await add("p1", "medication", 1, { name: "Apoquel" });
    await add("p1", "medication", 2, { name: "Cytopoint" });
    await add("p2", "medication", 3, { name: "貓用藥" });
    await act(async () => root.render(<Probe type="medication" field="name" petId="p1" />));
    await vi.waitFor(() => expect(host.textContent).toBe("Cytopoint|Apoquel"));

    const added = await add("p1", "medication", 4, { name: "Atopica" });
    await vi.waitFor(() => expect(host.textContent).toBe("Atopica|Cytopoint|Apoquel"));
    await recordRepo.softDelete(added.id);
    await vi.waitFor(() => expect(host.textContent).toBe("Cytopoint|Apoquel"));
  });

  it("spans every active pet when no pet is given", async () => {
    const dog = await petRepo.create({ name: "小黑", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const cat = await petRepo.create({ name: "咪咪", species: "cat", sex: "unknown", chipHistory: [], anniversaries: [] });
    await add(dog.id, "vet_visit", 1, { clinic: "幸福動物醫院", reason: "回診" });
    await add(cat.id, "vet_visit", 2, { clinic: "大安動物醫院", reason: "回診" });
    await act(async () => root.render(<Probe type="vet_visit" field="clinic" />));
    await vi.waitFor(() => expect(host.textContent).toBe("大安動物醫院|幸福動物醫院"));
  });
});
