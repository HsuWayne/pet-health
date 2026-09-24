export type PushDecision = "write" | "accepted" | "replaced" | "deduped";

/**
 * Last-writer-wins on the client's updatedAt. A unique key (records.occurrenceKey) already held
 * by a different id wins over everything: two people ticking the same todo keep one record.
 */
export function decidePush(existing: { updatedAt: string } | undefined, incoming: { id: string; updatedAt: string }, uniqueOwnerId: string | undefined): PushDecision {
  if (uniqueOwnerId !== undefined && uniqueOwnerId !== incoming.id) return "deduped";
  if (!existing) return "write";
  const mine = Date.parse(incoming.updatedAt);
  const theirs = Date.parse(existing.updatedAt);
  if (mine > theirs) return "write";
  if (mine === theirs) return "accepted";
  return "replaced";
}
