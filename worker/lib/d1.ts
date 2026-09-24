/** D1 allows 100 bound parameters per statement; IN (...) lists are split into chunks. */
export function chunkIn<T>(items: T[], size = 90): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function placeholders(n: number): string {
  return Array.from({ length: n }, () => "?").join(",");
}
