import type { SessionUser } from "./auth/session";

export interface Env {
  DB: D1Database;
  PHOTOS: KVNamespace;
  AUTH_LIMITER: RateLimit;
  ASSETS: { fetch(request: Request): Promise<Response> };
  APP_ORIGIN: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  /** Comma-separated emails that may create a household without an invite; "*" lets anyone. Set with `wrangler secret put`. */
  ADMIN_EMAILS?: string;
}

export interface Vars {
  user: SessionUser;
}

export type AppEnv = { Bindings: Env; Variables: Vars };
