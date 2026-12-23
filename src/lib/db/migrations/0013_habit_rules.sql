-- A habit's repeat rule can be changed. The days before the change keep the rule they had,
-- so a day that was done stays done and a day that was not due is not counted as missed.
-- `repeat` is the rule of now. `repeat_before` holds the earlier rules, the oldest first,
-- each with the last day it was in force: [{"until":"2026-12-20","repeat":"daily"}]

ALTER TABLE todos ADD COLUMN repeat_before TEXT;
