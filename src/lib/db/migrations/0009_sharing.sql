-- Sharing, in every shape it can take. A share is with one person, and it says three things:
--   what:  one item (`item_id`), or a whole space (`space_id`). Exactly one of the two is set.
--          A share of an item covers what is in it: the steps of a project or of a to-do,
--          and the to-dos written in a note.
--   role:  'edit' (you both change it) or 'view' (the other side can only read it).
--   whose: `from_me` is 1 when it is yours and the person may see it. It is 0 when it is the
--          person's and they share it with you. Then `role` is what you can do.
-- The table is still empty until accounts exist. Access is decided here and nowhere else.
-- No other table points at `shares`, so it can be made again with foreign keys on.

CREATE TABLE shares_new (
	id TEXT PRIMARY KEY,
	item_id TEXT REFERENCES all_items (id),
	space_id TEXT REFERENCES spaces (id),
	person_id TEXT NOT NULL REFERENCES people (id),
	role TEXT NOT NULL DEFAULT 'view' CHECK (role IN ('view', 'edit')),
	from_me INTEGER NOT NULL DEFAULT 1 CHECK (from_me IN (0, 1)),
	created_at INTEGER NOT NULL,
	deleted_at INTEGER,
	CHECK ((item_id IS NULL) <> (space_id IS NULL))
) WITHOUT ROWID;

INSERT INTO shares_new (id, item_id, person_id, role, created_at, deleted_at)
SELECT id, item_id, person_id, role, created_at, deleted_at FROM shares;

DROP TABLE shares;
ALTER TABLE shares_new RENAME TO shares;
CREATE INDEX shares_by_item ON shares (item_id);
CREATE INDEX shares_by_space ON shares (space_id);
