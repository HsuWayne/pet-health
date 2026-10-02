import type { PetRecord } from "@/data/types";

/** Distinct friend names from friend records, in the order first seen (pass the newest record first). */
export function friendNames(records: PetRecord[]): string[] {
  const seen = new Set<string>();
  for (const r of records) {
    const names = (r.payload as { names?: unknown } | undefined)?.names;
    if (!Array.isArray(names)) continue;
    for (const n of names) {
      if (typeof n === "string" && n.trim()) seen.add(n.trim());
    }
  }
  return [...seen];
}
