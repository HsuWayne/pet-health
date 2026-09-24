-- M3-A: users, households, invites, sessions, sync storage. Timestamps are ISO strings.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  household_id TEXT,
  joined_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX users_household ON users (household_id);

CREATE TABLE households (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  last_rev INTEGER NOT NULL DEFAULT 0,
  ics_token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE invites (
  token TEXT PRIMARY KEY,
  household_id TEXT,
  created_by TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_by TEXT,
  used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX invites_creator ON invites (created_by);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE sync_rows (
  household_id TEXT NOT NULL,
  table_name TEXT NOT NULL,
  id TEXT NOT NULL,
  rev INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  data TEXT NOT NULL,
  PRIMARY KEY (household_id, table_name, id)
);
CREATE INDEX sync_rows_rev ON sync_rows (household_id, rev);

CREATE TABLE sync_unique (
  household_id TEXT NOT NULL,
  key TEXT NOT NULL,
  table_name TEXT NOT NULL,
  id TEXT NOT NULL,
  PRIMARY KEY (household_id, key)
);
CREATE INDEX sync_unique_row ON sync_unique (household_id, table_name, id);
