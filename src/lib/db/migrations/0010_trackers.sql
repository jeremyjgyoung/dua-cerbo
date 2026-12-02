-- Trackers: a thing that is logged each time it happens, such as a nap or a watered plant.
-- A tracker counts from the last time it was logged, not from the calendar.
-- A tracker is an item, so tags, search, sharing and spaces work on it as on any other.

CREATE TABLE trackers (
	item_id TEXT PRIMARY KEY REFERENCES all_items (id),
	-- What one log is: 'moment' (it happened), 'span' (from a start to an end), 'amount' (a number).
	log_kind TEXT NOT NULL DEFAULT 'moment' CHECK (log_kind IN ('moment', 'span', 'amount')),
	unit TEXT,                            -- for an amount: 'ml', 'pages'
	quiet_from TEXT,                      -- 'HH:MM'. No alert comes between the two. NULL: no quiet hours
	quiet_to TEXT,
	show_today INTEGER NOT NULL DEFAULT 1 CHECK (show_today IN (0, 1)), -- alerts show at the top of Today
	notify INTEGER NOT NULL DEFAULT 0 CHECK (notify IN (0, 1)),         -- and as a notification on the device
	snoozed_until INTEGER,                -- "later": no alert before this time. A log clears it
	stopped_at INTEGER                    -- a stopped tracker is kept, and it alerts no more
) WITHOUT ROWID;

-- One row for each time. A moment and an amount start and end at the same time.
-- A span with no end is running now.
CREATE TABLE tracker_logs (
	id TEXT PRIMARY KEY,
	item_id TEXT NOT NULL REFERENCES all_items (id),
	started_at INTEGER NOT NULL,
	ended_at INTEGER,
	amount REAL,
	deleted_at INTEGER
) WITHOUT ROWID;
CREATE INDEX tracker_logs_by_item ON tracker_logs (item_id, started_at);

-- When a tracker asks for attention. A tracker can have several.
--   'after':   `minutes` after the last log. A whole number of days comes at `at_time` of that day.
--   'running': while a span has run longer than `minutes`.
--   'at':      at `at_time` on each day that has no log yet.
CREATE TABLE tracker_alerts (
	id TEXT PRIMARY KEY,
	item_id TEXT NOT NULL REFERENCES all_items (id),
	kind TEXT NOT NULL CHECK (kind IN ('after', 'running', 'at')),
	minutes INTEGER,
	from_start INTEGER NOT NULL DEFAULT 0 CHECK (from_start IN (0, 1)), -- for a span: count from its start, not its end
	at_time TEXT,
	again_min INTEGER,                    -- notify again this often until it is logged. NULL: once
	position REAL NOT NULL DEFAULT 0,
	deleted_at INTEGER
) WITHOUT ROWID;
CREATE INDEX tracker_alerts_by_item ON tracker_alerts (item_id);
