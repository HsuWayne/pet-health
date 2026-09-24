/** The row as the server stores it: everything but the client-only sync bookkeeping. */
export function stripSyncFields<T extends { dirty?: unknown; rev?: unknown }>(row: T): Omit<T, "dirty" | "rev"> {
  const copy: Record<string, unknown> = { ...row };
  delete copy.dirty;
  delete copy.rev;
  return copy as Omit<T, "dirty" | "rev">;
}
