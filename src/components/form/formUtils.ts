import type { RecordForm } from "@/record-types/types";

export function toNumberOrUndefined(v: unknown): number | undefined {
  if (v === "" || v === null || v === undefined) return undefined;
  const n = Number(v);
  return Number.isNaN(n) ? undefined : n;
}

export function toIntOrUndefined(v: unknown): number | undefined {
  const n = toNumberOrUndefined(v);
  return n === undefined ? undefined : Math.trunc(n);
}

export function roundTo1(v: unknown): number | undefined {
  const n = toNumberOrUndefined(v);
  return n === undefined ? undefined : Math.round(n * 10) / 10;
}

export function emptyToUndefined(v: unknown): unknown {
  return typeof v === "string" && v.trim() === "" ? undefined : v;
}

export function payloadError(form: RecordForm, key: string): string | undefined {
  return form.getFieldState(`payload.${key}`, form.formState).error?.message;
}
