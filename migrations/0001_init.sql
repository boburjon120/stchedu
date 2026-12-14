-- STCHedu.ai: maʼlumotlar bazasi tuzilmasi
CREATE TABLE IF NOT EXISTS docs (
  col   TEXT NOT NULL,
  id    TEXT NOT NULL,
  data  TEXT NOT NULL,
  u     INTEGER NOT NULL,
  del   INTEGER NOT NULL DEFAULT 0,
  sid   TEXT,
  grade INTEGER,
  subj  TEXT,
  tid   TEXT,
  role  TEXT,
  PRIMARY KEY (col, id)
);
CREATE INDEX IF NOT EXISTS docs_u     ON docs (u);
CREATE INDEX IF NOT EXISTS docs_sid   ON docs (col, sid);
CREATE INDEX IF NOT EXISTS docs_grade ON docs (col, grade);
CREATE INDEX IF NOT EXISTS docs_tid   ON docs (col, tid);
CREATE INDEX IF NOT EXISTS docs_role  ON docs (col, role);
CREATE INDEX IF NOT EXISTS docs_subj  ON docs (col, subj);

CREATE TABLE IF NOT EXISTS creds (
  uid   TEXT PRIMARY KEY,
  login TEXT NOT NULL UNIQUE,
  hash  TEXT NOT NULL,
  weak  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  th     TEXT PRIMARY KEY,
  uid    TEXT NOT NULL,
  exp    INTEGER NOT NULL,
  ctx    TEXT,
  ctx_at INTEGER
);
CREATE INDEX IF NOT EXISTS sessions_uid ON sessions (uid);

CREATE TABLE IF NOT EXISTS usage (
  k   TEXT NOT NULL,
  day TEXT NOT NULL,
  n   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (k, day)
);

CREATE TABLE IF NOT EXISTS blobs (
  id   TEXT PRIMARY KEY,
  mime TEXT,
  data BLOB
);
