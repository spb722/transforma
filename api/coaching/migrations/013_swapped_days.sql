-- The swap that put a workout on its date: {"by":"client"|"trainer","with":id of the other workout or null,"from":date}.
-- Null when something else decided the date since, or when the swap was taken back.
ALTER TABLE workout_occurrences ADD COLUMN swap_json TEXT;
