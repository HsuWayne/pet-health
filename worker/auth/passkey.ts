import { generateRegistrationOptions, verifyRegistrationResponse, type AuthenticatorTransport, type RegistrationResponseJSON } from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { deviceLabel } from "../../src/domain/sync/deviceLabel";
import { PASSKEY_MAX, type PasskeyInfo } from "../../src/domain/sync/types";
import type { AppEnv } from "../env";
import { nowIso, randomToken } from "../lib/ids";
import { requireSession } from "./session";

export const CHALLENGE_COOKIE = "wa_challenge";
export const CHALLENGE_TTL_MS = 5 * 60 * 1000;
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
