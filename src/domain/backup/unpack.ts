import { strFromU8, unzipSync } from "fflate";
import type { ZodError, ZodType } from "zod";
import { type BackupBundle, backupDataSchema, manifestSchema } from "./schema";

export type UnpackResult = { ok: true; bundle: BackupBundle; warnings: string[] } | { ok: false; errors: string[] };

function issues(prefix: string, error: ZodError): string[] {
  // Array indices read as pets[0] so a location matches the ones built by hand below.
  return error.issues.map((i) => `${prefix}${i.path.map((p) => (typeof p === "number" ? `[${p}]` : `.${String(p)}`)).join("")}: ${i.message}`);
}

function duplicateIds(rows: { id: string }[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const { id } of rows) {
    if (seen.has(id)) dup.add(id);
    seen.add(id);
  }
  return [...dup];
}

function parseJson(bytes: Uint8Array | undefined, name: string): { value?: unknown; error?: string } {
  if (!bytes) return { error: `缺少 ${name}` };
  try {
    return { value: JSON.parse(strFromU8(bytes)) };
  } catch {
    return { error: `${name} 不是合法的 JSON` };
  }
}

/**
 * Validate a backup zip completely before anything touches the database.
 * payloadSchemas: record type code -> zod schema (from the registry). Unknown types are kept as-is.
 * currentSchemaVersion: this build's Dexie schema version; a newer backup is refused.
 */
export function unpackBackup(bytes: Uint8Array, payloadSchemas: Record<string, ZodType>, currentSchemaVersion: number): UnpackResult {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    return { ok: false, errors: ["這不是有效的備份檔(無法解壓縮)"] };
  }

  const errors: string[] = [];
  const manifestJson = parseJson(files["manifest.json"], "manifest.json");
  const dataJson = parseJson(files["data.json"], "data.json");
  if (manifestJson.error) errors.push(manifestJson.error);
  if (dataJson.error) errors.push(dataJson.error);
  if (errors.length) return { ok: false, errors };

  const manifest = manifestSchema.safeParse(manifestJson.value);
  if (!manifest.success) errors.push(...issues("manifest", manifest.error));
  const data = backupDataSchema.safeParse(dataJson.value);
  if (!data.success) errors.push(...issues("data", data.error));
  if (!manifest.success || !data.success) return { ok: false, errors };

  // A backup from a future build may carry fields this one would silently drop on restore.
  if (manifest.data.schemaVersion > currentSchemaVersion) {
    return { ok: false, errors: [`備份來自較新版本的 App(schema ${manifest.data.schemaVersion}),請先更新 App 再還原。`] };
  }

  for (const [table, rows] of [
    ["pets", data.data.pets],
    ["records", data.data.records],
    ["photos", data.data.photos],
    ["schedules", data.data.schedules],
    ["inventory", data.data.inventory],
    ["toys", data.data.toys],
  ] as const) {
    for (const id of duplicateIds(rows)) errors.push(`${table}: id ${id} 重複`);
  }
  const photoIds = new Set(data.data.photos.map((p) => p.id));
  const petIds = new Set(data.data.pets.map((p) => p.id));
  // A device only holds the photos it took or has downloaded; the rest come back through sync after the restore.
  const absentPhotos = new Set<string>();
  data.data.records.forEach((r, i) => {
    if (!petIds.has(r.petId)) errors.push(`records[${i}] (${r.type}): 找不到寵物 ${r.petId}`);
    if (!r.deletedAt) for (const pid of r.photoIds) if (!photoIds.has(pid)) absentPhotos.add(pid);
    // Own-property lookup only: a type like "constructor" must not reach Object.prototype.
    const schema = Object.hasOwn(payloadSchemas, r.type) ? payloadSchemas[r.type] : undefined;
    if (schema) {
      const parsed = schema.safeParse(r.payload);
      if (!parsed.success) errors.push(...issues(`records[${i}] (${r.type}) payload`, parsed.error));
    }
  });
  data.data.schedules.forEach((s, i) => {
    if (!petIds.has(s.petId)) errors.push(`schedules[${i}] (${s.title}): 找不到寵物 ${s.petId}`);
  });
  const scheduleIds = new Set(data.data.schedules.map((s) => s.id));
  data.data.inventory.forEach((it, i) => {
    for (const l of it.links) if (!scheduleIds.has(l.scheduleId)) errors.push(`inventory[${i}] (${it.name}): 找不到排程 ${l.scheduleId}`);
  });
  data.data.toys.forEach((t, i) => {
    if (t.petId !== null && !petIds.has(t.petId)) errors.push(`toys[${i}] (${t.name}): 找不到寵物 ${t.petId}`);
  });

  const photos = new Map<string, Uint8Array>();
  for (const meta of data.data.photos) {
    const entry = files[`photos/${meta.id}.jpg`];
    if (!entry) errors.push(`缺少照片檔 photos/${meta.id}.jpg`);
    else photos.set(meta.id, entry);
  }

  if (errors.length) return { ok: false, errors };
  const warnings = absentPhotos.size > 0 ? [`有 ${absentPhotos.size} 張照片不在備份檔裡(拍照的裝置尚未上傳,或這台裝置還沒下載);還原後登入同步會自動取回。`] : [];
  return { ok: true, bundle: { manifest: manifest.data, data: data.data, photos }, warnings };
}
