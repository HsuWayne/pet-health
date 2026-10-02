import { Hono } from "hono";
import type { InviteCreated, InviteInfo, InviteMode, InvitePending, InviteStatus } from "../../src/domain/sync/types";
import { loadAccount, requireHousehold, requireSession } from "../auth/session";
import type { AppEnv } from "../env";
import { nowIso, randomToken } from "../lib/ids";
import { cleanName } from "./model";

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface InviteRow {
  token: string;
  household_id: string | null;
  created_by: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
  inviter_name: string;
  household_name: string | null;
}

function statusOf(row: InviteRow | null, now: string): InviteStatus {
  if (!row) return "not_found";
  if (row.revoked_at) return "revoked";
  if (row.used_at) return "used";
  if (row.expires_at < now) return "expired";
  return "valid";
}

async function loadInvite(db: D1Database, token: string): Promise<InviteRow | null> {
  return db
    .prepare(
      "SELECT i.token, i.household_id, i.created_by, i.expires_at, i.used_at, i.revoked_at, u.display_name AS inviter_name, h.name AS household_name FROM invites i JOIN users u ON u.id = i.created_by LEFT JOIN households h ON h.id = i.household_id WHERE i.token = ?",
    )
    .bind(token)
    .first<InviteRow>();
}

/** Mounted under /api/households (session already required there). */
export const inviteManageRoutes = new Hono<AppEnv>();
inviteManageRoutes.use("*", requireHousehold);

inviteManageRoutes.post("/", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { mode?: unknown };
  const mode = body.mode as InviteMode;
  if (mode !== "join" && mode !== "new") return c.json({ error: "bad_request", message: "mode" }, 400);
  const user = c.get("user");
  const token = randomToken();
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS).toISOString();
  await c.env.DB.prepare("INSERT INTO invites (token, household_id, created_by, expires_at) VALUES (?, ?, ?, ?)")
    .bind(token, mode === "join" ? user.householdId : null, user.id, expiresAt)
    .run();
  const created: InviteCreated = { token, url: `${c.env.APP_ORIGIN}/join/${token}?openExternalBrowser=1`, expiresAt };
  return c.json(created, 201);
});

inviteManageRoutes.get("/", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT token, household_id, expires_at FROM invites WHERE (household_id = ? OR (household_id IS NULL AND created_by = ?)) AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ? ORDER BY expires_at",
  )
    .bind(c.get("user").householdId, c.get("user").id, nowIso())
    .all<{ token: string; household_id: string | null; expires_at: string }>();
  const list: InvitePending[] = results.map((r) => ({ token: r.token, mode: r.household_id ? "join" : "new", expiresAt: r.expires_at }));
  return c.json(list);
});

inviteManageRoutes.delete("/:token", async (c) => {
  const res = await c.env.DB.prepare(
    "UPDATE invites SET revoked_at = ? WHERE token = ? AND revoked_at IS NULL AND used_at IS NULL AND (household_id = ? OR (household_id IS NULL AND created_by = ?))",
  )
    .bind(nowIso(), c.req.param("token"), c.get("user").householdId, c.get("user").id)
    .run();
  return res.meta.changes === 0 ? c.json({ error: "not_found" }, 404) : c.body(null, 204);
});

/** Mounted at /api/invites: the public info view and accept. */
export const invitePublicRoutes = new Hono<AppEnv>();

invitePublicRoutes.get("/:token", async (c) => {
  const row = await loadInvite(c.env.DB, c.req.param("token"));
  const status = statusOf(row, nowIso());
  const info: InviteInfo = row
    ? { mode: row.household_id ? "join" : "new", inviterName: row.inviter_name, householdName: row.household_name ?? undefined, status }
    : { mode: "join", inviterName: "", status };
  return c.json(info);
});

// Every statement after the claim only takes effect if this request's claim won and the user is still household-less.
const CLAIMED = "EXISTS (SELECT 1 FROM invites WHERE token = ? AND used_by = ? AND used_at = ?) AND EXISTS (SELECT 1 FROM users WHERE id = ? AND household_id IS NULL)";

invitePublicRoutes.post("/:token/accept", requireSession, async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const now = nowIso();
  const row = await loadInvite(db, c.req.param("token"));
  const status = statusOf(row, now);
  if (!row || status !== "valid") return c.json({ error: "invite_unusable", status }, 410);
  if (user.householdId) return c.json({ error: "already_in_household" }, 409);

  let name: string | null = null;
  if (!row.household_id) {
    const body = (await c.req.json().catch(() => ({}))) as { name?: unknown };
    name = cleanName(body.name);
    if (!name) return c.json({ error: "bad_request", message: "name" }, 400);
  }

  // Claim and membership change share one batch (one transaction): two racing accepts leave exactly one winner.
  const claimed = [row.token, user.id, now, user.id];
  const claim = db
    .prepare(
      "UPDATE invites SET used_by = ?, used_at = ? WHERE token = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ? AND EXISTS (SELECT 1 FROM users WHERE id = ? AND household_id IS NULL)",
    )
    .bind(user.id, now, row.token, now, user.id);
  const householdId = row.household_id ?? crypto.randomUUID();
  const moveUser = db.prepare(`UPDATE users SET household_id = ?, joined_at = ? WHERE id = ? AND ${CLAIMED}`).bind(householdId, now, user.id, ...claimed);
  const statements = row.household_id
    ? [claim, moveUser]
    : [
        claim,
        db
          .prepare(`INSERT INTO households (id, name, last_rev, ics_token, created_at) SELECT ?, ?, 0, ?, ? WHERE ${CLAIMED}`)
          .bind(householdId, name, randomToken(), now, ...claimed),
        moveUser,
      ];
  const [claimResult] = await db.batch(statements);
  if (claimResult.meta.changes === 0) return c.json({ error: "invite_unusable", status: "used" }, 410);

  const { household } = await loadAccount(c.env, { ...user, householdId, joinedAt: now });
  return c.json({ household });
});
