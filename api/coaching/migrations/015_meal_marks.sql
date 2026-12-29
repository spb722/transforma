-- What a client tells about one meal of one day. Without a kind it was taken back: the row stays, so that an older tap that arrives late cannot return.
CREATE TABLE meal_marks (
  relationship_id TEXT NOT NULL REFERENCES client_relationships(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  meal_id TEXT NOT NULL,
  kind TEXT CHECK (kind IN ('ate','other','skip')),
  note TEXT NOT NULL DEFAULT '',
  items_json TEXT NOT NULL DEFAULT '[]',
  -- What the diet had for this meal when it was marked. A later diet does not change it.
  planned_json TEXT,
  -- When it was tapped, on the client's device.
  at TEXT NOT NULL,
  PRIMARY KEY (relationship_id, date, meal_id)
);
CREATE TABLE meal_settings (
  relationship_id TEXT PRIMARY KEY REFERENCES client_relationships(id) ON DELETE CASCADE,
  reminder INTEGER NOT NULL DEFAULT 0,
  reminded_on TEXT,
  -- The days of the signs that the trainer has seen: {"missed:dinner":["2026-12-29", ...], "quiet:quiet":[last marked day]}.
  seen_json TEXT NOT NULL DEFAULT '{}'
);
