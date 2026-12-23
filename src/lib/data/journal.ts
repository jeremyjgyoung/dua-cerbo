// The journal: one entry for each day, written as a reflection on the day.

import type { Db, SqlValue } from '#lib/db/driver.js';
import { Tx } from '#lib/db/tx.js';
import { dayRange, type Day } from '#lib/utils/dates.js';
import { newId } from '#lib/utils/ids.js';
import { PEOPLE_COL, TAGS_COL } from './refs';
import { OWN_ROW } from './tasks';

/** Writes the whole text of a day's entry, making the entry if the day has none. */
export async function saveJournal(db: Db, deviceId: string, day: Day, body: string): Promise<void> {
	const existing = await db.query<{ id: string; body: string }>(
		`SELECT i.id, i.body FROM journals j JOIN items i ON i.id = j.item_id WHERE j.day = ? AND i.deleted_at IS NULL`,
		[day]
	);
	const tx = new Tx(deviceId);
	if (existing.length) {
		if (existing[0].body === body) return;
		tx.update('items', { id: existing[0].id }, { body }, existing[0].id);
	} else {
		if (body.trim() === '') return;
		const id = newId(tx.at);
		tx.insert(
			'items',
			{ id, kind: 'journal', title: '', body, created_at: tx.at, updated_at: tx.at },
			id
		);
		tx.insert('journals', { item_id: id, day }, id);
	}
	await tx.commit(db);
}

export interface EntryRow {
	id: string;
	day: Day;
	body: string;
	updated_at: number;
	tags: string | null;
	people: string | null;
	/** How many photos the day has. */
	photos: number;
}

/** True for an entry that holds something: text, or a photo. An entry with neither is no entry. */
export const HAS_ENTRY = `(i.body <> '' OR EXISTS (SELECT 1 FROM journal_photos ph WHERE ph.item_id = i.id))`;

const ENTRY_SELECT = `
SELECT i.id, j.day, i.body, i.updated_at, ${TAGS_COL} AS tags, ${PEOPLE_COL} AS people,
	(SELECT COUNT(*) FROM journal_photos ph WHERE ph.item_id = i.id) AS photos
FROM items i JOIN journals j ON j.item_id = i.id
WHERE i.deleted_at IS NULL`;

export const ENTRY_SQL = `${ENTRY_SELECT} AND j.day = ?`;

/** The newest entries that have text or a photo. */
export const ENTRIES_SQL = `${ENTRY_SELECT} AND ${HAS_ENTRY} ORDER BY j.day DESC LIMIT ?`;

/** The days in a range that have an entry with text or a photo. */
export const ENTRY_DAYS_SQL = `
SELECT j.day FROM items i JOIN journals j ON j.item_id = i.id
WHERE i.deleted_at IS NULL AND ${HAS_ENTRY} AND j.day >= ? AND j.day <= ?`;

export const JOURNAL_TABLES = [
	'items',
	'journals',
	'journal_photos',
	'item_tags',
	'tags',
	'item_people',
	'people'
] as const;

export interface DaySummary {
	todos_done: number;
	todos_planned: number;
	habits_done: number;
	events: number;
	saved: number;
	/** Time tracked on to-dos that day, in milliseconds. */
	tracked_ms: number;
}

/** What happened on a day, counted from the other areas. The app captures it; you do not type it. */
export const DAY_SUMMARY_SQL = `
SELECT
	(SELECT COUNT(*) FROM todos t JOIN items i ON i.id = t.item_id
		WHERE i.deleted_at IS NULL AND i.kind = 'todo' AND t.repeat IS NULL AND t.done_at >= ? AND t.done_at < ? AND ${OWN_ROW}) AS todos_done,
	(SELECT COUNT(*) FROM todos t JOIN items i ON i.id = t.item_id
		WHERE i.deleted_at IS NULL AND i.kind = 'todo' AND t.repeat IS NULL AND t.due_day = ?) AS todos_planned,
	(SELECT COUNT(*) FROM habit_days h JOIN items i ON i.id = h.item_id
		WHERE i.deleted_at IS NULL AND h.day = ? AND h.state = 'done') AS habits_done,
	(SELECT COUNT(*) FROM events e JOIN items i ON i.id = e.item_id
		WHERE i.deleted_at IS NULL AND e.day = ?) AS events,
	(SELECT COUNT(*) FROM items i
		WHERE i.deleted_at IS NULL AND i.kind = 'saved' AND i.created_at >= ? AND i.created_at < ?) AS saved,
	(SELECT COALESCE(SUM(s.ended_at - s.started_at), 0) FROM time_sessions s
		WHERE s.deleted_at IS NULL AND s.kind <> 'break' AND s.ended_at IS NOT NULL
			AND s.item_id IN (SELECT id FROM items)
			AND s.started_at >= ? AND s.started_at < ?) AS tracked_ms`;

export function daySummaryParams(day: Day): SqlValue[] {
	const [start, end] = dayRange(day);
	return [start, end, day, day, day, start, end, start, end];
}

export const DAY_SUMMARY_TABLES = [
	'items',
	'todos',
	'habit_days',
	'events',
	'time_sessions'
] as const;

/** The same day one year earlier. 29 February gives 28 February. */
export function yearBefore(day: Day): Day {
	const [y, m, d] = day.split('-').map(Number);
	const last = new Date(y - 1, m, 0).getDate();
	const pad = (n: number) => (n < 10 ? '0' : '') + n;
	return `${y - 1}-${pad(m)}-${pad(Math.min(d, last))}`;
}

export const wordCount = (text: string): number =>
	text.trim() === '' ? 0 : text.trim().split(/\s+/).length;

/** Questions for a reflection at the end of the day. */
export const QUESTIONS = [
	'How was today?',
	'What went well today?',
	'What will you remember from today?',
	'What would you do differently?'
];
