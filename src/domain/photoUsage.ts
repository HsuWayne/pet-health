const MB = 1024 * 1024;

/** "12.3 MB"; an absent value (account cache from before M3-B) reads as zero. */
export function formatMb(bytes: number | undefined): string {
  return `${((bytes ?? 0) / MB).toFixed(1)} MB`;
}

/** Share of the quota in use, 0..1, capped at 1; 0 while the quota is unknown. */
export function usageRatio(used: number | undefined, quota: number | undefined): number {
  if (!quota) return 0;
  return Math.min(1, (used ?? 0) / quota);
}
