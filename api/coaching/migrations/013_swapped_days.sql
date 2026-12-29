-- The swaps that put a workout on its date, the newest first: [{"by":"client"|"trainer","with":id of the other workout or
-- null,"from":date}, ...]. Taking one back takes the first away. Null on its original date, and when a trainer chose the date.
ALTER TABLE workout_occurrences ADD COLUMN swap_json TEXT;
