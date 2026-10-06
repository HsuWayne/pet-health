import type { ZodType } from "zod";
import type { PetRecord, Species } from "@/data/types";
import type { RecordTypeDef } from "./types";

const registry = new Map<string, RecordTypeDef>();

export function registerRecordType<P extends Record<string, unknown>>(def: RecordTypeDef<P>): void {
  if (registry.has(def.code)) throw new Error(`Duplicate record type: ${def.code}`);
  registry.set(def.code, def as unknown as RecordTypeDef);
}

export function getRecordType(code: string): RecordTypeDef | undefined {
  return registry.get(code);
}

export function listRecordTypes(species?: Species): RecordTypeDef[] {
  const all = [...registry.values()];
  return species ? all.filter((d) => d.species.includes(species)) : all;
}

export function payloadSchemasByCode(): Record<string, ZodType> {
  return Object.fromEntries([...registry.values()].map((d) => [d.code, d.payloadSchema]));
}

/**
 * What ticking a schedule with this payloadTemplate would record, as the type's summary;
 * undefined when there is no template or it no longer fits the type's schema.
 */
export function templateSummary(def: RecordTypeDef, template: Record<string, unknown> | undefined): string | undefined {
  if (!template) return undefined;
  const parsed = def.payloadSchema.safeParse({ ...def.defaultPayload, ...template });
  if (!parsed.success) return undefined;
  return def.summary({ payload: parsed.data } as PetRecord);
}

/** Test only. */
export function _resetRegistry(): void {
  registry.clear();
}
