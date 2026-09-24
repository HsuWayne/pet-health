import { describe, expect, it } from "vitest";
import { referencedPhotoIds } from "@/domain/photoRefs";
import type { Pet, PetRecord } from "@/data/types";

describe("referencedPhotoIds", () => {
  it("returns only live references: pet avatars and active record photos", () => {
    const now = new Date().toISOString();
    const pets: Pet[] = [
      { id: "p1", name: "Pet1", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], photoId: "a", createdAt: now, updatedAt: now, dirty: 0 },
      { id: "p2", name: "Pet2", species: "cat", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: now, updatedAt: now, dirty: 0 },
    ];
    const records: PetRecord[] = [
      {
        id: "r1",
        petId: "p1",
        type: "water",
        occurredAt: "2026-09-17T00:00:00.000Z",
        photoIds: ["b"],
        payload: { amountMl: 1 },
        source: "manual",
        createdAt: "2026-09-17T00:00:00.000Z",
        updatedAt: "2026-09-17T00:00:00.000Z",
        dirty: 0,
      },
      {
        id: "r2",
        petId: "p1",
        type: "water",
        occurredAt: "2026-09-16T00:00:00.000Z",
        photoIds: ["c"],
        payload: { amountMl: 2 },
        source: "manual",
        createdAt: "2026-09-16T00:00:00.000Z",
        updatedAt: "2026-09-16T00:00:00.000Z",
        dirty: 0,
        deletedAt: "2026-09-17T00:00:00.000Z",
      },
    ];

    const result = referencedPhotoIds(pets, records);

    expect(result).toEqual(new Set(["a", "b"]));
  });
});
