-- Triple Labs Board sync: people, shared records, a change counter, agent locks, settings.

CREATE TABLE members (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  admin      INTEGER NOT NULL DEFAULT 0,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_seen  TEXT,
  revoked_at TEXT
);

-- Every shared thing is one record: a task, a note, a credentials link, an agent source...
-- `data` is JSON. `seq` goes up on every change, so a client asks for "everything after N".
CREATE TABLE records (
  kind       TEXT NOT NULL,
  id         TEXT NOT NULL,
  data       TEXT NOT NULL DEFAULT '{}',
  deleted    INTEGER NOT NULL DEFAULT 0,
  seq        INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY (kind, id)
) WITHOUT ROWID;
CREATE INDEX records_seq ON records (seq);

CREATE TABLE counter (
  id  INTEGER PRIMARY KEY CHECK (id = 1),
  seq INTEGER NOT NULL
);
INSERT INTO counter (id, seq) VALUES (1, 0);

-- One person at a time can have a project's agent working on a message.
CREATE TABLE locks (
  project TEXT PRIMARY KEY,
  member  TEXT NOT NULL,
  until   INTEGER NOT NULL
);

CREATE TABLE settings (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);
