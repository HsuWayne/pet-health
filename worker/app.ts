import { Hono } from "hono";
import { decodeBase64Url } from "../src/domain/ics/base64url";
import { deleteAccount, logoutAll } from "./auth/account";
import { googleCallback, googleStart } from "./auth/google";
import { passkeyAuthRoutes, passkeyRoutes } from "./auth/passkey";
import { authRateLimit } from "./auth/rateLimit";
import { clearSessionCookie, deleteSession, loadAccount, requireSession } from "./auth/session";
import type { AppEnv } from "./env";
import { invitePublicRoutes } from "./households/invites";
import { householdRoutes } from "./households/routes";
import { icsResponse } from "./ics/response";
import { icsRoutes } from "./ics/routes";
import { photoRoutes } from "./photos/routes";
import { syncRoutes } from "./sync/routes";

export type App = Hono<AppEnv>;

export function createApp(): App {
  const app = new Hono<AppEnv>();

  app.get("/api/health", (c) => c.json({ ok: true }));
  app.use("/api/auth/*", authRateLimit);
  app.use("/api/invites/*", authRateLimit);
  app.get("/api/me", requireSession, async (c) => c.json(await loadAccount(c.env.DB, c.get("user"))));
  app.delete("/api/me", requireSession, deleteAccount);
  app.route("/api/households", householdRoutes);
  app.route("/api/invites", invitePublicRoutes);
  app.route("/api/sync", syncRoutes);
  app.route("/api/photos", photoRoutes);
  app.route("/api/passkeys", passkeyRoutes);
  app.get("/api/auth/google/start", googleStart);
  app.get("/api/auth/google/callback", googleCallback);
  app.route("/api/auth/passkey", passkeyAuthRoutes);
  app.post("/api/auth/logout", requireSession, async (c) => {
    await deleteSession(c.env.DB, c.get("user").sessionId);
    clearSessionCookie(c);
    return c.body(null, 204);
  });
  app.post("/api/auth/logout-all", requireSession, logoutAll);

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
  app.route("/ics", icsRoutes);

  app.notFound((c) => (c.req.path.startsWith("/api/") ? c.json({ error: "not_found" }, 404) : c.env.ASSETS.fetch(c.req.raw)));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "internal" }, 500);
  });
  return app;
}
