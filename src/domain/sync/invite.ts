const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** A pasted invite link or the token by itself. */
export function extractInviteToken(text: string): string | null {
  const trimmed = text.trim();
  if (TOKEN.test(trimmed)) return trimmed;
  const m = /\/join\/([A-Za-z0-9_-]{43})(?:[/?#]|$)/.exec(trimmed);
  return m ? m[1] : null;
}
