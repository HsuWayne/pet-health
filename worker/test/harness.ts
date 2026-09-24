import { readFileSync } from "node:fs";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { createApp } from "../app";
import { createSession } from "../auth/session";
import type { Env } from "../env";

const MIGRATION = new URL("../migrations/0001_init.sql", import.meta.url);

export interface TestEnv {
  env: Env;
  db: D1Database;
  app: ReturnType<typeof createApp>;
  dispose(): Promise<void>;
}

/** A real D1 (workerd SQLite) per test file; the migration is split on ';' and applied as a batch. */
export async function createTestEnv(): Promise<TestEnv> {
  // Miniflare 5 takes a new config shape; the v4-style options go through its converter.
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: "export default { fetch() { return new Response(null, { status: 404 }); } }",
      d1Databases: { DB: "pet-health-test" },
    }),
  );
  const db = (await mf.getD1Database("DB")) as unknown as D1Database;
  const sql = readFileSync(MIGRATION, "utf8")
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  const statements = sql.split(";").map((s) => s.trim()).filter(Boolean);
  await db.batch(statements.map((s) => db.prepare(s)));
  const env: Env = {
    DB: db,
    ASSETS: { fetch: async () => new Response("asset", { status: 200 }) },
    APP_ORIGIN: "http://localhost:5173",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-secret",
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
