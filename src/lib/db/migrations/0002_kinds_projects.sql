-- foreign_keys: off
-- Projects, and room for more kinds of item.
--
-- `items` had a fixed list of kinds written into the table. A table cannot be changed in place to take
-- that list away, so it is rebuilt once here, without the list. From now on the kinds are checked by
-- the registry in src/lib/design/kinds.ts, and a new kind needs no rebuild.
-- Every other table points at `items`, so this file runs with foreign keys off and checks them at the end.
-- The row numbers (`n`) are kept, so the search index stays right.

CREATE TABLE items_new (
	n INTEGER PRIMARY KEY,                -- local only; the search index needs a stable integer
	id TEXT NOT NULL UNIQUE,              -- UUID v7, made on the device
	kind TEXT NOT NULL,                   -- one of the kinds in src/lib/design/kinds.ts
	title TEXT NOT NULL DEFAULT '',
	body TEXT NOT NULL DEFAULT '',        -- Markdown
	parent_id TEXT REFERENCES items (id), -- a to-do written inside a note, or a step of another to-do
	owner_id TEXT,                        -- reserved for accounts; NULL means "you"
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	deleted_at INTEGER
);

INSERT INTO items_new (n, id, kind, title, body, parent_id, owner_id, created_at, updated_at, deleted_at)
SELECT n, id, kind, title, body, parent_id, owner_id, created_at, updated_at, deleted_at FROM items;

DROP TABLE items;
ALTER TABLE items_new RENAME TO items;

CREATE INDEX items_by_kind ON items (kind, deleted_at, updated_at);
CREATE INDEX items_by_parent ON items (parent_id);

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

-- A project is an item of kind 'project'. Its name is the title and its goal is the body.
CREATE TABLE projects (
	item_id TEXT PRIMARY KEY REFERENCES items (id),
	due_day TEXT,
	status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'someday', 'done')),
	done_at INTEGER
) WITHOUT ROWID;

-- The headings inside a project, in the order the person gave them.
CREATE TABLE project_sections (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES items (id),
	name TEXT NOT NULL,
	position REAL NOT NULL DEFAULT 0,
	deleted_at INTEGER
) WITHOUT ROWID;
CREATE INDEX project_sections_by_project ON project_sections (project_id);

-- A to-do can belong to a project, and to one of its sections. Its steps follow it.
ALTER TABLE todos ADD COLUMN project_id TEXT REFERENCES items (id);
ALTER TABLE todos ADD COLUMN section_id TEXT REFERENCES project_sections (id);
CREATE INDEX todos_by_project ON todos (project_id);

-- The foreign-key check. The insert fails, and the whole file is rolled back, if any row points at nothing.
CREATE TEMP TABLE fk_guard (broken INTEGER NOT NULL CHECK (broken = 0));
INSERT INTO fk_guard SELECT COUNT(*) FROM pragma_foreign_key_check;
DROP TABLE fk_guard;
