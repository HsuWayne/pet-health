import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { PHOTO_QUOTA_BYTES, type AccountInfo } from "../../src/domain/sync/types";
import type { AppEnv, Env } from "../env";
import { nowIso, randomToken } from "../lib/ids";
import { photoBytesUsed } from "../photos/usage";

export const SESSION_COOKIE = "session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  householdId: string | null;
  joinedAt: string | null;
  sessionId: string;
}

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  household_id: string | null;
  joined_at: string | null;
}

export async function createSession(db: D1Database, userId: string): Promise<string> {
  const id = randomToken();
  const now = new Date();
  await db
    .prepare("INSERT INTO sessions (id, user_id, expires_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)")
    .bind(id, userId, new Date(now.getTime() + SESSION_TTL_MS).toISOString(), now.toISOString(), now.toISOString())
    .run();
  return id;
}

export async function deleteSession(db: D1Database, id: string): Promise<void> {
  await db.prepare("DELETE FROM sessions WHERE id = ?").bind(id).run();
}

function secure(c: Context<AppEnv>): boolean {
  return c.env.APP_ORIGIN.startsWith("https://");
}

export function setSessionCookie(c: Context<AppEnv>, id: string): void {
  setCookie(c, SESSION_COOKIE, id, { httpOnly: true, secure: secure(c), sameSite: "Lax", path: "/", maxAge: SESSION_TTL_MS / 1000 });
}

export function clearSessionCookie(c: Context<AppEnv>): void {
  deleteCookie(c, SESSION_COOKIE, { path: "/", secure: secure(c) });
}

/** Cookie first (PWA), then Authorization: Bearer (reserved for the native wrapper). */
function sessionIdFrom(c: Context<AppEnv>): string | undefined {
  const cookie = getCookie(c, SESSION_COOKIE);
  if (cookie) return cookie;
  const auth = c.req.header("Authorization");
  return auth?.startsWith("Bearer ") ? auth.slice(7).trim() : undefined;
}

export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const id = sessionIdFrom(c);
  if (!id) return c.json({ error: "unauthorized" }, 401);
  const row = await c.env.DB.prepare(
    "SELECT s.expires_at, u.id, u.email, u.display_name, u.household_id, u.joined_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?",
  )
    .bind(id)
    .first<UserRow & { expires_at: string }>();
  if (!row) return c.json({ error: "unauthorized" }, 401);
  const now = nowIso();
  if (row.expires_at < now) {
    await deleteSession(c.env.DB, id);
    return c.json({ error: "unauthorized" }, 401);
  }
  await c.env.DB.prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?")
    .bind(now, new Date(Date.now() + SESSION_TTL_MS).toISOString(), id)
    .run();
  c.set("user", { id: row.id, email: row.email, displayName: row.display_name, householdId: row.household_id, joinedAt: row.joined_at, sessionId: id });
  await next();
};

export const requireHousehold: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get("user").householdId) return c.json({ error: "no_household" }, 403);
  await next();
};

/**
 * Who may create a household without an invite: the addresses in ADMIN_EMAILS, or everyone when the
 * whole value is "*". Unset means nobody; an invite is then the only way in.
 */
export function canCreateHousehold(env: Pick<Env, "ADMIN_EMAILS">, email: string): boolean {
  const raw = (env.ADMIN_EMAILS ?? "").trim();
  if (raw === "*") return true;
  const allowed = raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return allowed.includes(email.trim().toLowerCase());
}

export async function loadAccount(env: Pick<Env, "DB" | "ADMIN_EMAILS">, user: SessionUser): Promise<AccountInfo> {
  const db = env.DB;
  const base = { user: { id: user.id, email: user.email, displayName: user.displayName, canCreateHousehold: canCreateHousehold(env, user.email) } };
  if (!user.householdId || !user.joinedAt) return { ...base, household: null };
  const h = await db.prepare("SELECT id, name, ics_token FROM households WHERE id = ?").bind(user.householdId).first<{ id: string; name: string; ics_token: string }>();
  if (!h) return { ...base, household: null };
  return {
    ...base,
    household: { id: h.id, name: h.name, joinedAt: user.joinedAt, icsToken: h.ics_token, photoBytesUsed: await photoBytesUsed(db, h.id), photoQuotaBytes: PHOTO_QUOTA_BYTES },
  };
}
