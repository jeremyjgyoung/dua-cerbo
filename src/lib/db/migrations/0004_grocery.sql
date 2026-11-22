-- The grocery list. A thing to get is an item of kind 'grocery'. It has no to-do row:
-- it is on the list, in the basket, or cleared away, and it never counts as a task of a day.
-- A thing that was cleared is kept, so adding "eggs" again finds it and remembers its section.

CREATE TABLE grocery_items (
	item_id TEXT PRIMARY KEY REFERENCES items (id),
	name_key TEXT NOT NULL,               -- the name in lower case, to find "Eggs" when "eggs" is added again
	amount REAL,                          -- NULL: no amount
	unit TEXT NOT NULL DEFAULT '',        -- 'g', 'l', 'bag', or '' for a plain count
	section TEXT NOT NULL,                -- the part of the store it is in, such as 'Produce'
	got_at INTEGER,                       -- when it went into the basket
	cleared_at INTEGER                    -- when the basket was cleared
) WITHOUT ROWID;
CREATE INDEX grocery_items_by_name ON grocery_items (name_key);

-- Why a thing is on the list: added by hand (no recipe), or one row for each recipe that needs it.
-- The amount on the list is the sum of these rows.
CREATE TABLE grocery_sources (
	id TEXT PRIMARY KEY,
	item_id TEXT NOT NULL REFERENCES items (id),
	recipe_item_id TEXT REFERENCES items (id), -- the note or saved item the recipe is in, if it is in one
	recipe_title TEXT NOT NULL DEFAULT '',     -- '' for a thing added by hand
	serves INTEGER,
	amount REAL,
	unit TEXT NOT NULL DEFAULT '',
	created_at INTEGER NOT NULL,
	deleted_at INTEGER
) WITHOUT ROWID;
CREATE INDEX grocery_sources_by_item ON grocery_sources (item_id);

-- Stores the person added. Whole Foods, Costco and "my own order" are built in.
CREATE TABLE stores (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	position REAL NOT NULL DEFAULT 0,
	deleted_at INTEGER
) WITHOUT ROWID;

-- The order of the sections in one store, when the person changed it or added the store.
-- A built-in store with no rows here has its usual order.
CREATE TABLE store_sections (
	store_id TEXT NOT NULL,
	section TEXT NOT NULL,
	position REAL NOT NULL,
	PRIMARY KEY (store_id, section)
) WITHOUT ROWID;
