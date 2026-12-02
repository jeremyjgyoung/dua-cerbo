-- Spaces: one person can keep several, such as Personal and Work. Each has its own to-dos,
-- notes, journal, calendar, saved items, inbox and tags. Every item is in exactly one space.
--
-- The table of items is now `all_items`. `items` is a view of it that holds only the space that
-- is open, so every question the app already asks stays inside that space without being changed,
-- and a new question is inside it too unless it asks `all_items` on purpose.
-- Rows are written to `all_items` (the write path in src/lib/db/tx.ts does this).
-- A later migration that adds a column to `all_items` must drop the view and make it again.

CREATE TABLE spaces (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	position REAL NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	deleted_at INTEGER
) WITHOUT ROWID;

-- Everything that exists goes into a first space. It can be renamed.
INSERT INTO spaces (id, name, position, created_at)
VALUES (
	lower(
		hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-'
		|| substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))
	),
	'Personal',
	1,
	CAST(unixepoch('subsec') * 1000 AS INTEGER)
);

-- The space that is open on this device.
INSERT INTO meta (key, value) SELECT 'space', id FROM spaces;

ALTER TABLE items ADD COLUMN space_id TEXT REFERENCES spaces (id);
UPDATE items SET space_id = (SELECT value FROM meta WHERE key = 'space');

DROP INDEX items_by_kind;
ALTER TABLE items RENAME TO all_items;
CREATE INDEX items_by_space ON all_items (space_id, kind, deleted_at, updated_at);

CREATE TRIGGER items_need_space BEFORE INSERT ON all_items WHEN new.space_id IS NULL BEGIN
	SELECT RAISE (ABORT, 'An item needs a space.');
END;

CREATE VIEW items AS
SELECT * FROM all_items WHERE space_id = (SELECT value FROM meta WHERE key = 'space');

-- The search index reads the text of a hit from the table it was made for. It was made for
-- `items`, which is now only one space, so it is made again for the whole table.
DROP TABLE items_fts;
CREATE VIRTUAL TABLE items_fts USING fts5 (
	title,
	body,
	content = 'all_items',
	content_rowid = 'n',
	prefix = '2 3',
	tokenize = 'unicode61 remove_diacritics 2'
);
INSERT INTO items_fts (items_fts) VALUES ('rebuild');

-- The journal has one entry for each day in each space, so a day is no longer unique in the
-- table. A table cannot be changed in place to take that rule away, so it is rebuilt.
CREATE TABLE journals_new (
	item_id TEXT PRIMARY KEY REFERENCES all_items (id),
	day TEXT NOT NULL
) WITHOUT ROWID;
INSERT INTO journals_new (item_id, day) SELECT item_id, day FROM journals;
DROP TABLE journals;
ALTER TABLE journals_new RENAME TO journals;
CREATE INDEX journals_by_day ON journals (day);
