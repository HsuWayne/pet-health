import type { Env } from "../env";
import { kvPhotoStore, photoKey, type PhotoStore } from "./store";

/** A photo uploaded less than this long ago may belong to a record the client has not pushed yet. */
export const SWEEP_GRACE_MS = 24 * 60 * 60 * 1000;
/** A marked photo is kept this long, so a record pushed after the mark (a device offline for days) can still revive it. */
export const SWEEP_DELETE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
/** KV's free tier allows 1,000 deletes a day; one run stays well under it. */
export const SWEEP_DELETE_LIMIT = 200;

// Live references of one household: photoIds of records, photoId of pets and photoId of toys that are not soft-deleted.
// Every branch filters NULL explicitly (a photoIds array may hold a JSON null), because a single NULL
// would make NOT IN match nothing and the household's orphans would never be marked.
// Binds: household_id three times.
const REFERENCED = `
  SELECT je.value FROM sync_rows sr, json_each(json_extract(sr.data, '$.photoIds')) je
   WHERE sr.household_id = ? AND sr.table_name = 'records' AND sr.deleted_at IS NULL AND je.value IS NOT NULL
  UNION
  SELECT json_extract(sr.data, '$.photoId') FROM sync_rows sr
   WHERE sr.household_id = ? AND sr.table_name = 'pets' AND sr.deleted_at IS NULL AND json_extract(sr.data, '$.photoId') IS NOT NULL
  UNION
  SELECT json_extract(sr.data, '$.photoId') FROM sync_rows sr
   WHERE sr.household_id = ? AND sr.table_name = 'toys' AND sr.deleted_at IS NULL AND json_extract(sr.data, '$.photoId') IS NOT NULL`;

const REVIVE_REFERENCED = `
  UPDATE photos SET deleted_at = NULL
  WHERE household_id = ? AND deleted_at IS NOT NULL AND id IN (${REFERENCED})`;

const MARK_ORPHANS = `
  UPDATE photos SET deleted_at = ?
  WHERE household_id = ? AND deleted_at IS NULL AND uploaded_at < ? AND id NOT IN (${REFERENCED})`;

// An upload that raced the household's deletion leaves a live row that the per-household loop never visits.
const MARK_ORPHAN_HOUSEHOLDS = `
  UPDATE photos SET deleted_at = ?
  WHERE deleted_at IS NULL AND household_id NOT IN (SELECT id FROM households)`;

/**
 * Daily: revive marked photos a live row points at again, mark photos nothing points at any more,
 * then delete photos marked more than seven days ago (KV value first, row second).
 * Photos of a deleted household have no sync_rows left, so they are never revived and go seven days after marking;
 * a photo uploaded just after its household was deleted is marked by a final statement over all households.
 */
export async function sweepPhotos(
  env: Pick<Env, "DB" | "PHOTOS">,
  now: Date,
  store: PhotoStore = kvPhotoStore(env.PHOTOS),
): Promise<{ marked: number; revived: number; deleted: number }> {
  const db = env.DB;
  const at = now.toISOString();
  const cutoff = new Date(now.getTime() - SWEEP_GRACE_MS).toISOString();
  const deleteBefore = new Date(now.getTime() - SWEEP_DELETE_AFTER_MS).toISOString();
  const { results: households } = await db.prepare("SELECT id FROM households").all<{ id: string }>();
  let marked = 0;
  let revived = 0;
  for (const h of households) {
    // A record that arrived after the mark rescues its photo.
    revived += (await db.prepare(REVIVE_REFERENCED).bind(h.id, h.id, h.id, h.id).run()).meta.changes;
    marked += (await db.prepare(MARK_ORPHANS).bind(at, h.id, cutoff, h.id, h.id, h.id).run()).meta.changes;
  }
  marked += (await db.prepare(MARK_ORPHAN_HOUSEHOLDS).bind(at).run()).meta.changes;

  const { results: doomed } = await db
    .prepare("SELECT household_id, id FROM photos WHERE deleted_at IS NOT NULL AND deleted_at < ? ORDER BY deleted_at, id LIMIT ?")
    .bind(deleteBefore, SWEEP_DELETE_LIMIT)
    .all<{ household_id: string; id: string }>();
  let deleted = 0;
  for (const p of doomed) {
    try {
      await store.delete(photoKey(p.household_id, p.id));
    } catch (err) {
      console.error(err);
      break; // KV limit or outage: the rest waits for tomorrow's run
    }
    await db.prepare("DELETE FROM photos WHERE household_id = ? AND id = ?").bind(p.household_id, p.id).run();
    deleted++;
  }
  console.log(`photo sweep: marked ${marked}, revived ${revived}, deleted ${deleted}`);
  return { marked, revived, deleted };
}
