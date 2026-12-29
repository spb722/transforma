-- What a person answers about themselves. Only they ever get this row to see.
CREATE TABLE own_details (
  user_id TEXT PRIMARY KEY,
  content_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
-- The answers inside one coaching, for the client and their trainer, until it ends. Version 0 without content: the trainer has asked, nobody has answered.
CREATE TABLE client_details (
  relationship_id TEXT PRIMARY KEY REFERENCES client_relationships(id) ON DELETE CASCADE,
  content_json TEXT,
  filled_by TEXT CHECK(filled_by IN ('client','trainer','both')),
  version INTEGER NOT NULL DEFAULT 0,
  asked_at TEXT,
  -- When a condition that stops suggested numbers was last added, and when the weight and the food last changed.
  care_at TEXT,
  weight_at TEXT,
  food_at TEXT,
  updated_at TEXT NOT NULL
);
