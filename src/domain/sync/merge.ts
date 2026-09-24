import type { Dirty } from "@/data/types";

export type ApplyDecision = "insert" | "overwrite" | "keepLocal";

/** Pull side of last-writer-wins: a dirty local row survives only if it is strictly newer. */
export function decideApply(local: { dirty: Dirty; updatedAt: string } | undefined, remote: { updatedAt: string }): ApplyDecision {
  if (!local) return "insert";
  if (local.dirty === 0) return "overwrite";
  return Date.parse(local.updatedAt) > Date.parse(remote.updatedAt) ? "keepLocal" : "overwrite";
}
