/** Live photo bytes of one household; deleted-but-not-yet-swept rows do not count. */
export async function photoBytesUsed(db: D1Database, householdId: string): Promise<number> {
  const row = await db
    .prepare("SELECT COALESCE(SUM(byte_size), 0) AS n FROM photos WHERE household_id = ? AND deleted_at IS NULL")
    .bind(householdId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}
