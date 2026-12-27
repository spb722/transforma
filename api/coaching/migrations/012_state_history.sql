-- Saving without erasing another device's work: docs/SYNC.md. Times are milliseconds.
-- Never released in another form: a database made by an earlier commit of its branch has to be deleted.
-- What the state file of a person should hold, and the write that is on its way. `coach_off_at`: a
-- Coach consent from before then does not count; `pending_off` is the same for that write.
CREATE TABLE state_files (
  user_id TEXT PRIMARY KEY,
  rev TEXT,
  file_hash TEXT,
  pending_rev TEXT,
  pending_hash TEXT,
  pending_op TEXT,
  pending_off INTEGER NOT NULL DEFAULT 0,
  coach_off_at INTEGER NOT NULL DEFAULT 0
);

-- Earlier states, used only as the base of a save. `coach` is apart so it can be forgotten.
CREATE TABLE state_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  rev TEXT NOT NULL UNIQUE,
  replaced_at INTEGER,
  size INTEGER NOT NULL,
  body BLOB NOT NULL,
  coach BLOB
);
CREATE INDEX state_versions_person ON state_versions(user_id, id);
CREATE INDEX state_versions_age ON state_versions(replaced_at);

-- The IDs of versions dropped because of their age, number or size, without their content: the state of
-- now was made from them. Any other version that is not here is unknown.
CREATE TABLE state_old_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  rev TEXT NOT NULL UNIQUE
);
CREATE INDEX state_old_versions_person ON state_old_versions(user_id);

-- What a save removed or did not use, and what old pages sent. `pending`: belongs to the write that
-- is on its way, and counts only when that is confirmed. A damaged file is one text, all of it in
-- `coach`, because Coach data cannot be told apart in it. Only for a copy of an old page: `session` is
-- the hash of its cookie, `proven` the tag of the account in its _rev ('' without one),
-- `parts` a short hash of each record in it, to see whether another copy has all of it.
CREATE TABLE state_displaced (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  reason TEXT NOT NULL,
  hash TEXT NOT NULL,
  size INTEGER NOT NULL,
  workouts INTEGER NOT NULL DEFAULT 0,
  body BLOB,
  coach BLOB,
  pending INTEGER NOT NULL DEFAULT 0,
  session TEXT,
  proven TEXT NOT NULL DEFAULT '',
  parts BLOB,
  UNIQUE (user_id, hash, pending)
);
CREATE INDEX state_displaced_person ON state_displaced(user_id, at);
CREATE INDEX state_displaced_age ON state_displaced(at);

-- Saves already done, so that a repeated one is recognised.
CREATE TABLE state_ops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  op TEXT NOT NULL,
  at INTEGER NOT NULL,
  body_hash TEXT NOT NULL,
  size INTEGER NOT NULL,
  clashes TEXT NOT NULL,
  UNIQUE (user_id, op)
);
CREATE INDEX state_ops_age ON state_ops(at);
