import { Hono } from "hono";
import type { AccountHousehold } from "../../src/domain/sync/types";
import { requireHousehold, requireSession } from "../auth/session";
import type { AppEnv } from "../env";
import { nowIso, randomToken } from "../lib/ids";

export const HOUSEHOLD_NAME_MAX = 20;

export function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim();
  return name.length === 0 || name.length > HOUSEHOLD_NAME_MAX ? null : name;
}

/** Creates the household and moves the user into it; the caller has checked the user has none. */
export async function createHousehold(db: D1Database, userId: string, name: string): Promise<AccountHousehold> {
  const id = crypto.randomUUID();
  const icsToken = randomToken();
  const now = nowIso();
  await db.batch([
    db.prepare("INSERT INTO households (id, name, last_rev, ics_token, created_at) VALUES (?, ?, 0, ?, ?)").bind(id, name, icsToken, now),
    db.prepare("UPDATE users SET household_id = ?, joined_at = ? WHERE id = ?").bind(id, now, userId),
  ]);
  return { id, name, joinedAt: now, icsToken };
}

async function memberCount(db: D1Database, householdId: string): Promise<number> {
  const row = await db.prepare("SELECT count(*) AS n FROM users WHERE household_id = ?").bind(householdId).first<{ n: number }>();
  return row?.n ?? 0;
}

export const householdRoutes = new Hono<AppEnv>();
householdRoutes.use("*", requireSession);

householdRoutes.post("/", async (c) => {
  const user = c.get("user");
  if (user.householdId) return c.json({ error: "already_in_household" }, 409);
  const body = (await c.req.json().catch(() => ({}))) as { name?: unknown };
  const name = cleanName(body.name);
  if (!name) return c.json({ error: "bad_request", message: "name" }, 400);
  const household = await createHousehold(c.env.DB, user.id, name);
  return c.json({ household }, 201);
});

householdRoutes.get("/members", requireHousehold, async (c) => {
  const { results } = await c.env.DB.prepare("SELECT id, display_name, email, joined_at FROM users WHERE household_id = ? ORDER BY joined_at")
    .bind(c.get("user").householdId)
    .all<{ id: string; display_name: string; email: string; joined_at: string }>();
  return c.json(results.map((r) => ({ id: r.id, displayName: r.display_name, email: r.email, joinedAt: r.joined_at })));
});

householdRoutes.post("/leave", requireHousehold, async (c) => {
  const user = c.get("user");
  if ((await memberCount(c.env.DB, user.householdId!)) <= 1) return c.json({ error: "last_member" }, 409);
  await c.env.DB.prepare("UPDATE users SET household_id = NULL, joined_at = NULL WHERE id = ?").bind(user.id).run();
  return c.body(null, 204);
});

householdRoutes.delete("/", requireHousehold, async (c) => {
  const user = c.get("user");
  const hid = user.householdId!;
  if ((await memberCount(c.env.DB, hid)) > 1) return c.json({ error: "not_last_member" }, 409);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sync_rows WHERE household_id = ?").bind(hid),
    c.env.DB.prepare("DELETE FROM sync_unique WHERE household_id = ?").bind(hid),
    c.env.DB.prepare("DELETE FROM invites WHERE household_id = ? OR (household_id IS NULL AND created_by = ?)").bind(hid, user.id),
    c.env.DB.prepare("UPDATE users SET household_id = NULL, joined_at = NULL WHERE household_id = ?").bind(hid),
    c.env.DB.prepare("DELETE FROM households WHERE id = ?").bind(hid),
  ]);
  return c.body(null, 204);
});

householdRoutes.post("/ics-token/reset", requireHousehold, async (c) => {
  const icsToken = randomToken();
  await c.env.DB.prepare("UPDATE households SET ics_token = ? WHERE id = ?").bind(icsToken, c.get("user").householdId).run();
  return c.json({ icsToken });
});
