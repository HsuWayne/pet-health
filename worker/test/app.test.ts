import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { createTestEnv, type TestEnv } from "./harness";

describe("app skeleton", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv();
  });
  afterAll(() => t.dispose());

  it("answers /api/health and can query D1", async () => {
    const res = await t.app.request("/api/health", {}, t.env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const row = await t.db.prepare("SELECT count(*) AS n FROM users").first<{ n: number }>();
    expect(row?.n).toBe(0);
    const passkeys = await t.db.prepare("SELECT count(*) AS n FROM passkeys").first<{ n: number }>();
    expect(passkeys?.n).toBe(0);
    const challenges = await t.db.prepare("SELECT count(*) AS n FROM webauthn_challenges").first<{ n: number }>();
    expect(challenges?.n).toBe(0);
  });

  it("provides the rate limit binding and an open household policy by default", async () => {
    expect(await t.env.AUTH_LIMITER.limit({ key: "harness" })).toEqual({ success: true });
    expect(t.env.ADMIN_EMAILS).toBe("*");
  });

  it("applies every migration in order", async () => {
    const row = await t.db.prepare("SELECT count(*) AS n FROM photos").first<{ n: number }>();
    expect(row?.n).toBe(0);
  });

  it("keeps the stateless /ics?d= echo", async () => {
    const d = Buffer.from("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n").toString("base64url");
    const res = await t.app.request(`/ics?d=${d}`, {}, t.env);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/calendar");
    expect(await res.text()).toContain("BEGIN:VCALENDAR");
  });

  it("returns JSON 404 under /api and falls through to assets elsewhere", async () => {
    expect((await t.app.request("/api/nope", {}, t.env)).status).toBe(404);
    expect(await (await t.app.request("/anything", {}, t.env)).text()).toBe("asset");
  });

  it("answers an unexpected error with a bare internal code", async () => {
    const app = createApp();
    app.get("/api/boom", () => {
      throw new Error("secret detail");
    });
    const res = await app.request("/api/boom", {}, t.env);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internal" });
  });
});
