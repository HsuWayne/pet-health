import { Hono } from "hono";
import { z } from "zod";
import { PULL_LIMIT, PUSH_LIMIT, SYNC_TABLES, type PullResponse, type PushAccepted, type PushDeduped, type PushResponse, type ServerRow, type SyncRow, type SyncTable } from "../../src/domain/sync/types";
import { requireHousehold, requireSession } from "../auth/session";
import type { AppEnv } from "../env";
import { chunkIn, placeholders } from "../lib/d1";
import { decidePush } from "./merge";

export interface StoredRow {
  table_name: string;
  id: string;
  rev: number;
  updated_at: string;
  deleted_at: string | null;
  data: string;
}

export function toServerRow(r: StoredRow): ServerRow {
  const row: ServerRow = { table: r.table_name as SyncTable, id: r.id, rev: r.rev, updatedAt: r.updated_at, data: JSON.parse(r.data) as Record<string, unknown> };
  if (r.deleted_at) row.deletedAt = r.deleted_at;
  return row;
}

const rowSchema = z.object({
  table: z.enum(SYNC_TABLES),
  id: z.string().min(1).max(64),
  updatedAt: z.iso.datetime({ offset: true }),
  deletedAt: z.iso.datetime({ offset: true }).optional(),
  data: z.record(z.string(), z.unknown()),
});
const pushSchema = z.object({ rows: z.array(rowSchema).max(PUSH_LIMIT) });

const SELECT_COLS = "table_name, id, rev, updated_at, deleted_at, data";

async function loadExisting(db: D1Database, hid: string, rows: SyncRow[]): Promise<Map<string, StoredRow>> {
  const out = new Map<string, StoredRow>();
  for (const table of SYNC_TABLES) {
    const ids = rows.filter((r) => r.table === table).map((r) => r.id);
    for (const chunk of chunkIn(ids)) {
      const { results } = await db
        .prepare(`SELECT ${SELECT_COLS} FROM sync_rows WHERE household_id = ? AND table_name = ? AND id IN (${placeholders(chunk.length)})`)
        .bind(hid, table, ...chunk)
        .all<StoredRow>();
      for (const r of results) out.set(`${r.table_name}/${r.id}`, r);
    }
  }
  return out;
}

function uniqueKeyOf(row: SyncRow): string | undefined {
  if (row.table !== "records" || row.deletedAt) return undefined;
  const key = row.data.occurrenceKey;
  return typeof key === "string" && key.length > 0 ? key : undefined;
}

async function loadUniqueOwners(db: D1Database, hid: string, keys: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const chunk of chunkIn(keys)) {
    const { results } = await db
      .prepare(`SELECT key, id FROM sync_unique WHERE household_id = ? AND key IN (${placeholders(chunk.length)})`)
      .bind(hid, ...chunk)
      .all<{ key: string; id: string }>();
    for (const r of results) out.set(r.key, r.id);
  }
  return out;
}

/** Keys currently held by the given record ids. */
async function loadOwnedKeys(db: D1Database, hid: string, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const chunk of chunkIn(ids)) {
    const { results } = await db
      .prepare(`SELECT key, id FROM sync_unique WHERE household_id = ? AND table_name = 'records' AND id IN (${placeholders(chunk.length)})`)
      .bind(hid, ...chunk)
      .all<{ key: string; id: string }>();
    for (const r of results) out.set(r.key, r.id);
  }
  return out;
}

export const syncRoutes = new Hono<AppEnv>();
syncRoutes.use("*", requireSession, requireHousehold);

syncRoutes.post("/push", async (c) => {
  const parsed = pushSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "bad_request", message: "rows" }, 400);
  const rows = parsed.data.rows as SyncRow[];
  const hid = c.get("user").householdId!;
  const db = c.env.DB;

  const existing = await loadExisting(db, hid, rows);
  const owners = await loadUniqueOwners(db, hid, rows.map(uniqueKeyOf).filter((k): k is string => k !== undefined));

  // A row in this batch that is written and drops (delete) or moves its key frees that key for another row in the same batch.
  const incoming = new Map(rows.filter((r) => r.table === "records").map((r) => [r.id, r]));
  for (const [ownedKey, ownerId] of await loadOwnedKeys(db, hid, [...incoming.keys()])) {
    const row = incoming.get(ownerId)!;
    const prev = existing.get(`records/${row.id}`);
    const key = uniqueKeyOf(row);
    const newKeyFree = key === undefined || owners.get(key) === undefined || owners.get(key) === row.id;
    if (key !== ownedKey && newKeyFree && decidePush(prev ? { updatedAt: prev.updated_at } : undefined, row, undefined) === "write") owners.delete(ownedKey);
  }

  const accepted: PushAccepted[] = [];
  const replaced: ServerRow[] = [];
  const deduped: PushDeduped[] = [];
  const writes: SyncRow[] = [];
  for (const row of rows) {
    const prev = existing.get(`${row.table}/${row.id}`);
    const key = uniqueKeyOf(row);
    const decision = decidePush(prev ? { updatedAt: prev.updated_at } : undefined, row, key ? owners.get(key) : undefined);
    if (decision === "write") writes.push(row);
    else if (decision === "accepted") accepted.push({ table: row.table, id: row.id, rev: prev!.rev });
    else if (decision === "replaced") replaced.push(toServerRow(prev!));
    else deduped.push({ table: row.table, localId: row.id, serverId: owners.get(key!)! });
  }

  if (writes.length > 0) {
    const n = writes.length;
    const statements: D1PreparedStatement[] = [db.prepare("UPDATE households SET last_rev = last_rev + ? WHERE id = ?").bind(n, hid)];
    const revIndex: number[] = [];
    // Key releases run before any claim, so a key freed in this batch can be taken in the same batch.
    const releases: D1PreparedStatement[] = [];
    const claims: D1PreparedStatement[] = [];
    writes.forEach((row, i) => {
      revIndex.push(statements.length);
      // rev = (last_rev after the bump) - n + k, so concurrent pushes never share a number.
      statements.push(
        db
          .prepare(
            `INSERT INTO sync_rows (household_id, table_name, id, rev, updated_at, deleted_at, data)
             VALUES (?, ?, ?, (SELECT last_rev FROM households WHERE id = ?) - ? + ?, ?, ?, ?)
             ON CONFLICT(household_id, table_name, id) DO UPDATE SET rev = excluded.rev, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, data = excluded.data
             RETURNING rev`,
          )
          .bind(hid, row.table, row.id, hid, n, i + 1, row.updatedAt, row.deletedAt ?? null, JSON.stringify(row.data)),
      );
      if (row.table === "records") {
        const key = uniqueKeyOf(row);
        if (key) {
          releases.push(db.prepare("DELETE FROM sync_unique WHERE household_id = ? AND table_name = 'records' AND id = ? AND key <> ?").bind(hid, row.id, key));
          claims.push(db.prepare("INSERT INTO sync_unique (household_id, key, table_name, id) VALUES (?, ?, 'records', ?) ON CONFLICT(household_id, key) DO UPDATE SET id = excluded.id").bind(hid, key, row.id));
        } else {
          releases.push(db.prepare("DELETE FROM sync_unique WHERE household_id = ? AND table_name = 'records' AND id = ?").bind(hid, row.id));
        }
      }
    });
    statements.push(...releases, ...claims);
    const results = await db.batch<{ rev: number }>(statements);
    writes.forEach((row, i) => {
      accepted.push({ table: row.table, id: row.id, rev: results[revIndex[i]].results[0].rev });
    });
  }

  const response: PushResponse = { accepted, replaced, deduped };
  return c.json(response);
});

function intParam(raw: string | undefined, fallback: number, min: number, max: number): number | null {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n < min || n > max ? null : n;
}

syncRoutes.get("/pull", async (c) => {
  const since = intParam(c.req.query("since"), 0, 0, Number.MAX_SAFE_INTEGER);
  const limit = intParam(c.req.query("limit"), PULL_LIMIT, 1, PULL_LIMIT);
  if (since === null || limit === null) return c.json({ error: "bad_request", message: "since/limit" }, 400);
  const hid = c.get("user").householdId!;
  const { results } = await c.env.DB.prepare(`SELECT ${SELECT_COLS} FROM sync_rows WHERE household_id = ? AND rev > ? ORDER BY rev LIMIT ?`)
    .bind(hid, since, limit)
    .all<StoredRow>();
  const rows = results.map(toServerRow);
  const response: PullResponse = { rows, nextCursor: rows.length ? rows[rows.length - 1].rev : since, done: rows.length < limit };
  return c.json(response);
});
