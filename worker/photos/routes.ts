import { Hono } from "hono";
import { z } from "zod";
import { PHOTO_MAX_BYTES, PHOTO_QUOTA_BYTES } from "../../src/domain/sync/types";
import { requireHousehold, requireSession } from "../auth/session";
import type { AppEnv } from "../env";
import { nowIso } from "../lib/ids";
import { kvPhotoStore, photoKey } from "./store";
import { photoBytesUsed } from "./usage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const dimension = z.coerce.number().int().min(1).max(10000);
const metaSchema = z.object({ width: dimension, height: dimension, createdAt: z.iso.datetime({ offset: true }) });

export const photoRoutes = new Hono<AppEnv>();
photoRoutes.use("*", requireSession, requireHousehold);

/** Idempotent: the same id can be sent again (retry, second device, restored backup). */
photoRoutes.put("/:id", async (c) => {
  const id = c.req.param("id");
  if (!UUID.test(id)) return c.json({ error: "bad_request", message: "id" }, 400);
  if (!(c.req.header("content-type") ?? "").startsWith("image/jpeg")) return c.json({ error: "bad_request", message: "content-type" }, 400);
  const meta = metaSchema.safeParse({ width: c.req.header("x-photo-width"), height: c.req.header("x-photo-height"), createdAt: c.req.header("x-photo-created-at") });
  if (!meta.success) return c.json({ error: "bad_request", message: "x-photo headers" }, 400);
  // The real length, not content-length: a client cannot lie its way past the limit.
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength === 0) return c.json({ error: "bad_request", message: "empty body" }, 400);
  if (bytes.byteLength > PHOTO_MAX_BYTES) return c.json({ error: "too_large" }, 413);

  const hid = c.get("user").householdId!;
  const db = c.env.DB;
  const existing = await db.prepare("SELECT deleted_at FROM photos WHERE household_id = ? AND id = ?").bind(hid, id).first<{ deleted_at: string | null }>();
  const live = existing !== null && existing !== undefined && existing.deleted_at === null;
  if (!live && (await photoBytesUsed(db, hid)) + bytes.byteLength > PHOTO_QUOTA_BYTES) return c.json({ error: "quota_exceeded" }, 413);

  // KV first: if the row write fails the client retries and overwrites the same bytes; the other
  // order could leave a row without a value while the client believes the upload is done.
  try {
    await kvPhotoStore(c.env.PHOTOS).put(photoKey(hid, id), bytes);
  } catch (err) {
    console.error(err);
    return c.json({ error: "storage_unavailable" }, 503);
  }
  await db
    .prepare(
      `INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
       ON CONFLICT(household_id, id) DO UPDATE SET byte_size = excluded.byte_size, width = excluded.width, height = excluded.height,
         created_at = excluded.created_at, uploaded_at = excluded.uploaded_at, deleted_at = NULL`,
    )
    .bind(hid, id, bytes.byteLength, meta.data.width, meta.data.height, meta.data.createdAt, nowIso())
    .run();
  return c.json({ bytesUsed: await photoBytesUsed(db, hid) });
});

photoRoutes.get("/:id", async (c) => {
  const hid = c.get("user").householdId!;
  const id = c.req.param("id");
  const row = await c.env.DB.prepare("SELECT width, height, created_at FROM photos WHERE household_id = ? AND id = ? AND deleted_at IS NULL")
    .bind(hid, id)
    .first<{ width: number; height: number; created_at: string }>();
  if (!row) return c.json({ error: "not_found" }, 404);
  // KV is eventually consistent (up to 60 s) and a put may have failed after the row was written.
  const bytes = await kvPhotoStore(c.env.PHOTOS).get(photoKey(hid, id));
  if (bytes === null) return c.json({ error: "not_ready" }, 404);
  return c.body(bytes, 200, {
    "content-type": "image/jpeg",
    "x-photo-width": String(row.width),
    "x-photo-height": String(row.height),
    "x-photo-created-at": row.created_at,
    "cache-control": "private, max-age=31536000, immutable",
  });
});
