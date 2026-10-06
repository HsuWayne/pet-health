import type { PetRecord } from "@/data/types";

/** Distinct trimmed string values of one payload field, in the order first seen (pass the newest record first). */
export function recentValues(records: PetRecord[], field: string, limit = 8): string[] {
  const seen = new Set<string>();
  for (const r of records) {
    const v = (r.payload as Record<string, unknown> | undefined)?.[field];
    if (typeof v !== "string" || !v.trim()) continue;
    seen.add(v.trim());
    if (seen.size >= limit) break;
  }
  return [...seen];
}
