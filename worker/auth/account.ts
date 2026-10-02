import type { Context } from "hono";
import type { AppEnv } from "../env";
import { householdTeardown } from "../households/model";
import { nowIso } from "../lib/ids";
import { clearSessionCookie } from "./session";

/** Every device, this one included. Passkeys stay: they are how the user signs back in. */
export async function logoutAll(c: Context<AppEnv>): Promise<Response> {
  await c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(c.get("user").id).run();
  clearSessionCookie(c);
  return c.body(null, 204);
}

/**
 * One batch: the household goes too when this user is its last member (the teardown statements are
 * no-ops otherwise), then everything that belongs to the user. Signing in with the same Google
 * account afterwards creates a new user.
 */
export async function deleteAccount(c: Context<AppEnv>): Promise<Response> {
  const user = c.get("user");
  const db = c.env.DB;
  await db.batch([
    ...(user.householdId ? householdTeardown(db, user.householdId, user.id, nowIso()) : []),
    db.prepare("DELETE FROM passkeys WHERE user_id = ?").bind(user.id),
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id),
    db.prepare("DELETE FROM webauthn_challenges WHERE user_id = ?").bind(user.id),
    db.prepare("DELETE FROM invites WHERE created_by = ?").bind(user.id),
    db.prepare("DELETE FROM users WHERE id = ?").bind(user.id),
  ]);
  clearSessionCookie(c);
  return c.body(null, 204);
}
