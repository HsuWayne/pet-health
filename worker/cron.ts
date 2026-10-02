import { sweepChallenges } from "./auth/passkey";
import type { Env } from "./env";
import { sweepPhotos } from "./photos/sweep";

/** Everything the daily cron runs. Settled, not all: one sweep failing must not cut the other short. */
export async function runDailySweeps(env: Env, now: Date): Promise<void> {
  const results = await Promise.allSettled([sweepPhotos(env, now), sweepChallenges(env.DB, now)]);
  // allSettled never rejects, so a failure has to be logged here or the cron run looks clean.
  for (const r of results) if (r.status === "rejected") console.error("daily sweep failed:", r.reason);
}
