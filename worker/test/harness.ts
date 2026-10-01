import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { createApp } from "../app";
import { createSession } from "../auth/session";
import type { Env } from "../env";

const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations/", import.meta.url));

export interface TestEnv {
  env: Env;
  db: D1Database;
  app: ReturnType<typeof createApp>;
  dispose(): Promise<void>;
}

/** A real D1 (workerd SQLite), KV and rate limiter per test file; every migration is split on ';' and applied in file-name order. */
export async function createTestEnv(opts: { authLimit?: number } = {}): Promise<TestEnv> {
  // Miniflare 5 takes a new config shape; the v4-style options go through its converter.
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: "export default { fetch() { return new Response(null, { status: 404 }); } }",
      d1Databases: { DB: "pet-health-test" },
      kvNamespaces: { PHOTOS: "photos-test" },
      // High by default so one file's many auth requests never trip it; the rate limit test lowers it.
      ratelimits: { AUTH_LIMITER: { namespace_id: "1001", simple: { limit: opts.authLimit ?? 1000, period: 60 } } },
    }),
  );
  const db = (await mf.getD1Database("DB")) as unknown as D1Database;
  const sql = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(join(MIGRATIONS_DIR, f), "utf8"))
    .join("\n")
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  const statements = sql.split(";").map((s) => s.trim()).filter(Boolean);
  await db.batch(statements.map((s) => db.prepare(s)));
  const bindings = (await mf.getBindings()) as unknown as { AUTH_LIMITER: RateLimit };
  const env: Env = {
    DB: db,
    PHOTOS: (await mf.getKVNamespace("PHOTOS")) as unknown as KVNamespace,
    AUTH_LIMITER: bindings.AUTH_LIMITER,
    ASSETS: { fetch: async () => new Response("asset", { status: 200 }) },
    APP_ORIGIN: "http://localhost:5173",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-secret",
    ADMIN_EMAILS: "*",
  };
  return { env, db, app: createApp(), dispose: () => mf.dispose() };
}

/** Reads the `session=` value out of a Set-Cookie header. */
export function sessionCookieFrom(res: Response): string {
  const header = res.headers.get("set-cookie") ?? "";
  const m = /(?:^|,\s*)session=([^;]+)/.exec(header);
  if (!m) throw new Error(`no session cookie in: ${header}`);
  return m[1];
}

export async function seedUser(db: D1Database, u: { id: string; sub?: string; email?: string; name?: string; householdId?: string }): Promise<void> {
  await db
    .prepare("INSERT INTO users (id, google_sub, email, display_name, household_id, joined_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(u.id, u.sub ?? `sub-${u.id}`, u.email ?? `${u.id}@example.com`, u.name ?? u.id, u.householdId ?? null, u.householdId ? "2026-09-01T00:00:00.000Z" : null, "2026-09-01T00:00:00.000Z")
    .run();
}

export async function signedInHeaders(db: D1Database, userId: string): Promise<{ Cookie: string }> {
  return { Cookie: `session=${await createSession(db, userId)}` };
}

/** Reads one cookie's value out of a Set-Cookie header. */
export function cookieFrom(res: Response, name: string): string {
  const header = res.headers.get("set-cookie") ?? "";
  const m = new RegExp(`(?:^|,\\s*)${name}=([^;]+)`).exec(header);
  if (!m) throw new Error(`no ${name} cookie in: ${header}`);
  return m[1];
}
