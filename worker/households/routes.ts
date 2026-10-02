import { Hono } from "hono";
import { canCreateHousehold, requireHousehold, requireSession } from "../auth/session";
import type { AppEnv } from "../env";
import { nowIso, randomToken } from "../lib/ids";
import { inviteManageRoutes } from "./invites";
import { cleanName, createHousehold, householdTeardown, SOLE_MEMBER } from "./model";

async function memberCount(db: D1Database, householdId: string): Promise<number> {
  const row = await db.prepare("SELECT count(*) AS n FROM users WHERE household_id = ?").bind(householdId).first<{ n: number }>();
  return row?.n ?? 0;
}

export const householdRoutes = new Hono<AppEnv>();
householdRoutes.use("*", requireSession);

householdRoutes.post("/", async (c) => {
  const user = c.get("user");
  if (user.householdId) return c.json({ error: "already_in_household" }, 409);
  if (!canCreateHousehold(c.env, user.email)) return c.json({ error: "invite_required" }, 403);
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
  const teardown = householdTeardown(c.env.DB, hid, user.id, nowIso());
  const results = await c.env.DB.batch([
    ...teardown,
    c.env.DB.prepare(`UPDATE users SET household_id = NULL, joined_at = NULL WHERE household_id = ? AND ${SOLE_MEMBER}`).bind(hid, hid, user.id),
  ]);
  // Someone joined between the count and the batch: every statement was a no-op.
  if (results[teardown.length - 1].meta.changes === 0) return c.json({ error: "not_last_member" }, 409);
  return c.body(null, 204);
});

householdRoutes.post("/ics-token/reset", requireHousehold, async (c) => {
  const icsToken = randomToken();
  await c.env.DB.prepare("UPDATE households SET ics_token = ? WHERE id = ?").bind(icsToken, c.get("user").householdId).run();
  return c.json({ icsToken });
});

householdRoutes.route("/invites", inviteManageRoutes);
