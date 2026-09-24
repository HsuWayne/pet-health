/** 32 random bytes as base64url (43 chars): session ids, invite tokens, ics tokens. */
export function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function nowIso(): string {
  return new Date().toISOString();
}
