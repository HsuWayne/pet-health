import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const JSON_H = { "content-type": "application/json" };
const t1 = "2026-09-24T10:00:00.000Z";

function pet(id: string, name: string, extra: Record<string, unknown> = {}) {
  return { table: "pets", id, updatedAt: t1, data: { id, name, species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: t1, updatedAt: t1, ...extra } };
}
function schedule(id: string, petId: string, title: string, extra: Record<string, unknown> = {}) {
  return {
    table: "schedules",
    id,
    updatedAt: t1,
    data: { id, petId, recordType: "medication", title, rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 10, active: true, startDate: "2026-09-01", createdAt: t1, updatedAt: t1, ...extra },
  };
}

describe("GET /ics/:token", () => {
  let t: TestEnv;
  let token: string;
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "amy" });
    const amy = await signedInHeaders(t.db, "amy");
    const created = (await (await t.app.request("/api/households", { method: "POST", headers: { ...amy, ...JSON_H }, body: JSON.stringify({ name: "A" }) }, t.env)).json()) as { household: { icsToken: string } };
    token = created.household.icsToken;
    const rows = [
      pet("p1", "小黑", { birthday: "2020-05-01" }),
      pet("p2", "咪咪"),
      pet("p3", "退休", { archivedAt: t1 }),
      schedule("s1", "p1", "心絲蟲"),
      schedule("s2", "p2", "梳毛"),
      schedule("s3", "p1", "停用", { active: false }),
      schedule("s4", "p3", "封存寵物的"),
      { ...schedule("s5", "p1", "刪掉的"), deletedAt: t1 },
    ];
    await t.app.request("/api/sync/push", { method: "POST", headers: { ...amy, ...JSON_H }, body: JSON.stringify({ rows }) }, t.env);
  });
  afterAll(() => t.dispose());

  it("serves the household calendar for a valid token", async () => {
    const res = await t.app.request(`/ics/${token}`, {}, t.env);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/calendar");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const ics = await res.text();
    expect(ics).toContain("X-WR-CALNAME:寵物健康記錄");
    expect(ics).toContain("SUMMARY:小黑:心絲蟲");
    expect(ics).toContain("SUMMARY:咪咪:梳毛");
    expect(ics).toContain("SUMMARY:小黑:生日");
    for (const absent of ["停用", "封存寵物的", "刪掉的"]) expect(ics).not.toContain(absent);
  });

  it("filters to one pet with ?pet=", async () => {
    const ics = await (await t.app.request(`/ics/${token}?pet=p2`, {}, t.env)).text();
    expect(ics).toContain("X-WR-CALNAME:咪咪 提醒");
    expect(ics).toContain("咪咪:梳毛");
    expect(ics).not.toContain("小黑");
  });

  it("404s for an unknown token and for the old token after a reset", async () => {
    expect((await t.app.request("/ics/nope", {}, t.env)).status).toBe(404);
    await t.db.prepare("UPDATE households SET ics_token = 'fresh-token'").run();
    expect((await t.app.request(`/ics/${token}`, {}, t.env)).status).toBe(404);
    expect((await t.app.request("/ics/fresh-token", {}, t.env)).status).toBe(200);
  });
});
