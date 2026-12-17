-- Voice capture: the recording of a capture that was spoken.
-- A recording waits with its capture in the inbox, so the words can be checked against the sound.
-- It stays on this device: it is written outside the change log, so sync will not carry it.

CREATE TABLE recordings (
	item_id TEXT PRIMARY KEY REFERENCES all_items (id),
	mime TEXT NOT NULL,                   -- 'audio/webm;codecs=opus', as the browser recorded it
	duration_ms INTEGER NOT NULL,
	audio BLOB NOT NULL
);

-- When the capture gets a kind, or is discarded, only the words are kept.
CREATE TRIGGER recordings_placed AFTER UPDATE OF kind, deleted_at ON all_items
WHEN new.kind <> 'capture' OR new.deleted_at IS NOT NULL BEGIN
	DELETE FROM recordings WHERE item_id = new.id;
END;
