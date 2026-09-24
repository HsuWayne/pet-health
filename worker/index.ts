// Cloudflare Worker in front of the static assets.
// `/ics?d=<base64url ics>` echoes the calendar back as text/calendar so a
// `webcal://` subscription (iOS Calendar) or an https feed (Google Calendar)
// has a real URL to fetch. Stateless: the whole file travels in the query string.
// M3 replaces this with a fixed per-household feed that updates by itself.
import { decodeBase64Url } from "../src/domain/ics/base64url";

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/ics") {
      const d = url.searchParams.get("d");
      if (!d) return new Response("missing d", { status: 400 });
      let ics: string;
      try {
        ics = decodeBase64Url(d);
      } catch {
        return new Response("bad d", { status: 400 });
      }
      return new Response(ics, {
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
