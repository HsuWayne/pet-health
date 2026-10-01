import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env";

const GOOGLE_START = "/api/auth/google/start";

/**
 * One counter per client address across the sign-in and invite routes. The binding counts per
 * Cloudflare location and is eventually consistent: it slows brute force, it is not an exact quota.
 */
export const authRateLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  const key = c.req.header("CF-Connecting-IP") ?? "unknown";
  const { success } = await c.env.AUTH_LIMITER.limit({ key });
  if (success) return next();
  // The browser navigates to this route, so it must not land on raw JSON.
  if (c.req.path === GOOGLE_START) return c.redirect(`${c.env.APP_ORIGIN}/more/account?login=rate`, 302);
  return c.json({ error: "rate_limited" }, 429);
};
