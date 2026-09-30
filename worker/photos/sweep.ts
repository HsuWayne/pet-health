import type { Env } from "../env";
import { kvPhotoStore, photoKey, type PhotoStore } from "./store";

/** A photo uploaded less than this long ago may belong to a record the client has not pushed yet. */
export const SWEEP_GRACE_MS = 24 * 60 * 60 * 1000;
/** KV's free tier allows 1,000 deletes a day; one run stays well under it. */
export const SWEEP_DELETE_LIMIT = 200;

// Live references: photoIds of records and photoId of pets that are not soft-deleted.
// Neither branch yields NULL (json_each values are strings; the pets branch filters NULL),
// so NOT IN cannot collapse to "nothing matches".
const MARK_ORPHANS = `
  UPDATE photos SET deleted_at = ?
  WHERE household_id = ? AND deleted_at IS NULL AND uploaded_at < ?
    AND id NOT IN (
      SELECT je.value FROM sync_rows sr, json_each(json_extract(sr.data, '$.photoIds')) je
       WHERE sr.household_id = ? AND sr.table_name = 'records' AND sr.deleted_at IS NULL
      UNION
      SELECT json_extract(sr.data, '$.photoId') FROM sync_rows sr
       WHERE sr.household_id = ? AND sr.table_name = 'pets' AND sr.deleted_at IS NULL AND json_extract(sr.data, '$.photoId') IS NOT NULL
    )`;

/** Daily: mark photos nothing points at any more, then delete marked ones (KV value first, row second). */
export async function sweepPhotos(env: Pick<Env, "DB" | "PHOTOS">, now: Date, store: PhotoStore = kvPhotoStore(env.PHOTOS)): Promise<{ marked: number; deleted: number }> {
  const db = env.DB;
  const at = now.toISOString();
  const cutoff = new Date(now.getTime() - SWEEP_GRACE_MS).toISOString();
  const { results: households } = await db.prepare("SELECT id FROM households").all<{ id: string }>();
  let marked = 0;
  for (const h of households) {
    const res = await db.prepare(MARK_ORPHANS).bind(at, h.id, cutoff, h.id, h.id).run();
    marked += res.meta.changes;
  }

  const { results: doomed } = await db
    .prepare("SELECT household_id, id FROM photos WHERE deleted_at IS NOT NULL ORDER BY deleted_at, id LIMIT ?")
    .bind(SWEEP_DELETE_LIMIT)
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
  console.log(`photo sweep: marked ${marked}, deleted ${deleted}`);
  return { marked, deleted };
}
