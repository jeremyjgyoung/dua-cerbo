-- Time: what was tracked, as sessions with a start and an end.
-- A focus block or a stopwatch run belongs to a to-do. A break belongs to nothing.
-- The session with no end is the one that is running, and there is never more than one.

CREATE TABLE time_sessions (
	id TEXT PRIMARY KEY,
	item_id TEXT REFERENCES items (id),   -- NULL for a break
	kind TEXT NOT NULL CHECK (kind IN ('focus', 'stopwatch', 'break', 'manual')), -- 'manual': time added by hand
	block_no INTEGER,                     -- the number of the pomodoro block, 1 to 4
	started_at INTEGER NOT NULL,
	ended_at INTEGER,                     -- NULL: running now
	deleted_at INTEGER
) WITHOUT ROWID;
CREATE INDEX time_sessions_by_item ON time_sessions (item_id, started_at);
CREATE INDEX time_sessions_by_start ON time_sessions (started_at);
CREATE UNIQUE INDEX time_sessions_one_running ON time_sessions ((ended_at IS NULL))
	WHERE ended_at IS NULL AND deleted_at IS NULL;
