import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { kvPhotoStore, photoKey } from "../photos/store";
import { createTestEnv, type TestEnv } from "./harness";

describe("photo store", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv();
  });
  afterAll(() => t.dispose());

  it("builds the key from household and photo id", () => {
    expect(photoKey("h1", "p1")).toBe("photo/h1/p1");
  });

  it("round-trips bytes through KV and deletes them", async () => {
    const store = kvPhotoStore(t.env.PHOTOS);
    const key = photoKey("h1", "p1");
    expect(await store.get(key)).toBeNull();
    await store.put(key, new Uint8Array([1, 2, 3]).buffer);
    expect(new Uint8Array((await store.get(key))!)).toEqual(new Uint8Array([1, 2, 3]));
    await store.delete(key);
    expect(await store.get(key)).toBeNull();
  });
});
