import { format } from "date-fns";
import type { PasskeyInfo } from "./types";

/** Second line of a passkey row: "10/05 註冊 · 上次使用 10/12". */
export function passkeyMeta(p: PasskeyInfo): string {
  const day = (iso: string) => format(new Date(iso), "MM/dd");
  return `${day(p.createdAt)} 註冊 · ${p.lastUsedAt ? `上次使用 ${day(p.lastUsedAt)}` : "尚未使用"}`;
}
