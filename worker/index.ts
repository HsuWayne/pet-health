// Cloudflare Worker: Hono handles /api/* and the calendar feeds, everything else is a static asset;
// the daily cron sweeps photos nothing references any more and WebAuthn challenges nobody used.
import { createApp } from "./app";
import { runDailySweeps } from "./cron";
import type { Env } from "./env";

const app = createApp();

export default {
  fetch: app.fetch,
  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(runDailySweeps(env, new Date()));
  },
};
