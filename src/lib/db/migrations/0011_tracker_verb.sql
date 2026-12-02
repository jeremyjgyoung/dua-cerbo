-- The word on a tracker's log button, such as "Watered" or "Start nap".
-- NULL: the plain words, "Log it" and "Start".
ALTER TABLE trackers ADD COLUMN verb TEXT;
