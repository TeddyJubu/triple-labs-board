-- Many teams on one server. Every row now belongs to a team; whatever was here before
-- becomes the first team, "Triple Labs", unchanged.

CREATE TABLE teams (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  -- what the team's files in R2 add up to, kept as they are stored and removed
  files_bytes INTEGER NOT NULL DEFAULT 0
);
INSERT INTO teams (id, name, created_at)
  SELECT 'triplelabs', 'Triple Labs', strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE EXISTS (SELECT 1 FROM members);

CREATE TABLE members_v2 (
  team_id    TEXT NOT NULL,
  id         TEXT NOT NULL,
  name       TEXT NOT NULL,
  admin      INTEGER NOT NULL DEFAULT 0,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_seen  TEXT,
  revoked_at TEXT,
  PRIMARY KEY (team_id, id)
);
INSERT INTO members_v2 (team_id, id, name, admin, token_hash, created_at, last_seen, revoked_at)
  SELECT 'triplelabs', id, name, admin, token_hash, created_at, last_seen, revoked_at FROM members;
DROP TABLE members;
ALTER TABLE members_v2 RENAME TO members;

CREATE TABLE records_v2 (
  team_id    TEXT NOT NULL,
  kind       TEXT NOT NULL,
  id         TEXT NOT NULL,
  data       TEXT NOT NULL DEFAULT '{}',
  deleted    INTEGER NOT NULL DEFAULT 0,
  seq        INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY (team_id, kind, id)
) WITHOUT ROWID;
INSERT INTO records_v2 (team_id, kind, id, data, deleted, seq, updated_at, updated_by)
  SELECT 'triplelabs', kind, id, data, deleted, seq, updated_at, updated_by FROM records;
DROP TABLE records;
ALTER TABLE records_v2 RENAME TO records;
CREATE INDEX records_team_seq ON records (team_id, seq);

CREATE TABLE locks_v2 (
  team_id TEXT NOT NULL,
  project TEXT NOT NULL,
  member  TEXT NOT NULL,
  until   INTEGER NOT NULL,
  PRIMARY KEY (team_id, project)
);
INSERT INTO locks_v2 (team_id, project, member, until) SELECT 'triplelabs', project, member, until FROM locks;
DROP TABLE locks;
ALTER TABLE locks_v2 RENAME TO locks;

CREATE TABLE settings_v2 (
  team_id TEXT NOT NULL,
  k       TEXT NOT NULL,
  v       TEXT NOT NULL,
  PRIMARY KEY (team_id, k)
);
INSERT INTO settings_v2 (team_id, k, v) SELECT 'triplelabs', k, v FROM settings;
DROP TABLE settings;
ALTER TABLE settings_v2 RENAME TO settings;

-- new teams per network address per day, to keep sign-ups honest
CREATE TABLE signups (
  ip  TEXT NOT NULL,
  day TEXT NOT NULL,
  n   INTEGER NOT NULL,
  PRIMARY KEY (ip, day)
);
