-- M3-B: photo metadata and quota accounting. Bytes live in the PHOTOS KV namespace under photo/<household_id>/<id>.
-- created_at is the client's createdAt; deleted_at is set by the sweep or by household deletion,
-- and the daily cron deletes the KV value first, then the row.
CREATE TABLE photos (
  household_id TEXT NOT NULL,
  id TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  uploaded_at TEXT NOT NULL,
  deleted_at TEXT,
  PRIMARY KEY (household_id, id)
);
CREATE INDEX photos_deleted ON photos (deleted_at);
