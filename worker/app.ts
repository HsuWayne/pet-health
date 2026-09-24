import { Hono } from "hono";
import { decodeBase64Url } from "../src/domain/ics/base64url";
import type { AppEnv } from "./env";

export type App = Hono<AppEnv>;

const ICS_HEADERS = {
  "Content-Type": "text/calendar; charset=utf-8",
  "Content-Disposition": 'inline; filename="pet-health.ics"',
  "Cache-Control": "no-store",
};

export function icsResponse(ics: string): Response {
  return new Response(ics, { headers: ICS_HEADERS });
}

export function createApp(): App {
  const app = new Hono<AppEnv>();

  app.get("/api/health", (c) => c.json({ ok: true }));

  // M2: stateless echo for guests; the whole calendar travels in the query string.
  app.get("/ics", (c) => {
    const d = c.req.query("d");
    if (!d) return c.text("missing d", 400);
    try {
      return icsResponse(decodeBase64Url(d));
    } catch {
      return c.text("bad d", 400);
    }
  });

  app.notFound((c) => (c.req.path.startsWith("/api/") ? c.json({ error: "not_found" }, 404) : c.env.ASSETS.fetch(c.req.raw)));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "internal", message: err.message }, 500);
  });
  return app;
}
