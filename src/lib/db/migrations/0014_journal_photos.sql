-- Photos in the journal: the pictures of a day, kept with that day's entry.
-- A photo is made smaller before it is stored (see src/lib/journal/shrink.ts), so the
-- database stays a size a browser will keep.
-- As recordings are, photos are written outside the change log: they stay on this device
-- until there is a server that can carry files. Removing a photo removes its row.

CREATE TABLE journal_photos (
	id TEXT PRIMARY KEY,
	item_id TEXT NOT NULL REFERENCES all_items (id), -- the journal entry of the day
	mime TEXT NOT NULL,                   -- 'image/jpeg'
	width INTEGER NOT NULL,
	height INTEGER NOT NULL,
	bytes BLOB NOT NULL,
	created_at INTEGER NOT NULL
);
CREATE INDEX journal_photos_by_item ON journal_photos (item_id, created_at);
