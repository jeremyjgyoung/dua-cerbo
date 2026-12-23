// The questions that the sidebar and the Today dashboard ask about the areas
// that do not have their own screen yet.

import type { ItemKind } from '#lib/design/kinds.js';
import { HAS_ENTRY } from './journal';
import { PEOPLE_COL, TAGS_COL } from './refs';

/** One row with a count for each sidebar number. */
export const NAV_COUNTS_SQL = `
SELECT
	(SELECT COUNT(*) FROM items WHERE kind = 'capture' AND deleted_at IS NULL) AS inbox,
	(SELECT COUNT(*) FROM todos t JOIN items i ON i.id = t.item_id
		WHERE i.deleted_at IS NULL AND i.kind = 'todo' AND t.repeat IS NULL AND t.done_at IS NULL AND t.due_day IS NOT NULL) AS tasks,
	(SELECT COUNT(*) FROM items WHERE kind = 'note' AND deleted_at IS NULL) AS notes,
	(SELECT COUNT(*) FROM items WHERE kind = 'saved' AND deleted_at IS NULL) AS saved`;

/** One row with a count for each screen under Tasks that shows a number in the sidebar. */
export const TASK_VIEW_COUNTS_SQL = `
SELECT
	(SELECT COUNT(*) FROM projects p JOIN items i ON i.id = p.item_id
		WHERE i.deleted_at IS NULL AND i.kind = 'project' AND p.status = 'active' AND p.done_at IS NULL) AS projects,
	(SELECT COUNT(*) FROM items WHERE kind = 'checklist' AND deleted_at IS NULL) AS checklists,
	(SELECT COUNT(*) FROM items i JOIN grocery_items g ON g.item_id = i.id
		WHERE i.deleted_at IS NULL AND g.cleared_at IS NULL AND g.got_at IS NULL) AS grocery,
	(SELECT COUNT(*) FROM items i JOIN todos t ON t.item_id = i.id
		WHERE i.deleted_at IS NULL AND i.kind = 'buy' AND t.done_at IS NULL) AS buy`;
export const TASK_VIEW_TABLES = ['items', 'projects', 'grocery_items', 'todos'] as const;

export interface NavCounts {
	inbox: number;
	tasks: number;
	notes: number;
	saved: number;
}

export interface EventRow {
	id: string;
	title: string;
	day: string;
	time: string | null;
	duration_min: number | null;
	people: string | null;
}

export const EVENTS_DAY_SQL = `
SELECT i.id, i.title, e.day, e.time, e.duration_min, ${PEOPLE_COL} AS people
FROM items i JOIN events e ON e.item_id = i.id
WHERE i.deleted_at IS NULL AND e.day = ?
ORDER BY (e.time IS NULL) DESC, e.time`;

export interface JournalRow {
	id: string;
	day: string;
	body: string;
	updated_at: number;
	tags: string | null;
}

export const JOURNAL_DAY_SQL = `
SELECT i.id, j.day, i.body, i.updated_at, ${TAGS_COL} AS tags
FROM items i JOIN journals j ON j.item_id = i.id
WHERE i.deleted_at IS NULL AND j.day = ?`;

/** The newest entry before a day. */
export const JOURNAL_BEFORE_SQL = `
SELECT i.id, j.day, i.body, i.updated_at, ${TAGS_COL} AS tags
FROM items i JOIN journals j ON j.item_id = i.id
WHERE i.deleted_at IS NULL AND j.day < ? AND ${HAS_ENTRY}
ORDER BY j.day DESC LIMIT 1`;

export const JOURNAL_COUNT_SQL = `
SELECT COUNT(*) AS n FROM items i JOIN journals j ON j.item_id = i.id
WHERE i.deleted_at IS NULL AND ${HAS_ENTRY} AND j.day >= ? AND j.day <= ?`;

export interface NoteRow {
	id: string;
	title: string;
	updated_at: number;
	tags: string | null;
}

export const NOTES_RECENT_SQL = `
SELECT i.id, i.title, i.updated_at, ${TAGS_COL} AS tags
FROM items i
WHERE i.deleted_at IS NULL AND i.kind = 'note'
ORDER BY i.updated_at DESC LIMIT ?`;

export interface SavedRow {
	id: string;
	title: string;
	url: string | null;
	media_kind: string;
	length_text: string | null;
	status: 'todo' | 'going' | 'done';
	created_at: number;
	tags: string | null;
}

/** Items not finished yet: the ones already started first, then the newest. */
export const SAVED_NEXT_SQL = `
SELECT i.id, i.title, m.url, m.media_kind, m.length_text, m.status, i.created_at, ${TAGS_COL} AS tags
FROM items i JOIN media m ON m.item_id = i.id
WHERE i.deleted_at IS NULL AND m.status <> 'done'
ORDER BY (m.status = 'going') DESC, i.created_at DESC LIMIT ?`;

export const SAVED_COUNTS_SQL = `
SELECT COUNT(*) AS total, COALESCE(SUM(m.status = 'todo'), 0) AS waiting
FROM items i JOIN media m ON m.item_id = i.id
WHERE i.deleted_at IS NULL`;

export interface TagItemRow {
	id: string;
	kind: ItemKind;
	title: string;
	body: string;
	day: string | null;
}

/** Everything that has one tag, in every area. */
export const TAG_ITEMS_SQL = `
SELECT i.id, i.kind, i.title, substr(i.body, 1, 120) AS body, j.day
FROM tags g
JOIN item_tags it ON it.tag_id = g.id AND it.deleted_at IS NULL
JOIN items i ON i.id = it.item_id AND i.deleted_at IS NULL
LEFT JOIN journals j ON j.item_id = i.id
WHERE g.name = ?
ORDER BY i.updated_at DESC`;

/** "2h", "Mon", "9 Nov": how long ago something changed. */
export function ago(ms: number, now: number, shortDay: (ms: number) => string): string {
	const min = Math.max(0, Math.round((now - ms) / 60_000));
	if (min < 1) return 'now';
	if (min < 60) return `${min}m`;
	if (min < 24 * 60) return `${Math.round(min / 60)}h`;
	return shortDay(ms);
}
