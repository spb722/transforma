-- The day a workout plan was sent after a time without one: rest days count from its first workout. Null when there was no such time.
ALTER TABLE plan_assignments ADD COLUMN since TEXT;
