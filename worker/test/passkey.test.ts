import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PasskeyInfo } from "../../src/domain/sync/types";
import { CHALLENGE_COOKIE } from "../auth/passkey";
import { cookieFrom, createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";
import { createSoftAuthenticator, type SoftAuthenticator } from "./softAuthenticator";

const RP = { rpId: "localhost", origin: "http://localhost:5173" };
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15";

describe("passkey registration and management", () => {
  let t: TestEnv;
  let amy: { Cookie: string };
  let bob: { Cookie: string };
  let amyKey: SoftAuthenticator;
  beforeAll(async () => {
    t = await createTestEnv();
    for (const id of ["amy", "bob", "carl"]) await seedUser(t.db, { id });
    amy = await signedInHeaders(t.db, "amy");
    bob = await signedInHeaders(t.db, "bob");
    amyKey = await createSoftAuthenticator(RP);
  });
  afterAll(() => t.dispose());

  const post = (path: string, headers: Record<string, string>, body?: string) =>
    t.app.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body }, t.env);

  /** Asks for options as `who`, returns them with the challenge cookie the browser would hold. */
  async function begin(who: { Cookie: string }) {
    const res = await post("/api/passkeys/register/options", who);
    expect(res.status).toBe(200);
    return { options: (await res.json()) as PublicKeyCredentialCreationOptionsJSON, challenge: `${CHALLENGE_COOKIE}=${cookieFrom(res, CHALLENGE_COOKIE)}` };
  }
  const verify = (who: { Cookie: string }, challenge: string | undefined, body: string, ua = IPHONE) =>
    post("/api/passkeys/register/verify", { Cookie: challenge ? `${who.Cookie}; ${challenge}` : who.Cookie, "User-Agent": ua }, body);
  async function register(who: { Cookie: string }, key: SoftAuthenticator) {
    const { options, challenge } = await begin(who);
    return verify(who, challenge, JSON.stringify(await key.register(options)));
  }
  const list = async (who: { Cookie: string }) => (await (await t.app.request("/api/passkeys", { headers: who }, t.env)).json()) as PasskeyInfo[];
  const rows = async (userId: string) => (await t.db.prepare("SELECT count(*) AS n FROM passkeys WHERE user_id = ?").bind(userId).first<{ n: number }>())!.n;

  it("needs a session on every route", async () => {
    expect((await post("/api/passkeys/register/options", {})).status).toBe(401);
    expect((await post("/api/passkeys/register/verify", {}, "{}")).status).toBe(401);
    expect((await t.app.request("/api/passkeys", {}, t.env)).status).toBe(401);
    expect((await t.app.request("/api/passkeys/x", { method: "DELETE" }, t.env)).status).toBe(401);
  });

  it("asks for a discoverable credential bound to this origin's host and the user's id", async () => {
    const { options } = await begin(amy);
    expect(options.rp).toEqual({ name: "寵物健康記錄", id: "localhost" });
    expect(options.user.name).toBe("amy@example.com");
    expect(Buffer.from(options.user.id, "base64url").toString()).toBe("amy");
    expect(options.authenticatorSelection).toMatchObject({ residentKey: "required", userVerification: "preferred" });
    expect(options.attestation).toBe("none");
  });

  it("registers a passkey, labels it from the user agent and lists it", async () => {
    const res = await register(amy, amyKey);
    expect(res.status).toBe(201);
    const created = (await res.json()) as PasskeyInfo;
    expect(created).toMatchObject({ id: amyKey.id, label: "iPhone" });
    expect(created.createdAt).toMatch(/^\d{4}-/);
    expect(res.headers.get("set-cookie")).toMatch(/wa_challenge=;.*Max-Age=0/);
    const row = await t.db.prepare("SELECT user_id, counter, transports, last_used_at FROM passkeys WHERE credential_id = ?").bind(amyKey.id).first();
    expect(row).toEqual({ user_id: "amy", counter: 0, transports: '["internal"]', last_used_at: null });
    expect(await list(amy)).toEqual([{ id: amyKey.id, label: "iPhone", createdAt: created.createdAt }]);
    expect(await list(bob)).toEqual([]);
  });

  it("lists the user's existing passkeys as excluded on the next registration", async () => {
    const { options } = await begin(amy);
    expect(options.excludeCredentials).toEqual([expect.objectContaining({ id: amyKey.id })]);
  });

  it("a challenge works once", async () => {
    const key = await createSoftAuthenticator(RP);
    const { options, challenge } = await begin(bob);
    const body = JSON.stringify(await key.register(options));
    expect((await verify(bob, challenge, body)).status).toBe(201);
    const replay = await verify(bob, challenge, body);
    expect(replay.status).toBe(400);
    expect(await replay.json()).toEqual({ error: "passkey_failed" });
    expect(await rows("bob")).toBe(1);
  });

  it("rejects an expired challenge", async () => {
    const key = await createSoftAuthenticator(RP);
    const { options, challenge } = await begin(bob);
    await t.db.prepare("UPDATE webauthn_challenges SET expires_at = '2000-01-01T00:00:00.000Z' WHERE user_id = 'bob'").run();
    expect((await verify(bob, challenge, JSON.stringify(await key.register(options)))).status).toBe(400);
    expect(await rows("bob")).toBe(1);
  });

  it("rejects a challenge issued to another user", async () => {
    const key = await createSoftAuthenticator(RP);
    const { options, challenge } = await begin(bob);
    expect((await verify(amy, challenge, JSON.stringify(await key.register(options)))).status).toBe(400);
    expect(await rows("amy")).toBe(1);
  });

  it("rejects a response made for another origin or another relying party", async () => {
    for (const wrong of [{ rpId: "localhost", origin: "https://evil.example" }, { rpId: "evil.example", origin: "http://localhost:5173" }]) {
      const key = await createSoftAuthenticator(wrong);
      const { options, challenge } = await begin(bob);
      const res = await verify(bob, challenge, JSON.stringify(await key.register(options)));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "passkey_failed" });
    }
    expect(await rows("bob")).toBe(1);
  });

  it("answers 400, never 500, for a missing cookie or a body that is not a registration", async () => {
    const key = await createSoftAuthenticator(RP);
    const first = await begin(bob);
    expect((await verify(bob, undefined, JSON.stringify(await key.register(first.options)))).status).toBe(400);
    for (const body of ["{}", "not json", "null", '{"id":1,"response":{}}']) {
      const { challenge } = await begin(bob);
      const res = await verify(bob, challenge, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "passkey_failed" });
    }
    expect(await rows("bob")).toBe(1);
  });

  it("answers 400 when the same credential is registered a second time", async () => {
    const res = await register(amy, amyKey);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "passkey_failed" });
    expect(await rows("amy")).toBe(1);
  });

  it("stops at ten passkeys per user, at the options step and again at the insert", async () => {
    const carl = await signedInHeaders(t.db, "carl");
    const seed = (n: number) => t.db.prepare("INSERT INTO passkeys (credential_id, user_id, public_key, counter, label, created_at) VALUES (?, 'carl', 'k', 0, 'Mac', '2026-10-01T00:00:00.000Z')").bind(`carl-${n}`).run();
    for (let n = 0; n < 9; n++) await seed(n);
    const key = await createSoftAuthenticator(RP);
    const { options, challenge } = await begin(carl);
    await seed(9); // a second device finished registering in between
    const late = await verify(carl, challenge, JSON.stringify(await key.register(options)));
    expect(late.status).toBe(409);
    expect(await late.json()).toEqual({ error: "passkey_limit" });
    const res = await post("/api/passkeys/register/options", carl);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "passkey_limit" });
    expect(await rows("carl")).toBe(10);
  });

  it("deletes only the caller's own passkey", async () => {
    const del = (who: { Cookie: string }, id: string) => t.app.request(`/api/passkeys/${id}`, { method: "DELETE", headers: who }, t.env);
    const other = await del(bob, amyKey.id);
    expect(other.status).toBe(404);
    expect(await other.json()).toEqual({ error: "not_found" });
    expect((await del(amy, "no-such-id")).status).toBe(404);
    expect(await rows("amy")).toBe(1);
    expect((await del(amy, amyKey.id)).status).toBe(204);
    expect(await list(amy)).toEqual([]);
  });
});
