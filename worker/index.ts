// Cloudflare Worker in front of the static assets.
// SPIKE: `/ics?d=<base64url ics>` echoes the calendar back as text/calendar so
// `webcal://` subscriptions and direct opens have a real URL to point at.
// Stateless: the whole file travels in the query string.

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/ics") {
      const d = url.searchParams.get("d");
      if (!d) return new Response("missing d", { status: 400 });
      let bytes: Uint8Array;
      try {
        bytes = fromBase64Url(d);
      } catch {
        return new Response("bad d", { status: 400 });
      }
      return new Response(new TextDecoder().decode(bytes), {
        headers: {
          "Content-Type": "text/calendar; charset=utf-8",
          "Content-Disposition": 'inline; filename="pet-health.ics"',
          "Cache-Control": "no-store",
        },
      });
    }
    return env.ASSETS.fetch(request);
  },
};
