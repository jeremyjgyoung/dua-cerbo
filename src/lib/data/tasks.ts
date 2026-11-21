// To-dos: the questions the screens ask and the changes they make.

import type { Db, SqlValue } from '#lib/db/driver.js';
import { Tx, type Row } from '#lib/db/tx.js';
import { clockTime, dayRange, durationText, shortDay, type Day } from '#lib/utils/dates.js';
import { PEOPLE_COL, TAGS_COL, tagItem } from './refs';

export interface TodoRow {
	id: string;
	title: string;
	body: string;
	created_at: number;
	updated_at: number;
	done_at: number | null;
	due_day: Day | null;
	due_time: string | null;
	duration_min: number | null;
	repeat: string | null;
	tags: string | null;
	people: string | null;
}

const SELECT = `
SELECT i.id, i.title, i.body, i.created_at, i.updated_at,
	t.done_at, t.due_day, t.due_time, t.duration_min, t.repeat,
	${TAGS_COL} AS tags,
	${PEOPLE_COL} AS people
FROM items i JOIN todos t ON t.item_id = i.id
WHERE i.deleted_at IS NULL AND i.kind = 'todo'`;

export const TODO_TABLES = [
	'items',
	'todos',
	'item_tags',
	'tags',
	'item_people',
	'people'
] as const;

/** Open to-dos due today or earlier, plus the ones done today. Habits are not in this list. */
export const TODAY_SQL = `${SELECT}
	AND t.repeat IS NULL
	AND ((t.done_at IS NULL AND t.due_day <= ?) OR (t.done_at >= ? AND t.done_at < ?))
ORDER BY (t.done_at IS NULL), t.done_at, (t.due_time IS NULL), t.due_time, i.created_at, i.n`;
export const todayParams = (today: Day): SqlValue[] => [today, ...dayRange(today)];

/** Open to-dos in the days after today, up to `last`. */
export const UPCOMING_SQL = `${SELECT}
	AND t.repeat IS NULL AND t.done_at IS NULL AND t.due_day > ? AND t.due_day <= ?
ORDER BY t.due_day, (t.due_time IS NULL), t.due_time, i.created_at, i.n`;

export const SOMEDAY_SQL = `${SELECT}
	AND t.repeat IS NULL AND t.done_at IS NULL AND t.due_day IS NULL
ORDER BY i.created_at DESC`;

export const HABITS_SQL = `${SELECT}
	AND t.repeat IS NOT NULL
ORDER BY i.created_at, i.n`;

export const ONE_SQL = `${SELECT} AND i.id = ?`;

/** The to-dos written inside one note. */
export const CHILD_TODOS_SQL = `${SELECT} AND i.parent_id = ? ORDER BY i.created_at, i.n`;

/** When each to-do of the last days was done, for the "done" chart. */
export const DONE_SINCE_SQL = `
SELECT t.done_at FROM todos t JOIN items i ON i.id = t.item_id
WHERE i.deleted_at IS NULL AND t.repeat IS NULL AND t.done_at >= ?`;

/** How many to-dos were planned for the days in a range, done or not. */
export const PLANNED_SQL = `
SELECT COUNT(*) AS n FROM todos t JOIN items i ON i.id = t.item_id
WHERE i.deleted_at IS NULL AND t.repeat IS NULL AND t.due_day >= ? AND t.due_day <= ?`;

export const OPEN_COUNT_SQL = `
SELECT COUNT(*) AS n FROM todos t JOIN items i ON i.id = t.item_id
WHERE i.deleted_at IS NULL AND t.repeat IS NULL AND t.done_at IS NULL AND t.due_day IS NOT NULL`;

export async function setDone(db: Db, deviceId: string, id: string, done: boolean): Promise<void> {
	const tx = new Tx(deviceId);
	tx.update('todos', { item_id: id }, { done_at: done ? tx.at : null }, id);
	await tx.commit(db);
}

export interface TodoPatch {
	title?: string;
	body?: string;
	due_day?: Day | null;
	due_time?: string | null;
	duration_min?: number | null;
	repeat?: string | null;
	tags?: string[];
}

export async function updateTodo(
	db: Db,
	deviceId: string,
	id: string,
	patch: TodoPatch
): Promise<void> {
	const tx = new Tx(deviceId);
	const item: Row = {};
	if (patch.title !== undefined) item.title = patch.title;
	if (patch.body !== undefined) item.body = patch.body;
	tx.update('items', { id }, item, id);
	const todo: Row = {};
	for (const key of ['due_day', 'due_time', 'duration_min', 'repeat'] as const) {
		if (patch[key] !== undefined) todo[key] = patch[key];
	}
	tx.update('todos', { item_id: id }, todo, id);
	if (patch.tags) {
		// Take away every tag link, then put back the ones that stay.
		tx.raw(
			'UPDATE item_tags SET deleted_at = ? WHERE item_id = ? AND deleted_at IS NULL',
			[tx.at, id],
			['item_tags']
		);
		await tagItem(db, tx, id, patch.tags);
	}
	await tx.commit(db);
}

export async function deleteItem(db: Db, deviceId: string, id: string): Promise<void> {
	const tx = new Tx(deviceId);
	tx.update('items', { id }, { deleted_at: tx.at }, id);
	await tx.commit(db);
}

// ---- history ----

export interface ChangeRow {
	seq: number;
	tbl: string;
	op: 'insert' | 'update';
	col: string | null;
	value: string | null;
	at: number;
}

export const HISTORY_SQL = `
SELECT seq, tbl, op, col, value, at FROM change_log
WHERE item_id = ? ORDER BY seq`;

/** Turns a change-log row into a short sentence, or null if it is not worth showing. */
export function describeChange(c: ChangeRow): string | null {
	const v = (c.value === null ? null : JSON.parse(c.value)) as string | number | null;
	if (c.tbl === 'items' && c.op === 'insert') return 'Made';
	if (c.tbl === 'items' && c.col === 'title') return `Renamed to "${v}"`;
	if (c.tbl === 'items' && c.col === 'deleted_at') return v ? 'Deleted' : 'Restored';
	if (c.tbl === 'todos' && c.op === 'update') {
		switch (c.col) {
			case 'done_at':
				return v ? 'Done' : 'Opened again';
			case 'due_day':
				return v ? `Moved to ${shortDay(String(v))}` : 'Moved to someday';
			case 'due_time':
				return v ? `Time set to ${v}` : 'Time taken away';
			case 'duration_min':
				return v ? `Estimate set to ${durationText(Number(v))}` : 'Estimate taken away';
			case 'repeat':
				return v ? 'Made a habit' : 'Stopped repeating';
		}
	}
	if (c.tbl === 'item_tags' && c.col === 'deleted_at' && v === null) return 'Tag added';
	return null;
}

export interface HistoryLine {
	when: string;
	text: string;
}

export function historyLines(
	rows: readonly ChangeRow[],
	today: Day,
	toDayOf: (ms: number) => Day
): HistoryLine[] {
	const out: HistoryLine[] = [];
	for (const r of rows) {
		const text = describeChange(r);
		if (!text) continue;
		const day = toDayOf(r.at);
		out.push({ when: day === today ? clockTime(r.at) : shortDay(day), text });
	}
	return out;
}
