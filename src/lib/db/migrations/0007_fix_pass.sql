-- Three small changes from the pass that made every screen work.

-- A focus block that ran to its end is marked, so the count of blocks is the count of
-- blocks that were finished. Before, every pause made one block look like two.
ALTER TABLE time_sessions ADD COLUMN completed INTEGER NOT NULL DEFAULT 0;
UPDATE time_sessions SET completed = 1
WHERE kind = 'focus' AND ended_at IS NOT NULL AND ended_at - started_at >= 1500000;

-- Any item can be pinned. Checklists are the first to use it: pinned ones are on top.
ALTER TABLE items ADD COLUMN pinned_at INTEGER;

-- A step belongs to the to-do above it, not to a project of its own. Steps that were made
-- by nesting a to-do of a project kept the project, and were counted in it twice.
UPDATE todos SET project_id = NULL, section_id = NULL
WHERE item_id IN (
	SELECT c.id FROM items c JOIN items p ON p.id = c.parent_id AND p.kind = 'todo'
);
