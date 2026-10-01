// Cloudflare Worker: Hono handles /api/* and the calendar feeds, everything else is a static asset;
// the daily cron sweeps photos nothing references any more and WebAuthn challenges nobody used.
import { createApp } from "./app";
import { sweepChallenges } from "./auth/passkey";
import type { Env } from "./env";
import { sweepPhotos } from "./photos/sweep";

const app = createApp();

export default {
  fetch: app.fetch,
  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    const now = new Date();
    ctx.waitUntil(sweepPhotos(env, now));
    ctx.waitUntil(sweepChallenges(env.DB, now));
  },
};
