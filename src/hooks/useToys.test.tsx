import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { petRepo } from "@/data/repos/petRepo";
import { toyRepo } from "@/data/repos/toyRepo";
import { useToys } from "@/hooks/useToys";

function Probe() {
  const { views, loading } = useToys();
  if (loading) return <span>loading</span>;
  return <span>{views.map((v) => `${v.toy.name}:${v.group}:${v.status ? v.status.daysUntilDue : "null"}`).join("|")}</span>;
}

describe("useToys", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await Promise.all([db.toys.clear(), db.pets.clear()]);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("orders unarchived first, favorites first, then by creation; groups by pet, shared and other; follows writes", async () => {
    const dog = await petRepo.create({ name: "小黑", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const gone = await petRepo.create({ name: "舊", species: "cat", sex: "unknown", chipHistory: [], anniversaries: [] });
    await petRepo.archive(gone.id);
    const tick = () => new Promise((r) => setTimeout(r, 2));
    const plain = await toyRepo.add({ name: "普通", category: "ball", petId: dog.id, favorite: false, cleanings: [] });
    await tick();
    await toyRepo.add({ name: "最愛", category: "rope", petId: dog.id, favorite: true, cleanings: [] });
    await tick();
    await toyRepo.add({ name: "共用", category: "plush", petId: null, favorite: false, cleanings: [] });
    await tick();
    await toyRepo.add({ name: "其他", category: "other", petId: gone.id, favorite: false, cleanings: [] });
    await tick();
    const archived = await toyRepo.add({ name: "封存", category: "chew", petId: dog.id, favorite: true, cleanings: [], archivedAt: "2026-10-01T00:00:00.000Z" });
    await act(async () => root.render(<Probe />));
    await vi.waitFor(() => expect(host.textContent).toBe(`最愛:${dog.id}:null|普通:${dog.id}:null|共用:shared:null|其他:other:null|封存:${dog.id}:null`));

    await toyRepo.update(plain.id, { cleaningIntervalDays: 1 });
    await vi.waitFor(() => expect(host.textContent).toContain("普通:" + dog.id + ":1"));
    await toyRepo.update(archived.id, { archivedAt: undefined });
    await vi.waitFor(() => expect(host.textContent?.startsWith("最愛:")).toBe(true));
    await vi.waitFor(() => expect(host.textContent?.indexOf("封存:")).toBeLessThan(host.textContent!.indexOf("普通:")));
  });
});
