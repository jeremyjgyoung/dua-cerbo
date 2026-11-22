-- Checklists: lists that are used again and again, such as a packing list or a surf list.
-- A checklist is an item of kind 'checklist'. Its things are rows here, in groups.
-- Using a checklist makes an ordinary to-do whose steps are copies of the things,
-- so a use can change without changing the checklist.

CREATE TABLE checklist_groups (
	id TEXT PRIMARY KEY,
	checklist_id TEXT NOT NULL REFERENCES items (id),
	name TEXT NOT NULL,
	position REAL NOT NULL DEFAULT 0,
	deleted_at INTEGER
) WITHOUT ROWID;
CREATE INDEX checklist_groups_by_list ON checklist_groups (checklist_id);

CREATE TABLE checklist_things (
	id TEXT PRIMARY KEY,
	checklist_id TEXT NOT NULL REFERENCES items (id),
	group_id TEXT REFERENCES checklist_groups (id), -- NULL: not in a group
	name TEXT NOT NULL,
	note TEXT NOT NULL DEFAULT '',                  -- such as "when the water is cold"
	position REAL NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	kept_at INTEGER,                                -- when the person said "keep it" to a thing they often leave out
	deleted_at INTEGER
) WITHOUT ROWID;
CREATE INDEX checklist_things_by_list ON checklist_things (checklist_id);

-- One row for each use: the to-do that was made from the checklist.
CREATE TABLE checklist_uses (
	todo_id TEXT PRIMARY KEY REFERENCES items (id),
	checklist_id TEXT NOT NULL REFERENCES items (id),
	created_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX checklist_uses_by_list ON checklist_uses (checklist_id);

-- One row for each step of a use.
-- A step with no thing was added for this use only. A step that was left out is a deleted item.
CREATE TABLE checklist_steps (
	todo_id TEXT PRIMARY KEY REFERENCES items (id),
	use_id TEXT NOT NULL REFERENCES items (id),
	thing_id TEXT REFERENCES checklist_things (id),
	group_name TEXT NOT NULL DEFAULT '',            -- the name of its group when the checklist was used
	decision TEXT CHECK (decision IN ('list', 'once')), -- what the person chose for a change: put it in the checklist, or only this time
	decided_thing_id TEXT                           -- the thing that "put it in the checklist" made, so it can be undone
) WITHOUT ROWID;
CREATE INDEX checklist_steps_by_use ON checklist_steps (use_id);
CREATE INDEX checklist_steps_by_thing ON checklist_steps (thing_id);
