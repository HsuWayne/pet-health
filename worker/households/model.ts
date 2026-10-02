import { PHOTO_QUOTA_BYTES, type AccountHousehold } from "../../src/domain/sync/types";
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
  return { id, name, joinedAt: now, icsToken, photoBytesUsed: 0, photoQuotaBytes: PHOTO_QUOTA_BYTES };
}

/** True while `userId` is the only member left. Binds: household id, user id. */
export const SOLE_MEMBER = "NOT EXISTS (SELECT 1 FROM users WHERE household_id = ? AND id <> ?)";

/**
 * The statements that remove a household's server data, for one batch. Each takes effect only while
 * `userId` is its sole member, so someone joining between the caller's check and the batch keeps the
 * household intact. Photos are only marked; the daily sweep deletes the KV values. The last statement
 * deletes the household row: its `changes` tells whether the teardown happened.
 */
export function householdTeardown(db: D1Database, householdId: string, userId: string, now: string): D1PreparedStatement[] {
  return [
    db.prepare(`UPDATE photos SET deleted_at = ? WHERE household_id = ? AND ${SOLE_MEMBER}`).bind(now, householdId, householdId, userId),
    db.prepare(`DELETE FROM sync_rows WHERE household_id = ? AND ${SOLE_MEMBER}`).bind(householdId, householdId, userId),
    db.prepare(`DELETE FROM sync_unique WHERE household_id = ? AND ${SOLE_MEMBER}`).bind(householdId, householdId, userId),
    db.prepare(`DELETE FROM invites WHERE (household_id = ? OR (household_id IS NULL AND created_by = ?)) AND ${SOLE_MEMBER}`).bind(householdId, userId, householdId, userId),
    db.prepare(`DELETE FROM households WHERE id = ? AND ${SOLE_MEMBER}`).bind(householdId, householdId, userId),
  ];
}
