import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AccountInfo, PasskeyInfo } from "../../src/domain/sync/types";
import { CHALLENGE_COOKIE, SIGN_IN_CHALLENGE_MAX, sweepChallenges } from "../auth/passkey";
import { cookieFrom, createTestEnv, seedUser, sessionCookieFrom, signedInHeaders, type TestEnv } from "./harness";
import { createSoftAuthenticator, type SoftAuthenticator } from "./softAuthenticator";

const RP = { rpId: "localhost", origin: "http://localhost:5173" };

describe("passkey sign-in", () => {
  let t: TestEnv;
  let amy: { Cookie: string };
  let amyKey: SoftAuthenticator;
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "amy", name: "Amy" });
    amy = await signedInHeaders(t.db, "amy");
    amyKey = await createSoftAuthenticator(RP);
    const opt = await post("/api/passkeys/register/options", amy);
    const res = await post("/api/passkeys/register/verify", { Cookie: `${amy.Cookie}; ${CHALLENGE_COOKIE}=${cookieFrom(opt, CHALLENGE_COOKIE)}` }, JSON.stringify(await amyKey.register(await opt.json())));
    expect(res.status).toBe(201);
  });
  afterAll(() => t.dispose());

  function post(path: string, headers: Record<string, string>, body?: string) {
    return t.app.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body }, t.env);
  }
  async function begin() {
    const res = await post("/api/auth/passkey/options", {});
    expect(res.status).toBe(200);
    return { options: (await res.json()) as PublicKeyCredentialRequestOptionsJSON, challenge: `${CHALLENGE_COOKIE}=${cookieFrom(res, CHALLENGE_COOKIE)}` };
  }
  const verify = (challenge: string | undefined, body: string) => post("/api/auth/passkey/verify", challenge ? { Cookie: challenge } : {}, body);
  async function signIn(key: SoftAuthenticator, counter = 0) {
    const { options, challenge } = await begin();
    return verify(challenge, JSON.stringify(await key.authenticate(options, counter)));
  }
  const sessions = async () => (await t.db.prepare("SELECT count(*) AS n FROM sessions WHERE user_id = 'amy'").first<{ n: number }>())!.n;
  async function expectFailed(res: Response) {
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "passkey_failed" });
  }

  it("offers a usernameless sign-in for this host without a session", async () => {
    const { options } = await begin();
    expect(options.rpId).toBe("localhost");
    expect(options.allowCredentials ?? []).toEqual([]);
    expect(options.userVerification).toBe("preferred");
  });

  it("signs the passkey's owner in and returns the account", async () => {
    const before = await sessions();
    const res = await signIn(amyKey);
    expect(res.status).toBe(200);
    const info = (await res.json()) as AccountInfo;
    expect(info).toMatchObject({ user: { id: "amy", displayName: "Amy" }, household: null });
    expect(await sessions()).toBe(before + 1);
    const me = await t.app.request("/api/me", { headers: { Cookie: `session=${sessionCookieFrom(res)}` } }, t.env);
    expect(me.status).toBe(200);
    expect(((await me.json()) as AccountInfo).user.id).toBe("amy");
  });

  it("records the counter and the time of use", async () => {
    expect((await signIn(amyKey, 5)).status).toBe(200);
    const row = await t.db.prepare("SELECT counter, last_used_at FROM passkeys WHERE credential_id = ?").bind(amyKey.id).first<{ counter: number; last_used_at: string }>();
    expect(row!.counter).toBe(5);
    expect(row!.last_used_at).toMatch(/^\d{4}-/);
    const list = (await (await t.app.request("/api/passkeys", { headers: amy }, t.env)).json()) as PasskeyInfo[];
    expect(list[0].lastUsedAt).toBe(row!.last_used_at);
  });

  it("rejects a counter that went backwards", async () => {
    const before = await sessions();
    await expectFailed(await signIn(amyKey, 3));
    expect(await sessions()).toBe(before);
  });

  it("a challenge works once", async () => {
    const { options, challenge } = await begin();
    const body = JSON.stringify(await amyKey.authenticate(options, 6));
    expect((await verify(challenge, body)).status).toBe(200);
    await expectFailed(await verify(challenge, body));
  });

  it("rejects an expired challenge", async () => {
    const { options, challenge } = await begin();
    await t.db.prepare("UPDATE webauthn_challenges SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    await expectFailed(await verify(challenge, JSON.stringify(await amyKey.authenticate(options, 7))));
  });

  it("does not accept a registration challenge for a sign-in", async () => {
    const opt = await post("/api/passkeys/register/options", amy);
    const options = (await opt.json()) as { challenge: string };
    const res = await verify(`${CHALLENGE_COOKIE}=${cookieFrom(opt, CHALLENGE_COOKIE)}`, JSON.stringify(await amyKey.authenticate({ challenge: options.challenge }, 8)));
    await expectFailed(res);
  });

  it("rejects a credential the server does not know", async () => {
    await expectFailed(await signIn(await createSoftAuthenticator(RP)));
  });

  it("rejects an assertion made for another origin", async () => {
    const stolen = await createSoftAuthenticator({ rpId: "localhost", origin: "https://evil.example" });
    // Same credential id as a registered one would need the private key; a foreign key under amy's id must fail too.
    const { options, challenge } = await begin();
    const forged = { ...(await stolen.authenticate(options, 9)), id: amyKey.id, rawId: amyKey.id };
    await expectFailed(await verify(challenge, JSON.stringify(forged)));
  });

  it("answers 400, never 500, for a missing cookie or a body that is not an assertion", async () => {
    const first = await begin();
    await expectFailed(await verify(undefined, JSON.stringify(await amyKey.authenticate(first.options, 10))));
    for (const body of ["{}", "not json", "null", '{"id":42}', JSON.stringify({ id: amyKey.id, response: {} })]) {
      const { challenge } = await begin();
      await expectFailed(await verify(challenge, body));
    }
  });

  it("rejects an assertion signed for another relying party", async () => {
    const { options, challenge } = await begin();
    await expectFailed(await verify(challenge, JSON.stringify(await amyKey.authenticate(options, 20, "evil.example"))));
    // The same counter passes for the right RP, so the RP ID was the only thing wrong.
    expect((await signIn(amyKey, 20)).status).toBe(200);
  });

  it("signs in a household member with a passkey whose counter stays at zero", async () => {
    await seedUser(t.db, { id: "bo", name: "Bo" });
    const bo = await signedInHeaders(t.db, "bo");
    expect((await post("/api/households", bo, JSON.stringify({ name: "Bo 家" }))).status).toBe(201);
    const boKey = await createSoftAuthenticator(RP);
    const opt = await post("/api/passkeys/register/options", bo);
    const reg = await post("/api/passkeys/register/verify", { Cookie: `${bo.Cookie}; ${CHALLENGE_COOKIE}=${cookieFrom(opt, CHALLENGE_COOKIE)}` }, JSON.stringify(await boKey.register(await opt.json())));
    expect(reg.status).toBe(201);

    const res = await signIn(boKey); // counter 0, like a synced passkey
    expect(res.status).toBe(200);
    const info = (await res.json()) as AccountInfo;
    expect(info.user.id).toBe("bo");
    expect(info.household).toMatchObject({ name: "Bo 家" });
    const row = await t.db.prepare("SELECT counter, last_used_at FROM passkeys WHERE credential_id = ?").bind(boKey.id).first<{ counter: number; last_used_at: string | null }>();
    expect(row!.counter).toBe(0);
    expect(row!.last_used_at).toMatch(/^\d{4}-/);
  });

  it("a deleted passkey no longer signs in", async () => {
    expect((await t.app.request(`/api/passkeys/${amyKey.id}`, { method: "DELETE", headers: amy }, t.env)).status).toBe(204);
    await expectFailed(await signIn(amyKey, 11));
  });

  it("stops handing out sign-in challenges once the live ones reach the cap", async () => {
    await t.db.prepare("DELETE FROM webauthn_challenges").run();
    const row = (id: string, userId: string | null, expiresAt: string) =>
      t.db.prepare("INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES (?, 'c', ?, ?)").bind(id, userId, expiresAt);
    await t.db.batch([
      ...Array.from({ length: SIGN_IN_CHALLENGE_MAX - 1 }, (_, i) => row(`live-${i}`, null, "2999-01-01T00:00:00.000Z")),
      row("expired", null, "2000-01-01T00:00:00.000Z"), // expired rows do not hold a slot
      row("registration", "amy", "2999-01-01T00:00:00.000Z"), // neither do registration challenges
    ]);
    const rows = async () => (await t.db.prepare("SELECT count(*) AS n FROM webauthn_challenges").first<{ n: number }>())!.n;

    await begin(); // takes the last free slot
    const full = await rows();
    expect(full).toBe(SIGN_IN_CHALLENGE_MAX + 2);

    const res = await post("/api/auth/passkey/options", {});
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "rate_limited" });
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await rows()).toBe(full);

    // A signed-in user can still register while sign-in is capped.
    expect((await post("/api/passkeys/register/options", amy)).status).toBe(200);

    await t.db.prepare("DELETE FROM webauthn_challenges").run();
  });

  it("sweepChallenges removes only expired rows", async () => {
    await t.db.prepare("DELETE FROM webauthn_challenges").run();
    await t.db.batch([
      t.db.prepare("INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES ('old', 'c', NULL, '2026-10-01T00:00:00.000Z')"),
      t.db.prepare("INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES ('live', 'c', 'amy', '2026-10-01T00:10:00.000Z')"),
    ]);
    expect(await sweepChallenges(t.db, new Date("2026-10-01T00:05:00.000Z"))).toBe(1);
    const { results } = await t.db.prepare("SELECT id FROM webauthn_challenges").all<{ id: string }>();
    expect(results).toEqual([{ id: "live" }]);
  });
});
