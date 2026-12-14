// Avtomatik yaratilgan (build_server.py) — migrations/0001_init.sql bilan bir xil
export const SCHEMA = [
 "CREATE TABLE IF NOT EXISTS docs (\n  col   TEXT NOT NULL,\n  id    TEXT NOT NULL,\n  data  TEXT NOT NULL,\n  u     INTEGER NOT NULL,\n  del   INTEGER NOT NULL DEFAULT 0,\n  sid   TEXT,\n  grade INTEGER,\n  subj  TEXT,\n  tid   TEXT,\n  role  TEXT,\n  PRIMARY KEY (col, id)\n)",
 "CREATE INDEX IF NOT EXISTS docs_u     ON docs (u)",
 "CREATE INDEX IF NOT EXISTS docs_sid   ON docs (col, sid)",
 "CREATE INDEX IF NOT EXISTS docs_grade ON docs (col, grade)",
 "CREATE INDEX IF NOT EXISTS docs_tid   ON docs (col, tid)",
 "CREATE INDEX IF NOT EXISTS docs_role  ON docs (col, role)",
 "CREATE INDEX IF NOT EXISTS docs_subj  ON docs (col, subj)",
 "CREATE TABLE IF NOT EXISTS creds (\n  uid   TEXT PRIMARY KEY,\n  login TEXT NOT NULL UNIQUE,\n  hash  TEXT NOT NULL,\n  weak  INTEGER NOT NULL DEFAULT 0\n)",
 "CREATE TABLE IF NOT EXISTS sessions (\n  th     TEXT PRIMARY KEY,\n  uid    TEXT NOT NULL,\n  exp    INTEGER NOT NULL,\n  ctx    TEXT,\n  ctx_at INTEGER\n)",
 "CREATE INDEX IF NOT EXISTS sessions_uid ON sessions (uid)",
 "CREATE TABLE IF NOT EXISTS usage (\n  k   TEXT NOT NULL,\n  day TEXT NOT NULL,\n  n   INTEGER NOT NULL DEFAULT 0,\n  PRIMARY KEY (k, day)\n)",
 "CREATE TABLE IF NOT EXISTS blobs (\n  id   TEXT PRIMARY KEY,\n  mime TEXT,\n  data BLOB\n)",
 "CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)"
];
