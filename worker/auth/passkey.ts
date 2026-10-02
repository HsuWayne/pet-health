import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { deviceLabel } from "../../src/domain/sync/deviceLabel";
import { PASSKEY_MAX, type PasskeyInfo } from "../../src/domain/sync/types";
import type { AppEnv } from "../env";
import { nowIso, randomToken } from "../lib/ids";
import { createSession, loadAccount, requireSession, setSessionCookie } from "./session";

export const CHALLENGE_COOKIE = "wa_challenge";
export const CHALLENGE_TTL_MS = 5 * 60 * 1000;
/** Live sign-in challenges across all callers; the route is public, so this bounds the D1 rows a signed-out caller can write. */
export const SIGN_IN_CHALLENGE_MAX = 50;
const RP_NAME = "寵物健康記錄";

/** The RP ID is the app's host: passkeys stop working if the app moves to another domain. */
function rpId(c: Context<AppEnv>): string {
  return new URL(c.env.APP_ORIGIN).hostname;
}

function secure(c: Context<AppEnv>): boolean {
  return c.env.APP_ORIGIN.startsWith("https://");
}

/** `userId` is the registering user, or null for a sign-in. The cookie carries only the row id. */
async function saveChallenge(c: Context<AppEnv>, challenge: string, userId: string | null): Promise<void> {
  const id = randomToken();
  await c.env.DB.prepare("INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES (?, ?, ?, ?)")
    .bind(id, challenge, userId, new Date(Date.now() + CHALLENGE_TTL_MS).toISOString())
    .run();
  setCookie(c, CHALLENGE_COOKIE, id, { httpOnly: true, secure: secure(c), sameSite: "Lax", path: "/api", maxAge: CHALLENGE_TTL_MS / 1000 });
}

/** Single use: the row is deleted before anything is verified. Null when missing, expired or issued for someone else. */
async function takeChallenge(c: Context<AppEnv>, userId: string | null): Promise<string | null> {
  const id = getCookie(c, CHALLENGE_COOKIE);
  deleteCookie(c, CHALLENGE_COOKIE, { path: "/api", secure: secure(c) });
  if (!id) return null;
  const row = await c.env.DB.prepare("DELETE FROM webauthn_challenges WHERE id = ? RETURNING challenge, user_id, expires_at")
    .bind(id)
    .first<{ challenge: string; user_id: string | null; expires_at: string }>();
  if (!row || row.expires_at < nowIso() || row.user_id !== userId) return null;
  return row.challenge;
}

/** One answer for every verification failure; the reason only goes to the log. */
function failed(c: Context<AppEnv>, reason?: unknown): Response {
  if (reason) console.error(reason);
  return c.json({ error: "passkey_failed" }, 400);
}

function transportsOf(raw: string | null): AuthenticatorTransport[] | undefined {
  return raw ? (JSON.parse(raw) as AuthenticatorTransport[]) : undefined;
}

/** Mounted at /api/passkeys: registering and managing the signed-in user's passkeys. */
export const passkeyRoutes = new Hono<AppEnv>();
passkeyRoutes.use("*", requireSession);

passkeyRoutes.post("/register/options", async (c) => {
  const user = c.get("user");
  const { results } = await c.env.DB.prepare("SELECT credential_id, transports FROM passkeys WHERE user_id = ?")
    .bind(user.id)
    .all<{ credential_id: string; transports: string | null }>();
  if (results.length >= PASSKEY_MAX) return c.json({ error: "passkey_limit" }, 409);
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rpId(c),
    userName: user.email,
    userDisplayName: user.displayName,
    // The user handle a sign-in hands back; users.id is random and carries no personal data.
    userID: new Uint8Array(new TextEncoder().encode(user.id)),
    attestationType: "none",
    excludeCredentials: results.map((r) => ({ id: r.credential_id, transports: transportsOf(r.transports) })),
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
  });
  await saveChallenge(c, options.challenge, user.id);
  return c.json(options);
});

passkeyRoutes.post("/register/verify", async (c) => {
  const user = c.get("user");
  const response = (await c.req.json().catch(() => null)) as RegistrationResponseJSON | null;
  const expectedChallenge = await takeChallenge(c, user.id);
  if (!response || !expectedChallenge) return failed(c);
  const now = nowIso();
  const label = deviceLabel(c.req.header("User-Agent"));
  let id: string;
  let inserted: number;
  try {
    const result = await verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: c.env.APP_ORIGIN, expectedRPID: rpId(c), requireUserVerification: false });
    if (!result.verified || !result.registrationInfo) return failed(c);
    const cred = result.registrationInfo.credential;
    id = cred.id;
    // The count guard lives in the statement: two devices finishing at once cannot both take the last slot.
    const res = await c.env.DB.prepare(
      "INSERT INTO passkeys (credential_id, user_id, public_key, counter, transports, label, created_at) SELECT ?, ?, ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM passkeys WHERE user_id = ?) < ?",
    )
      .bind(cred.id, user.id, isoBase64URL.fromBuffer(cred.publicKey), cred.counter, cred.transports ? JSON.stringify(cred.transports) : null, label, now, user.id, PASSKEY_MAX)
      .run();
    inserted = res.meta.changes;
  } catch (err) {
    // A malformed response, a failed check, or a credential id that is already registered.
    return failed(c, err);
  }
  if (inserted === 0) return c.json({ error: "passkey_limit" }, 409);
  const info: PasskeyInfo = { id, label, createdAt: now };
  return c.json(info, 201);
});

passkeyRoutes.get("/", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT credential_id, label, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY created_at, credential_id")
    .bind(c.get("user").id)
    .all<{ credential_id: string; label: string; created_at: string; last_used_at: string | null }>();
  const list: PasskeyInfo[] = results.map((r) => ({ id: r.credential_id, label: r.label, createdAt: r.created_at, ...(r.last_used_at ? { lastUsedAt: r.last_used_at } : {}) }));
  return c.json(list);
});

passkeyRoutes.delete("/:id", async (c) => {
  const res = await c.env.DB.prepare("DELETE FROM passkeys WHERE credential_id = ? AND user_id = ?").bind(c.req.param("id"), c.get("user").id).run();
  return res.meta.changes === 0 ? c.json({ error: "not_found" }, 404) : c.body(null, 204);
});

/** Mounted at /api/auth/passkey: public, behind the auth rate limit. */
export const passkeyAuthRoutes = new Hono<AppEnv>();

passkeyAuthRoutes.post("/options", async (c) => {
  // Counted, then written: concurrent requests may pass the cap by a few, which is fine for a write brake.
  const live = await c.env.DB.prepare("SELECT count(*) AS n FROM webauthn_challenges WHERE user_id IS NULL AND expires_at > ?").bind(nowIso()).first<{ n: number }>();
  if ((live?.n ?? 0) >= SIGN_IN_CHALLENGE_MAX) return c.json({ error: "rate_limited" }, 429);
  // No allow list: the authenticator offers whatever discoverable credential it holds for this RP.
  const options = await generateAuthenticationOptions({ rpID: rpId(c), allowCredentials: [], userVerification: "preferred" });
  await saveChallenge(c, options.challenge, null);
  return c.json(options);
});

interface PasskeyOwnerRow {
  credential_id: string;
  public_key: string;
  counter: number;
  transports: string | null;
  id: string;
  email: string;
  display_name: string;
  household_id: string | null;
  joined_at: string | null;
}

passkeyAuthRoutes.post("/verify", async (c) => {
  const response = (await c.req.json().catch(() => null)) as AuthenticationResponseJSON | null;
  const expectedChallenge = await takeChallenge(c, null);
  if (!response || typeof response.id !== "string" || !expectedChallenge) return failed(c);
  const row = await c.env.DB.prepare(
    "SELECT p.credential_id, p.public_key, p.counter, p.transports, u.id, u.email, u.display_name, u.household_id, u.joined_at FROM passkeys p JOIN users u ON u.id = p.user_id WHERE p.credential_id = ?",
  )
    .bind(response.id)
    .first<PasskeyOwnerRow>();
  if (!row) return failed(c);
  let newCounter: number;
  try {
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: c.env.APP_ORIGIN,
      expectedRPID: rpId(c),
      credential: { id: row.credential_id, publicKey: isoBase64URL.toBuffer(row.public_key), counter: row.counter, transports: transportsOf(row.transports) },
      requireUserVerification: false,
    });
    if (!result.verified) return failed(c);
    newCounter = result.authenticationInfo.newCounter;
  } catch (err) {
    return failed(c, err);
  }
  // `<=`, not `<`: synced passkeys report 0 for ever. Of two concurrent sign-ins, the older counter never overwrites the newer.
  await c.env.DB.prepare("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE credential_id = ? AND counter <= ?").bind(newCounter, nowIso(), row.credential_id, newCounter).run();
  const sessionId = await createSession(c.env.DB, row.id);
  setSessionCookie(c, sessionId);
  return c.json(await loadAccount(c.env, { id: row.id, email: row.email, displayName: row.display_name, householdId: row.household_id, joinedAt: row.joined_at, sessionId }));
});

/** Daily cron: challenges nobody came back for. */
export async function sweepChallenges(db: D1Database, now: Date): Promise<number> {
  return (await db.prepare("DELETE FROM webauthn_challenges WHERE expires_at < ?").bind(now.toISOString()).run()).meta.changes;
}
