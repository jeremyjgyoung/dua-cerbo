-- To buy: things clipped to buy later. A clip is an item of kind 'buy'.
-- It has a to-do row too: its day is the day to buy it by, and "done" means bought.
-- So a clip with a day shows on that day, and one without a day waits on its own screen.

CREATE TABLE buys (
	item_id TEXT PRIMARY KEY REFERENCES items (id),
	url TEXT,                             -- the page it was clipped from, if any
	price_cents INTEGER,                  -- NULL: no price yet
	currency TEXT NOT NULL DEFAULT 'USD',
	shop TEXT NOT NULL DEFAULT '',        -- the name of the shop, or the site the link is on
	state TEXT NOT NULL DEFAULT 'thinking' CHECK (state IN ('thinking', 'decided'))
) WITHOUT ROWID;
