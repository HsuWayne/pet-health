import { sweepChallenges } from "./auth/passkey";
import type { Env } from "./env";
import { sweepPhotos } from "./photos/sweep";

/** Everything the daily cron runs. Settled, not all: one sweep failing must not cut the other short. */
export function runDailySweeps(env: Env, now: Date): Promise<unknown> {
  return Promise.allSettled([sweepPhotos(env, now), sweepChallenges(env.DB, now)]);
}
