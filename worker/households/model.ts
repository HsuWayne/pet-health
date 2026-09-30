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
