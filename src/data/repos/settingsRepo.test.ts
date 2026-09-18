import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { settingsRepo } from "@/data/repos/settingsRepo";

describe("settingsRepo", () => {
  beforeEach(async () => {
    await db.settings.clear();
  });

  it("returns fallback when key is missing", async () => {
    expect(await settingsRepo.get("nope", "fallback")).toBe("fallback");
  });

  it("stores and reads a value", async () => {
    await settingsRepo.set("currentPetId", "pet-1");
    expect(await settingsRepo.get("currentPetId", null)).toBe("pet-1");
  });

  it("overwrites on repeated set", async () => {
    await settingsRepo.set("k", 1);
    await settingsRepo.set("k", 2);
    expect(await settingsRepo.get("k", 0)).toBe(2);
    expect(await db.settings.count()).toBe(1);
  });

  it("removes a key", async () => {
    await settingsRepo.set("k", 1);
    await settingsRepo.remove("k");
    expect(await settingsRepo.get("k", "gone")).toBe("gone");
  });
});
