import type { SessionUser } from "./auth/session";

export interface Env {
  DB: D1Database;
  PHOTOS: KVNamespace;
  ASSETS: { fetch(request: Request): Promise<Response> };
  APP_ORIGIN: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
}

export interface Vars {
  user: SessionUser;
}

export type AppEnv = { Bindings: Env; Variables: Vars };
