import { Hono } from "hono";
import { z } from "zod";
import { PULL_LIMIT, PUSH_LIMIT, SYNC_TABLES, type PullResponse, type PushAccepted, type PushDeduped, type PushResponse, type ServerRow, type SyncRow, type SyncTable } from "../../src/domain/sync/types";
import { requireHousehold, requireSession } from "../auth/session";
import type { AppEnv } from "../env";
import { chunkIn, placeholders } from "../lib/d1";
import { randomToken } from "../lib/ids";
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

export const PUSH_ATTEMPTS = 3;

export interface PushPlan {
  /** households.last_rev when the plan was read; the write only lands if it is still that value. */
  expected: number;
  accepted: PushAccepted[];
  replaced: ServerRow[];
  deduped: PushDeduped[];
  writes: SyncRow[];
}

/** Decides every row against the current server state. Reads only; safe to repeat. */
export async function readPhase(db: D1Database, hid: string, rows: SyncRow[]): Promise<PushPlan> {
  const expected = (await db.prepare("SELECT last_rev FROM households WHERE id = ?").bind(hid).first<{ last_rev: number }>())!.last_rev;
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

  const plan: PushPlan = { expected, accepted: [], replaced: [], deduped: [], writes: [] };
  for (const row of rows) {
    const prev = existing.get(`${row.table}/${row.id}`);
    const key = uniqueKeyOf(row);
    const decision = decidePush(prev ? { updatedAt: prev.updated_at } : undefined, row, key ? owners.get(key) : undefined);
    if (decision === "write") plan.writes.push(row);
    else if (decision === "accepted") plan.accepted.push({ table: row.table, id: row.id, rev: prev!.rev });
    else if (decision === "replaced") plan.replaced.push(toServerRow(prev!));
    else plan.deduped.push({ table: row.table, localId: row.id, serverId: owners.get(key!)! });
  }
  return plan;
}

/**
 * One batch guarded by households.last_rev: the bump only succeeds while last_rev is still `expected` and stamps
 * this batch's nonce; every other statement checks that the household still carries our nonce, so a concurrent push
 * that committed first (even one that advanced last_rev by exactly n) turns the whole batch into a no-op and the
 * caller re-reads. Returns the accepted entries for the written rows, or null on conflict.
 */
export async function writePhase(db: D1Database, hid: string, plan: PushPlan): Promise<PushAccepted[] | null> {
  const { writes, expected } = plan;
  if (writes.length === 0) return [];
  const n = writes.length;
  const nonce = randomToken();
  const guard = "(SELECT push_nonce FROM households WHERE id = ?) = ?";
  const statements: D1PreparedStatement[] = [db.prepare("UPDATE households SET last_rev = last_rev + ?, push_nonce = ? WHERE id = ? AND last_rev = ?").bind(n, nonce, hid, expected)];
  const revIndex: number[] = [];
  // Key releases run before any claim, so a key freed in this batch can be taken in the same batch.
  const releases: D1PreparedStatement[] = [];
  const claims: D1PreparedStatement[] = [];
  writes.forEach((row, i) => {
    revIndex.push(statements.length);
    // rev = expected + k: the bump only lands while last_rev = expected, so this batch's revs are expected+1…expected+n.
    // SQLite needs the WHERE on INSERT ... SELECT for the upsert clause to parse; the guard provides it.
    statements.push(
      db
        .prepare(
          `INSERT INTO sync_rows (household_id, table_name, id, rev, updated_at, deleted_at, data)
           SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${guard}
           ON CONFLICT(household_id, table_name, id) DO UPDATE SET rev = excluded.rev, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, data = excluded.data
           RETURNING rev`,
        )
        .bind(hid, row.table, row.id, expected + i + 1, row.updatedAt, row.deletedAt ?? null, JSON.stringify(row.data), hid, nonce),
    );
    if (row.table === "records") {
      const key = uniqueKeyOf(row);
      if (key) {
        releases.push(db.prepare(`DELETE FROM sync_unique WHERE household_id = ? AND table_name = 'records' AND id = ? AND key <> ? AND ${guard}`).bind(hid, row.id, key, hid, nonce));
        claims.push(
          db
            .prepare(`INSERT INTO sync_unique (household_id, key, table_name, id) SELECT ?, ?, 'records', ? WHERE ${guard} ON CONFLICT(household_id, key) DO UPDATE SET id = excluded.id`)
            .bind(hid, key, row.id, hid, nonce),
        );
      } else {
        releases.push(db.prepare(`DELETE FROM sync_unique WHERE household_id = ? AND table_name = 'records' AND id = ? AND ${guard}`).bind(hid, row.id, hid, nonce));
      }
    }
  });
  statements.push(...releases, ...claims);
  const results = await db.batch<{ rev: number }>(statements);
  if (results[0].meta.changes === 0) return null;
  return writes.map((row, i) => ({ table: row.table, id: row.id, rev: results[revIndex[i]].results[0].rev }));
}

/** read → write, re-reading when another push got in between; null after PUSH_ATTEMPTS conflicts. */
export async function runPush(db: D1Database, hid: string, rows: SyncRow[], hooks: { beforeWrite?: (attempt: number) => Promise<void> } = {}): Promise<PushResponse | null> {
  for (let attempt = 1; attempt <= PUSH_ATTEMPTS; attempt++) {
    const plan = await readPhase(db, hid, rows);
    await hooks.beforeWrite?.(attempt);
    const written = await writePhase(db, hid, plan);
    if (written !== null) return { accepted: [...plan.accepted, ...written], replaced: plan.replaced, deduped: plan.deduped };
  }
  return null;
}

export const syncRoutes = new Hono<AppEnv>();
syncRoutes.use("*", requireSession, requireHousehold);

syncRoutes.post("/push", async (c) => {
  const parsed = pushSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "bad_request", message: "rows" }, 400);
  const response = await runPush(c.env.DB, c.get("user").householdId!, parsed.data.rows as SyncRow[]);
  if (response === null) return c.json({ error: "retry" }, 503);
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
