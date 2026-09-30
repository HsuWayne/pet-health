// Cloudflare Worker: Hono handles /api/* and the calendar feeds, everything else is a static asset;
// the daily cron sweeps photos nothing references any more.
import { createApp } from "./app";
import type { Env } from "./env";
import { sweepPhotos } from "./photos/sweep";

const app = createApp();

export default {
  fetch: app.fetch,
  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(sweepPhotos(env, new Date()));
  },
};
