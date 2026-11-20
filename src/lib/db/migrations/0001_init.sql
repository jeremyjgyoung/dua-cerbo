-- Dua Cerbo, first schema.
-- One shared `items` table plus a small table for each kind, so tags, people,
-- links, search, the inbox and the change log all work on one ID.
-- Days are local dates as 'YYYY-MM-DD'. Times of day are 'HH:MM'. Timestamps are integer milliseconds.
-- Nothing is ever removed: a delete sets `deleted_at`.

CREATE TABLE meta (
	key TEXT PRIMARY KEY,
	value TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE items (
	n INTEGER PRIMARY KEY,                -- local only; the search index needs a stable integer
	id TEXT NOT NULL UNIQUE,              -- UUID v7, made on the device
	kind TEXT NOT NULL CHECK (kind IN ('todo', 'event', 'journal', 'note', 'saved', 'capture')),
	title TEXT NOT NULL DEFAULT '',
	body TEXT NOT NULL DEFAULT '',        -- Markdown
	parent_id TEXT REFERENCES items (id), -- a to-do written inside a note
	owner_id TEXT,                        -- reserved for accounts; NULL means "you"
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	deleted_at INTEGER
);
CREATE INDEX items_by_kind ON items (kind, deleted_at, updated_at);

CREATE TABLE todos (
	item_id TEXT PRIMARY KEY REFERENCES items (id),
	done_at INTEGER,
	due_day TEXT,                         -- NULL means "someday"
	due_time TEXT,
	duration_min INTEGER,
	repeat TEXT,                          -- NULL: a plain to-do. Otherwise it is a habit: 'daily', 'weekdays' or 'weekly:1,3,5' (1 is Monday)
	position REAL NOT NULL DEFAULT 0
) WITHOUT ROWID;
CREATE INDEX todos_by_day ON todos (due_day);

-- One row for each day a habit was done or skipped. A past due day with no row (or an 'open' row) is a missed day.
CREATE TABLE habit_days (
	item_id TEXT NOT NULL REFERENCES items (id),
	day TEXT NOT NULL,
	state TEXT NOT NULL CHECK (state IN ('done', 'skipped', 'open')), -- 'open' means a tick was taken back
	at INTEGER NOT NULL,
	PRIMARY KEY (item_id, day)
) WITHOUT ROWID;

CREATE TABLE events (
	item_id TEXT PRIMARY KEY REFERENCES items (id),
	day TEXT NOT NULL,
	time TEXT,                            -- NULL means all day
	duration_min INTEGER
) WITHOUT ROWID;
CREATE INDEX events_by_day ON events (day);

CREATE TABLE journals (
	item_id TEXT PRIMARY KEY REFERENCES items (id),
	day TEXT NOT NULL UNIQUE              -- one entry for each day
) WITHOUT ROWID;

CREATE TABLE media (
	item_id TEXT PRIMARY KEY REFERENCES items (id),
	url TEXT,
	media_kind TEXT NOT NULL DEFAULT 'link' CHECK (media_kind IN ('link', 'article', 'video', 'podcast', 'book', 'image', 'file')),
	length_text TEXT,
	status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'going', 'done')),
	thumb_url TEXT
) WITHOUT ROWID;

CREATE TABLE tags (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL UNIQUE COLLATE NOCASE,
	created_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE item_tags (
	item_id TEXT NOT NULL REFERENCES items (id),
	tag_id TEXT NOT NULL REFERENCES tags (id),
	deleted_at INTEGER,
	PRIMARY KEY (item_id, tag_id)
) WITHOUT ROWID;
CREATE INDEX item_tags_by_tag ON item_tags (tag_id);

-- People in your own list. A mention links an item to a person. It gives that person no access.
CREATE TABLE people (
	id TEXT PRIMARY KEY,
	handle TEXT NOT NULL UNIQUE COLLATE NOCASE,
	name TEXT NOT NULL,
	email TEXT,
	account_id TEXT,                      -- reserved for accounts
	created_at INTEGER NOT NULL,
	deleted_at INTEGER
) WITHOUT ROWID;

CREATE TABLE item_people (
	item_id TEXT NOT NULL REFERENCES items (id),
	person_id TEXT NOT NULL REFERENCES people (id),
	deleted_at INTEGER,
	PRIMARY KEY (item_id, person_id)
) WITHOUT ROWID;
CREATE INDEX item_people_by_person ON item_people (person_id);

-- What is shared with whom. Empty until accounts exist. Access is decided here and nowhere else.
CREATE TABLE shares (
	id TEXT PRIMARY KEY,
	item_id TEXT NOT NULL REFERENCES items (id),
	person_id TEXT NOT NULL REFERENCES people (id),
	role TEXT NOT NULL DEFAULT 'view' CHECK (role IN ('view', 'edit')),
	created_at INTEGER NOT NULL,
	deleted_at INTEGER
) WITHOUT ROWID;
CREATE INDEX shares_by_item ON shares (item_id);

CREATE TABLE links (
	id TEXT PRIMARY KEY,
	from_id TEXT NOT NULL REFERENCES items (id),
	to_id TEXT NOT NULL REFERENCES items (id),
	created_at INTEGER NOT NULL,
	deleted_at INTEGER
) WITHOUT ROWID;
CREATE INDEX links_from ON links (from_id);
CREATE INDEX links_to ON links (to_id);

-- One row for each new row and for each changed field.
-- The to-do history and the calendar's Activity mode read it now. Sync reads it later.
CREATE TABLE change_log (
	seq INTEGER PRIMARY KEY AUTOINCREMENT,
	item_id TEXT,
	tbl TEXT NOT NULL,
	row_id TEXT NOT NULL,
	op TEXT NOT NULL CHECK (op IN ('insert', 'update')),
	col TEXT,                             -- NULL for an insert
	value TEXT,                           -- JSON
	at INTEGER NOT NULL,
	device_id TEXT NOT NULL,
	pushed_at INTEGER
);
CREATE INDEX change_log_by_item ON change_log (item_id, at);
CREATE INDEX change_log_by_time ON change_log (at);

-- Full-text search on title and body, kept in step by triggers.
CREATE VIRTUAL TABLE items_fts USING fts5 (
	title,
	body,
	content = 'items',
	content_rowid = 'n',
	prefix = '2 3',
	tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER items_fts_insert AFTER INSERT ON items BEGIN
	INSERT INTO items_fts (rowid, title, body) VALUES (new.n, new.title, new.body);
END;

CREATE TRIGGER items_fts_delete AFTER DELETE ON items BEGIN
	INSERT INTO items_fts (items_fts, rowid, title, body) VALUES ('delete', old.n, old.title, old.body);
END;

CREATE TRIGGER items_fts_update AFTER UPDATE OF title, body ON items BEGIN
	INSERT INTO items_fts (items_fts, rowid, title, body) VALUES ('delete', old.n, old.title, old.body);
	INSERT INTO items_fts (rowid, title, body) VALUES (new.n, new.title, new.body);
END;
