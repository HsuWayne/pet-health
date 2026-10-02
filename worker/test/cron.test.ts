import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runDailySweeps } from "../cron";
import { photoKey } from "../photos/store";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const NOW = new Date("2026-09-30T19:17:00.000Z");
const OLD = "2026-09-28T00:00:00.000Z"; // more than 24 h before NOW

describe("runDailySweeps", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv();
  });
  afterAll(() => t.dispose());

  it("runs the photo sweep and the challenge sweep", async () => {
    await seedUser(t.db, { id: "amy" });
    const amy = await signedInHeaders(t.db, "amy");
    await t.app.request("/api/households", { method: "POST", headers: { ...amy, "content-type": "application/json" }, body: JSON.stringify({ name: "amy" }) }, t.env);
    const hid = (await t.db.prepare("SELECT household_id FROM users WHERE id = 'amy'").first<{ household_id: string }>())!.household_id;
    await t.db.prepare("INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at) VALUES (?, 'orphan', 1, 1, 1, ?, ?)").bind(hid, OLD, OLD).run();
    await t.env.PHOTOS.put(photoKey(hid, "orphan"), new Uint8Array([1]).buffer);
    await t.db.batch([
      t.db.prepare("INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES ('old', 'c', NULL, '2026-09-30T19:00:00.000Z')"),
      t.db.prepare("INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES ('live', 'c', NULL, '2026-09-30T19:20:00.000Z')"),
    ]);

    await runDailySweeps(t.env, NOW);

    const photo = await t.db.prepare("SELECT deleted_at FROM photos WHERE household_id = ? AND id = 'orphan'").bind(hid).first<{ deleted_at: string | null }>();
    expect(photo!.deleted_at).toBe(NOW.toISOString());
    const { results } = await t.db.prepare("SELECT id FROM webauthn_challenges").all<{ id: string }>();
    expect(results).toEqual([{ id: "live" }]);
  });

  it("logs a sweep that fails and still finishes the other one", async () => {
    await t.db.prepare("INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES ('old-2', 'c', NULL, '2026-09-30T19:00:00.000Z')").run();
    const down = new Error("photo sweep down");
    // Every statement of the photo sweep names the photos table; the challenge sweep never does.
    const DB = {
      prepare: (sql: string) => {
        if (sql.includes("photos")) throw down;
        return t.db.prepare(sql);
      },
    } as unknown as D1Database;
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await runDailySweeps({ ...t.env, DB }, NOW);

    expect(logged).toHaveBeenCalledWith("daily sweep failed:", down);
    logged.mockRestore();
    const { results } = await t.db.prepare("SELECT id FROM webauthn_challenges").all<{ id: string }>();
    expect(results).toEqual([{ id: "live" }]);
  });
});
