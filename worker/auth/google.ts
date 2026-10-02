import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { decodeBase64Url } from "../../src/domain/ics/base64url";
import type { AppEnv } from "../env";
import { nowIso, randomToken } from "../lib/ids";
import { createSession, setSessionCookie } from "./session";

export const STATE_COOKIE = "oauth_state";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CALLBACK_PATH = "/api/auth/google/callback";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

/** Only a same-origin path may be a post-login destination. */
export function safeReturnPath(raw: string | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  return /^[A-Za-z0-9_\-./?=&%]+$/.test(raw) ? raw : "/";
}

function secure(c: Context<AppEnv>): boolean {
  return c.env.APP_ORIGIN.startsWith("https://");
}

function errorRedirect(c: Context<AppEnv>): Response {
  deleteCookie(c, STATE_COOKIE, { path: "/" });
  return c.redirect(`${c.env.APP_ORIGIN}/more/account?login=error`, 302);
}

export async function googleStart(c: Context<AppEnv>): Promise<Response> {
  const state = randomToken();
  const ret = safeReturnPath(c.req.query("return"));
  setCookie(c, STATE_COOKIE, `${state}|${ret}`, { httpOnly: true, secure: secure(c), sameSite: "Lax", path: "/", maxAge: 600 });
  const url = new URL(AUTH_URL);
  url.searchParams.set("client_id", c.env.GOOGLE_CLIENT_ID);
  url.searchParams.set("redirect_uri", `${c.env.APP_ORIGIN}${CALLBACK_PATH}`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  return c.redirect(url.toString(), 302);
}

interface IdTokenPayload {
  iss?: string;
  aud?: string;
  exp?: number;
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
}

/**
 * The id_token comes straight from Google's token endpoint over TLS, so its signature is not
 * re-verified here (OIDC Core 3.1.3.7 allows this). A token handed in by a client must be verified
 * against Google's JWKS instead; that endpoint does not exist yet.
 */
function parseIdToken(token: string, clientId: string): IdTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  let payload: IdTokenPayload;
  try {
    payload = JSON.parse(decodeBase64Url(parts[1])) as IdTokenPayload;
  } catch {
    return null;
  }
  if (!payload.iss || !ISSUERS.has(payload.iss)) return null;
  if (payload.aud !== clientId) return null;
  if (typeof payload.exp !== "number" || payload.exp * 1000 < Date.now()) return null;
  if (!payload.sub || !payload.email) return null;
  // The email is matched against ADMIN_EMAILS, so an unverified one must not sign in.
  if (payload.email_verified !== true && payload.email_verified !== "true") return null;
  return payload;
}

export async function googleCallback(c: Context<AppEnv>): Promise<Response> {
  const code = c.req.query("code");
  const state = c.req.query("state");
  const cookie = getCookie(c, STATE_COOKIE);
  if (!code || !state || !cookie) return errorRedirect(c);
  const sep = cookie.indexOf("|");
  if (sep < 0 || cookie.slice(0, sep) !== state) return errorRedirect(c);
  const ret = safeReturnPath(cookie.slice(sep + 1));

  let sessionId: string;
  try {
    const tokenRes = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: c.env.GOOGLE_CLIENT_ID,
        client_secret: c.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${c.env.APP_ORIGIN}${CALLBACK_PATH}`,
        grant_type: "authorization_code",
      }),
    });
    if (!tokenRes.ok) return errorRedirect(c);
    const tokens = (await tokenRes.json().catch(() => null)) as { id_token?: string } | null;
    const payload = tokens?.id_token ? parseIdToken(tokens.id_token, c.env.GOOGLE_CLIENT_ID) : null;
    if (!payload) return errorRedirect(c);

    const now = nowIso();
    const name = payload.name?.trim() || payload.email!.split("@")[0];
    await c.env.DB.prepare(
      "INSERT INTO users (id, google_sub, email, display_name, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(google_sub) DO UPDATE SET email = excluded.email, display_name = excluded.display_name",
    )
      .bind(crypto.randomUUID(), payload.sub, payload.email, name, now)
      .run();
    const user = await c.env.DB.prepare("SELECT id FROM users WHERE google_sub = ?").bind(payload.sub).first<{ id: string }>();
    if (!user) return errorRedirect(c);

    sessionId = await createSession(c.env.DB, user.id);
  } catch {
    // Network or database failure: the browser is on the callback URL, so never answer with raw JSON.
    return errorRedirect(c);
  }
  deleteCookie(c, STATE_COOKIE, { path: "/" });
  setSessionCookie(c, sessionId);
  return c.redirect(`${c.env.APP_ORIGIN}${ret}${ret.includes("?") ? "&" : "?"}login=ok`, 302);
}
