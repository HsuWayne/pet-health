import { describe, expect, it } from "vitest";
import { BREEDS, searchBreeds } from "@/domain/breeds";

describe("breeds", () => {
  it("ships a reasonable list per species with mixed breed present", () => {
    expect(BREEDS.dog.length).toBeGreaterThanOrEqual(40);
    expect(BREEDS.cat.length).toBeGreaterThanOrEqual(25);
    expect(BREEDS.dog.some((b) => b.zh === "米克斯")).toBe(true);
    expect(BREEDS.cat.some((b) => b.zh === "米克斯")).toBe(true);
    for (const list of Object.values(BREEDS)) expect(new Set(list.map((b) => b.zh)).size).toBe(list.length);
  });

  it("matches Chinese or English, case-insensitively, keeping list order", () => {
    expect(searchBreeds("dog", "柴")[0]).toEqual({ zh: "柴犬", en: "Shiba Inu" });
    expect(searchBreeds("dog", "shiba")[0]?.zh).toBe("柴犬");
    expect(searchBreeds("dog", "  POODLE ")[0]?.zh).toBe("貴賓犬");
    expect(searchBreeds("cat", "布偶")[0]?.en).toBe("Ragdoll");
    expect(searchBreeds("dog", "zzzz")).toEqual([]);
  });

  it("returns the first N when the query is empty and respects the limit", () => {
    expect(searchBreeds("dog", "")).toEqual(BREEDS.dog.slice(0, 8));
    expect(searchBreeds("cat", "", 3)).toHaveLength(3);
  });
});
