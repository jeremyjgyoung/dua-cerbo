// The calendar has two modes.
// Plan: what is ahead. Events, and the times given to to-dos.
// Activity: what you did. When you made and changed items, read from the change log.

import type { Db } from '#lib/db/driver.js';
import { Tx } from '#lib/db/tx.js';
import type { ItemKind } from '#lib/design/kinds.js';
import { shortDay, toMinutes, type Day } from '#lib/utils/dates.js';
import { TAGS_COL, tagItem } from './refs';
import { IS_STEP } from './tasks';

// ---- plan ----

export interface PlanEventRow {
	id: string;
	title: string;
	day: Day;
	time: string | null;
	duration_min: number | null;
}

export const PLAN_EVENTS_SQL = `
SELECT i.id, i.title, e.day, e.time, e.duration_min
FROM items i JOIN events e ON e.item_id = i.id
WHERE i.deleted_at IS NULL AND e.day >= ? AND e.day <= ?
ORDER BY e.day, e.time`;

export interface EventRow extends PlanEventRow {
	tags: string | null;
}

/** One event, to show and change it. */
export const EVENT_SQL = `
SELECT i.id, i.title, e.day, e.time, e.duration_min, ${TAGS_COL} AS tags
FROM items i JOIN events e ON e.item_id = i.id
WHERE i.deleted_at IS NULL AND i.kind = 'event' AND i.id = ?`;
export const EVENT_TABLES = ['items', 'events', 'item_tags', 'tags'] as const;

export interface EventPatch {
	title?: string;
	day?: Day;
	/** null: all day. */
	time?: string | null;
	/** null: the usual hour. */
	duration_min?: number | null;
	tags?: string[];
}

/** Changes an event: its name, its day, its time and length, its tags. */
export async function updateEvent(
	db: Db,
	deviceId: string,
	id: string,
	patch: EventPatch
): Promise<void> {
	const tx = new Tx(deviceId);
	const title = patch.title?.trim();
	if (title) tx.update('items', { id }, { title }, id);
	const length =
		patch.duration_min === undefined || patch.duration_min === null
			? patch.duration_min
			: Math.min(24 * 60, Math.max(5, Math.round(patch.duration_min)));
	tx.update(
		'events',
		{ item_id: id },
		{
			day: patch.day && /^\d{4}-\d{2}-\d{2}$/.test(patch.day) ? patch.day : undefined,
			time: patch.time === undefined ? undefined : patch.time || null,
			duration_min: length
		},
		id
	);
	if (patch.tags) {
		tx.raw(
			'UPDATE item_tags SET deleted_at = ? WHERE item_id = ? AND deleted_at IS NULL',
			[tx.at, id],
			['item_tags']
		);
		await tagItem(db, tx, id, patch.tags);
	}
	if (tx.stmts.length === 0) return;
	await tx.commit(db);
}

export interface PlanTodoRow {
	id: string;
	/** 'todo', or 'buy' for a thing to buy by that day. */
	kind: 'todo' | 'buy';
	title: string;
	due_day: Day;
	due_time: string | null;
	duration_min: number | null;
	done_at: number | null;
}

/** To-dos planned for the days of a range, and things to buy by one of them. Habits are not on the plan. */
export const PLAN_TODOS_SQL = `
SELECT i.id, i.kind, i.title, t.due_day, t.due_time, t.duration_min, t.done_at
FROM items i JOIN todos t ON t.item_id = i.id
WHERE i.deleted_at IS NULL AND i.kind IN ('todo', 'buy') AND t.repeat IS NULL AND t.due_day >= ? AND t.due_day <= ?
ORDER BY t.due_day, t.due_time`;

export const PLAN_TABLES = ['items', 'events', 'todos'] as const;

export type BlockType = 'event' | 'task' | 'done';

export interface PlanBlock {
	id: string;
	title: string;
	type: BlockType;
	/** Minutes after midnight. */
	start: number;
	length: number;
}

export interface PlanDay {
	day: Day;
	blocks: PlanBlock[];
	/** Events with no time. */
	allDay: PlanEventRow[];
	/** Open to-dos with no time. */
	loose: PlanTodoRow[];
	eventMin: number;
	taskMin: number;
}

/** Puts a week's events and timed to-dos on their days. */
export function buildPlan(
	days: readonly Day[],
	events: readonly PlanEventRow[],
	todos: readonly PlanTodoRow[]
): PlanDay[] {
	return days.map((day) => {
		const blocks: PlanBlock[] = [];
		const allDay: PlanEventRow[] = [];
		const loose: PlanTodoRow[] = [];
		let eventMin = 0;
		let taskMin = 0;
		for (const e of events) {
			if (e.day !== day) continue;
			if (!e.time) {
				allDay.push(e);
				continue;
			}
			const length = e.duration_min ?? 30;
			blocks.push({ id: e.id, title: e.title, type: 'event', start: toMinutes(e.time), length });
			eventMin += length;
		}
		for (const t of todos) {
			if (t.due_day !== day) continue;
			if (!t.due_time) {
				if (t.done_at === null) loose.push(t);
				continue;
			}
			const length = t.duration_min ?? 30;
			const done = t.done_at !== null;
			blocks.push({
				id: t.id,
				title: t.title,
				type: done ? 'done' : 'task',
				start: toMinutes(t.due_time),
				length
			});
			if (!done) taskMin += length;
		}
		blocks.sort((a, b) => a.start - b.start);
		return { day, blocks, allDay, loose, eventMin, taskMin };
	});
}

// ---- activity ----

export interface ChangeLogRow {
	seq: number;
	item_id: string;
	tbl: string;
	op: 'insert' | 'update';
	col: string | null;
	at: number;
	kind: ItemKind;
	title: string;
	body: string;
	journal_day: string | null;
}

/**
 * Every logged change to an item in a time range. Ticks are not here: a tick is not an edit.
 * `IS` and not `=`, because the column name is NULL for a new row, and NULL = 'x' is not false.
 */
export const ACTIVITY_SQL = `
SELECT c.seq, c.item_id, c.tbl, c.op, c.col, c.at, i.kind, i.title, substr(i.body, 1, 80) AS body,
	j.day AS journal_day
FROM change_log c
JOIN items i ON i.id = c.item_id
LEFT JOIN journals j ON j.item_id = i.id
WHERE c.at >= ? AND c.at < ?
	AND i.deleted_at IS NULL
	AND c.tbl <> 'habit_days'
	AND c.tbl <> 'tracker_logs'
	AND NOT (c.tbl = 'todos' AND c.col IS 'done_at')
	AND NOT (c.tbl = 'items' AND c.col IS 'deleted_at')
	AND NOT ${IS_STEP}
	AND i.kind <> 'grocery'
ORDER BY c.at, c.seq`;

export const ACTIVITY_TABLES = ['change_log', 'items'] as const;

export interface Mark {
	key: string;
	itemId: string;
	kind: ItemKind;
	title: string;
	act: 'new' | 'edit';
	/** When it started. */
	at: number;
	/** How long an edit went on, in minutes. 0 for one moment. */
	minutes: number;
	/** What changed, for the day list. */
	detail: string;
}

/** Changes to one item closer together than this are one piece of work. */
const SESSION_GAP = 20 * 60_000;
/** Rows written in the same moment as the item itself are part of making it. */
const SAME_MOMENT = 2_000;

const FIELD_WORDS: Record<string, string> = {
	title: 'title',
	body: 'text',
	due_day: 'day',
	due_time: 'time',
	duration_min: 'estimate',
	repeat: 'repeat',
	day: 'day',
	time: 'time',
	status: 'status',
	url: 'link',
	media_kind: 'type',
	length_text: 'length'
};

/**
 * Turns change-log rows into marks for the activity view:
 * one "new" mark when an item was made, and one "edit" mark for each piece of work on it.
 */
export function activityMarks(rows: readonly ChangeLogRow[]): Mark[] {
	const byItem = new Map<string, ChangeLogRow[]>();
	for (const r of rows) {
		let list = byItem.get(r.item_id);
		if (!list) byItem.set(r.item_id, (list = []));
		list.push(r);
	}

	const marks: Mark[] = [];
	for (const [itemId, list] of byItem) {
		const first = list[0];
		const title =
			first.title ||
			(first.kind === 'journal' && first.journal_day
				? `Entry for ${shortDay(first.journal_day)}`
				: first.body);
		const made = list.find((r) => r.tbl === 'items' && r.op === 'insert');
		if (made) {
			marks.push({
				key: `${itemId}:new`,
				itemId,
				kind: first.kind,
				title,
				act: 'new',
				at: made.at,
				minutes: 0,
				detail: ''
			});
		}

		let session: { start: number; end: number; fields: Set<string> } | null = null;
		const close = () => {
			if (!session) return;
			marks.push({
				key: `${itemId}:${session.start}`,
				itemId,
				kind: first.kind,
				title,
				act: 'edit',
				at: session.start,
				minutes: Math.round((session.end - session.start) / 60_000),
				detail: [...session.fields].join(', ')
			});
			session = null;
		};
		for (const r of list) {
			if (made && r.at - made.at < SAME_MOMENT) continue;
			if (r.tbl === 'items' && r.op === 'insert') continue;
			const field =
				r.tbl === 'item_tags'
					? 'tags'
					: r.tbl === 'item_people'
						? 'mentions'
						: r.tbl === 'links'
							? 'links'
							: (FIELD_WORDS[r.col ?? ''] ?? '');
			if (session && r.at - session.end > SESSION_GAP) close();
			if (!session) session = { start: r.at, end: r.at, fields: new Set() };
			session.end = r.at;
			if (field) session.fields.add(field);
		}
		close();
	}
	return marks.sort((a, b) => a.at - b.at);
}
