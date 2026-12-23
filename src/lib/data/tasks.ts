// To-dos: the questions the screens ask and the changes they make.

import type { Db, SqlValue } from '#lib/db/driver.js';
import { Tx, type Row } from '#lib/db/tx.js';
import { clockTime, dayRange, durationText, shortDay, type Day } from '#lib/utils/dates.js';
import { newId } from '#lib/utils/ids.js';
import { movedBy } from '#lib/utils/order.js';
import { PEOPLE_COL, TAGS_COL, tagItem } from './refs';

export interface TodoRow {
	id: string;
	/** 'todo', or 'buy' for a clip that shows on the day to buy it by. */
	kind: string;
	title: string;
	body: string;
	created_at: number;
	updated_at: number;
	done_at: number | null;
	due_day: Day | null;
	due_time: string | null;
	duration_min: number | null;
	repeat: string | null;
	/** For a habit whose rule was changed: the rules it had before, as JSON. */
	repeat_before?: string | null;
	tags: string | null;
	people: string | null;
	/** The item it sits inside: a note, or the to-do it is a step of. */
	parent_id: string | null;
	/** Its place among the to-dos beside it. */
	position: number;
	/** The title of the to-do it is a step of. Null when it is not a step. */
	step_of: string | null;
	/** How many steps it has, and how many of them are done. */
	steps: number;
	steps_done: number;
	/** The project it belongs to, with the project's name, and its section there. */
	project_id: string | null;
	project: string | null;
	section_id: string | null;
	/** The checklist it was made from, with the checklist's name, when it is a use of one. */
	checklist_id: string | null;
	checklist: string | null;
}

/** A to-do can hold steps, and a step can hold steps: three levels and no more. */
export const MAX_LEVELS = 3;

/** True for a to-do that is a step of another to-do. (A to-do inside a note is not a step.) Use with the alias `i`. */
export const IS_STEP = `EXISTS (SELECT 1 FROM items p WHERE p.id = i.parent_id AND p.kind = 'todo')`;

/**
 * The rule for lists and counts of days: a step shows and counts as its own row only when it has
 * its own day. Otherwise it belongs to the to-do above it and is seen there.
 * Use with the aliases `i` (items) and `t` (todos).
 */
export const OWN_ROW = `(t.due_day IS NOT NULL OR NOT ${IS_STEP})`;

const LIVE_STEPS = `FROM items c JOIN todos ct ON ct.item_id = c.id WHERE c.parent_id = i.id AND c.kind = 'todo' AND c.deleted_at IS NULL`;

const COLUMNS = `
SELECT i.id, i.kind, i.title, i.body, i.created_at, i.updated_at,
	t.done_at, t.due_day, t.due_time, t.duration_min, t.repeat, t.repeat_before,
	${TAGS_COL} AS tags,
	${PEOPLE_COL} AS people,
	i.parent_id, t.position,
	(SELECT p.title FROM items p WHERE p.id = i.parent_id AND p.kind = 'todo') AS step_of,
	(SELECT COUNT(*) ${LIVE_STEPS}) AS steps,
	(SELECT COUNT(*) ${LIVE_STEPS} AND ct.done_at IS NOT NULL) AS steps_done,
	t.project_id, t.section_id,
	(SELECT pr.title FROM items pr WHERE pr.id = t.project_id AND pr.deleted_at IS NULL) AS project,
	(SELECT u.checklist_id FROM checklist_uses u WHERE u.todo_id = i.id) AS checklist_id,
	(SELECT cl.title FROM checklist_uses u JOIN items cl ON cl.id = u.checklist_id
		WHERE u.todo_id = i.id AND cl.deleted_at IS NULL) AS checklist
FROM items i JOIN todos t ON t.item_id = i.id
WHERE i.deleted_at IS NULL`;
const SELECT = `${COLUMNS} AND i.kind = 'todo'`;
/** For the lists of a day: to-dos, and things to buy that have that day. */
const SELECT_DAY = `${COLUMNS} AND i.kind IN ('todo', 'buy')`;

export const TODO_TABLES = [
	'items',
	'todos',
	'item_tags',
	'tags',
	'item_people',
	'people',
	'project_sections',
	'projects',
	'checklist_uses'
] as const;

/**
 * False for a to-do of a project that is done or put off to someday: its to-dos wait with it,
 * and stay out of the lists of days. Use with the alias `t` (todos).
 */
const PROJECT_GOES_ON = `NOT EXISTS (SELECT 1 FROM projects pp
	WHERE pp.item_id = t.project_id AND (pp.status <> 'active' OR pp.done_at IS NOT NULL))`;

/**
 * Open to-dos due today or earlier, plus the ones done today. Habits are not in this list,
 * and neither are the open to-dos of a project that is done or put off to someday.
 */
export const TODAY_SQL = `${SELECT_DAY}
	AND t.repeat IS NULL AND ${OWN_ROW}
	AND ((t.done_at IS NULL AND t.due_day <= ? AND ${PROJECT_GOES_ON}) OR (t.done_at >= ? AND t.done_at < ?))
ORDER BY (t.done_at IS NULL), t.done_at, (t.due_time IS NULL), t.due_time, i.created_at, i.n`;
export const todayParams = (today: Day): SqlValue[] => [today, ...dayRange(today)];

/** Open to-dos in the days after today, up to `last`. */
export const UPCOMING_SQL = `${SELECT_DAY}
	AND t.repeat IS NULL AND t.done_at IS NULL AND t.due_day > ? AND t.due_day <= ?
	AND ${PROJECT_GOES_ON}
ORDER BY t.due_day, (t.due_time IS NULL), t.due_time, i.created_at, i.n`;

export const SOMEDAY_SQL = `${SELECT}
	AND t.repeat IS NULL AND t.done_at IS NULL AND t.due_day IS NULL AND NOT ${IS_STEP}
	AND t.project_id IS NULL
ORDER BY i.created_at DESC`;

/**
 * The to-dos of one project, in the order of its sections and then the order the person gave them.
 * A to-do without a section comes first. Their steps come from STEPS_SQL.
 */
export const PROJECT_TODOS_SQL = `${SELECT} AND t.project_id = ?
ORDER BY COALESCE((SELECT s.position FROM project_sections s WHERE s.id = t.section_id AND s.deleted_at IS NULL), -1),
	t.position, i.created_at, i.n`;

/** The checklists in use: the open to-dos that were made from one, the nearest day first. */
export const USES_OPEN_SQL = `${SELECT}
	AND i.id IN (SELECT todo_id FROM checklist_uses) AND t.done_at IS NULL
ORDER BY (t.due_day IS NULL), t.due_day, (t.due_time IS NULL), t.due_time, i.created_at`;

/** Every open to-do that is in a project, in the same order, for "next" and "on your week". */
export const PROJECTS_OPEN_SQL = `${SELECT} AND t.project_id IS NOT NULL AND t.done_at IS NULL
ORDER BY t.project_id,
	COALESCE((SELECT s.position FROM project_sections s WHERE s.id = t.section_id AND s.deleted_at IS NULL), -1),
	t.position, i.created_at, i.n`;

export const HABITS_SQL = `${SELECT}
	AND t.repeat IS NOT NULL
ORDER BY i.created_at, i.n`;

export const ONE_SQL = `${SELECT} AND i.id = ?`;

/** The to-dos written inside one note. */
export const CHILD_TODOS_SQL = `${SELECT} AND i.parent_id = ? ORDER BY i.created_at, i.n`;

/**
 * Every step under a set of to-dos, at any level. The one parameter is a JSON list of their IDs.
 * The steps of one to-do come in the order the person gave them.
 */
export const STEPS_SQL = `
WITH RECURSIVE tree (id, level) AS (
	SELECT value, 1 FROM json_each(?)
	UNION ALL
	SELECT c.id, tree.level + 1 FROM items c JOIN tree ON c.parent_id = tree.id
	WHERE c.kind = 'todo' AND c.deleted_at IS NULL AND tree.level < ${MAX_LEVELS}
)
${SELECT} AND i.id IN (SELECT id FROM tree WHERE level > 1)
ORDER BY t.position, i.created_at, i.n`;
export const stepsParams = (ids: readonly string[]): SqlValue[] => [JSON.stringify(ids)];

/** When each to-do of the last days was done, for the "done" chart. */
export const DONE_SINCE_SQL = `
SELECT t.done_at FROM todos t JOIN items i ON i.id = t.item_id
WHERE i.deleted_at IS NULL AND i.kind = 'todo' AND t.repeat IS NULL AND t.done_at >= ? AND ${OWN_ROW}`;

/** How many to-dos were planned for the days in a range, done or not. */
export const PLANNED_SQL = `
SELECT COUNT(*) AS n FROM todos t JOIN items i ON i.id = t.item_id
WHERE i.deleted_at IS NULL AND i.kind = 'todo' AND t.repeat IS NULL AND t.due_day >= ? AND t.due_day <= ?`;

export const OPEN_COUNT_SQL = `
SELECT COUNT(*) AS n FROM todos t JOIN items i ON i.id = t.item_id
WHERE i.deleted_at IS NULL AND i.kind = 'todo' AND t.repeat IS NULL AND t.done_at IS NULL AND t.due_day IS NOT NULL`;

interface Knot {
	id: string;
	parent_id: string | null;
	level: number;
	done_at: number | null;
}

/** A to-do and every step under it. The to-do itself is level 0. */
const DOWN_SQL = `
WITH RECURSIVE down (id, parent_id, level) AS (
	SELECT id, parent_id, 0 FROM items WHERE id = ?
	UNION ALL
	SELECT c.id, c.parent_id, down.level + 1 FROM items c JOIN down ON c.parent_id = down.id
	WHERE c.kind = 'todo' AND c.deleted_at IS NULL
)
SELECT down.id, down.parent_id, down.level, t.done_at
FROM down JOIN todos t ON t.item_id = down.id ORDER BY down.level`;

/** A to-do and the to-dos it is a step of, nearest first. The to-do itself is level 0. */
const UP_SQL = `
WITH RECURSIVE up (id, parent_id, level) AS (
	SELECT id, parent_id, 0 FROM items WHERE id = ? AND kind = 'todo'
	UNION ALL
	SELECT p.id, p.parent_id, up.level + 1 FROM items p JOIN up ON p.id = up.parent_id
	WHERE p.kind = 'todo' AND p.deleted_at IS NULL
)
SELECT up.id, up.parent_id, up.level, t.done_at
FROM up JOIN todos t ON t.item_id = up.id ORDER BY up.level`;

const KIDS_SQL = `
SELECT c.id, t.done_at FROM items c JOIN todos t ON t.item_id = c.id
WHERE c.parent_id = ? AND c.kind = 'todo' AND c.deleted_at IS NULL`;

/** Opens again every done to-do above `id`: a to-do with an open step is not done. */
async function reopenAbove(db: Db, tx: Tx, id: string): Promise<void> {
	const up = await db.query<Knot>(UP_SQL, [id]);
	for (const a of up.slice(1)) {
		if (a.done_at !== null) tx.update('todos', { item_id: a.id }, { done_at: null }, a.id);
	}
}

/** Opens `id` again, and every done to-do above it. For a to-do that just got an open step. */
export async function reopenFrom(db: Db, tx: Tx, id: string): Promise<void> {
	const up = await db.query<Knot>(UP_SQL, [id]);
	for (const a of up) {
		if (a.done_at !== null) tx.update('todos', { item_id: a.id }, { done_at: null }, a.id);
	}
}

/**
 * Ticks a to-do whose steps are now all done, and so on up. For after a step was taken away:
 * if it was the last open one, the to-do is done. A to-do with no steps left is not touched.
 */
export async function closeIfComplete(
	db: Db,
	deviceId: string,
	id: string,
	at: number = Date.now()
): Promise<void> {
	const tx = new Tx(deviceId, at);
	const nowDone = new Set<string>();
	const up = await db.query<Knot>(UP_SQL, [id]);
	for (const a of up) {
		const kids = await db.query<{ id: string; done_at: number | null }>(KIDS_SQL, [a.id]);
		if (kids.length === 0) break;
		if (!kids.every((k) => k.done_at !== null || nowDone.has(k.id))) break;
		if (a.done_at === null) tx.update('todos', { item_id: a.id }, { done_at: tx.at }, a.id);
		nowDone.add(a.id);
	}
	await tx.commit(db);
}

/**
 * Ticks or unticks a to-do, and keeps the to-dos around it in step, in one write:
 * - ticking it ticks its open steps;
 * - ticking the last open step ticks the to-do above, and so on up;
 * - unticking it opens again the steps that were ticked with it (the ones you ticked yourself
 *   before stay done), and every to-do above it.
 */
export async function setDone(
	db: Db,
	deviceId: string,
	id: string,
	done: boolean,
	at: number = Date.now()
): Promise<void> {
	const tx = new Tx(deviceId, at);
	const down = await db.query<Knot>(DOWN_SQL, [id]);
	if (down.length === 0) return;
	if (!done) {
		const tickedAt = down[0].done_at;
		for (const k of down) {
			if (k.done_at !== null && k.done_at === tickedAt) {
				tx.update('todos', { item_id: k.id }, { done_at: null }, k.id);
			}
		}
		await reopenAbove(db, tx, id);
		await tx.commit(db);
		return;
	}
	const nowDone = new Set<string>();
	for (const k of down) {
		if (k.done_at === null) tx.update('todos', { item_id: k.id }, { done_at: tx.at }, k.id);
		nowDone.add(k.id);
	}
	const up = await db.query<Knot>(UP_SQL, [id]);
	for (const a of up.slice(1)) {
		const kids = await db.query<{ id: string; done_at: number | null }>(KIDS_SQL, [a.id]);
		if (!kids.every((k) => k.done_at !== null || nowDone.has(k.id))) break;
		if (a.done_at === null) tx.update('todos', { item_id: a.id }, { done_at: tx.at }, a.id);
		nowDone.add(a.id);
	}
	await tx.commit(db);
}

/**
 * A to-do whose title contains some text, for "> name" in the bar.
 * The parameters are a LIKE pattern and the text itself.
 * An open to-do wins over a done one, then an exact title, then the shortest title.
 */
export const FIND_TODO_SQL = `
SELECT i.id, i.title FROM items i JOIN todos t ON t.item_id = i.id
WHERE i.deleted_at IS NULL AND i.kind = 'todo' AND t.repeat IS NULL
	AND i.title LIKE ? ESCAPE '\\'
ORDER BY (t.done_at IS NULL) DESC, (lower(i.title) = ?) DESC, length(i.title), i.created_at DESC
LIMIT 1`;

/**
 * The same, for "/start name": only a to-do that is open can be timed.
 */
export const FIND_OPEN_TODO_SQL = FIND_TODO_SQL.replace(
	'AND i.title LIKE ?',
	'AND t.done_at IS NULL AND i.title LIKE ?'
);

export interface TodoChoice {
	id: string;
	title: string;
	due_day: Day | null;
	duration_min: number | null;
}

/**
 * Open to-dos to choose one from, for the timer. The parameter is a LIKE pattern.
 * The ones with a day come first, the nearest day first, then the newest.
 */
export const OPEN_TODOS_FIND_SQL = `
SELECT i.id, i.title, t.due_day, t.duration_min FROM items i JOIN todos t ON t.item_id = i.id
WHERE i.deleted_at IS NULL AND i.kind = 'todo' AND t.repeat IS NULL AND t.done_at IS NULL
	AND i.title LIKE ? ESCAPE '\\'
ORDER BY (t.due_day IS NULL), t.due_day, (t.due_time IS NULL), t.due_time, i.created_at DESC
LIMIT 8`;

/** How many levels a to-do is below the top (0 for a to-do that is not a step). */
async function levelOf(db: Db, id: string): Promise<number> {
	return (await db.query<Knot>(UP_SQL, [id])).length - 1;
}

async function nextPosition(db: Db, parentId: string): Promise<number> {
	const rows = await db.query<{ p: number | null }>(
		`SELECT MAX(t.position) AS p FROM items c JOIN todos t ON t.item_id = c.id
		WHERE c.parent_id = ? AND c.kind = 'todo' AND c.deleted_at IS NULL`,
		[parentId]
	);
	return (rows[0]?.p ?? 0) + 1;
}

/**
 * Adds a step under a to-do. A step has no day of its own: it follows the to-do above it.
 * Returns the new step's ID, or null when the to-do is already at the deepest level.
 */
export async function addStep(
	db: Db,
	deviceId: string,
	parentId: string,
	title: string,
	at: number = Date.now()
): Promise<string | null> {
	const name = title.trim();
	if (!name) return null;
	if (!(await canHoldSteps(db, parentId))) return null;
	const tx = new Tx(deviceId, at);
	const id = newId(at);
	tx.insert(
		'items',
		{ id, kind: 'todo', title: name, parent_id: parentId, created_at: at, updated_at: at },
		id
	);
	tx.insert('todos', { item_id: id, position: await nextPosition(db, parentId) }, id);
	// The to-do above now has an open step, so it is open too.
	const up = await db.query<Knot>(UP_SQL, [parentId]);
	for (const a of up) {
		if (a.done_at !== null) tx.update('todos', { item_id: a.id }, { done_at: null }, a.id);
	}
	await tx.commit(db);
	return id;
}

const STEP_OF_USE_SQL = `
SELECT 1 AS ok FROM items i JOIN checklist_uses u ON u.todo_id = i.parent_id WHERE i.id = ?`;

/**
 * True for a step of a to-do that was made from a checklist. Such steps stay flat, one for
 * each thing: no steps under them, and they are not moved in or out.
 */
async function isStepOfUse(db: Db, id: string): Promise<boolean> {
	return (await db.query(STEP_OF_USE_SQL, [id])).length > 0;
}

/**
 * True when a to-do can take a step: it exists, is not at the deepest level, and is not a
 * step of a checklist in use.
 */
export async function canHoldSteps(db: Db, id: string): Promise<boolean> {
	const level = await levelOf(db, id);
	return level >= 0 && level < MAX_LEVELS - 1 && !(await isStepOfUse(db, id));
}

/** Call after a new open step was put under `parentId`: it places the step last and opens the to-dos above. */
export async function settleNewStep(
	db: Db,
	deviceId: string,
	id: string,
	parentId: string
): Promise<void> {
	const tx = new Tx(deviceId);
	tx.update('todos', { item_id: id }, { position: await nextPosition(db, parentId) }, null, id);
	const up = await db.query<Knot>(UP_SQL, [parentId]);
	for (const a of up) {
		if (a.done_at !== null) tx.update('todos', { item_id: a.id }, { done_at: null }, a.id);
	}
	await tx.commit(db);
}

/**
 * Moves a to-do under another to-do, as its last step. It then follows that to-do's day.
 * Returns false, and changes nothing, when that would go deeper than three levels,
 * would put a to-do under itself, or would move a step of a checklist in use.
 */
export async function nestUnder(
	db: Db,
	deviceId: string,
	id: string,
	parentId: string
): Promise<boolean> {
	if (id === parentId) return false;
	if ((await isStepOfUse(db, id)) || (await isStepOfUse(db, parentId))) return false;
	const down = await db.query<Knot>(DOWN_SQL, [id]);
	if (down.length === 0 || down.some((k) => k.id === parentId)) return false;
	const height = Math.max(...down.map((k) => k.level));
	const parentLevel = await levelOf(db, parentId);
	if (parentLevel < 0 || parentLevel + 1 + height > MAX_LEVELS - 1) return false;
	const tx = new Tx(deviceId);
	tx.update('items', { id }, { parent_id: parentId }, id);
	tx.update(
		'todos',
		{ item_id: id },
		{
			due_day: null,
			due_time: null,
			// A step belongs to the to-do above it. It is in a project only through that to-do,
			// so it is not counted as a to-do of the project a second time.
			project_id: null,
			section_id: null,
			position: await nextPosition(db, parentId)
		},
		id
	);
	if (down[0].done_at === null) {
		const up = await db.query<Knot>(UP_SQL, [parentId]);
		for (const a of up) {
			if (a.done_at !== null) tx.update('todos', { item_id: a.id }, { done_at: null }, a.id);
		}
	}
	await tx.commit(db);
	return true;
}

/**
 * Moves a step one level out: it comes to stand beside the to-do it was a step of.
 * At the top level it takes that to-do's day, project and section, so it stays in the same
 * list, right where it was seen. (Not its time: two to-dos at the same time is not what is meant.)
 */
export async function nestOut(db: Db, deviceId: string, id: string): Promise<boolean> {
	const up = await db.query<Knot>(UP_SQL, [id]);
	if (up.length < 2) return false;
	if (await isStepOfUse(db, id)) return false;
	const parent = up[1];
	const tx = new Tx(deviceId);
	tx.update('items', { id }, { parent_id: parent.parent_id }, id);
	if (up.length === 2) {
		// It is a top-level to-do now, and needs a day of its own to be seen.
		const rows = await db.query<{
			due_day: Day | null;
			project_id: string | null;
			section_id: string | null;
		}>('SELECT due_day, project_id, section_id FROM todos WHERE item_id = ?', [parent.id]);
		const above = rows[0];
		const last = above?.project_id
			? await db.query<{ p: number | null }>(
					'SELECT MAX(position) AS p FROM todos WHERE project_id = ?',
					[above.project_id]
				)
			: [];
		tx.update(
			'todos',
			{ item_id: id },
			{
				due_day: above?.due_day ?? null,
				project_id: above?.project_id ?? null,
				section_id: above?.section_id ?? null,
				position: above?.project_id ? (last[0]?.p ?? 0) + 1 : undefined
			},
			id
		);
	} else {
		tx.update('todos', { item_id: id }, { position: await nextPosition(db, up[2].id) }, id);
	}
	await tx.commit(db);
	return true;
}

const BESIDE_ORDER = 'ORDER BY t.position, i.created_at, i.n';

/**
 * Moves a to-do one place earlier (-1) or later (1) among the to-dos beside it: the steps of
 * the same to-do, or the to-dos of the same section of a project. These are the lists that
 * keep the order the person gives them. Returns false, and changes nothing, anywhere else:
 * the lists of days are in the order of time, and the steps of a checklist in use are in the
 * order of the checklist.
 */
export async function moveTodo(db: Db, deviceId: string, id: string, by: -1 | 1): Promise<boolean> {
	const me = (
		await db.query<{
			parent_id: string | null;
			parent_kind: string | null;
			project_id: string | null;
			section_id: string | null;
		}>(
			`SELECT i.parent_id, (SELECT p.kind FROM items p WHERE p.id = i.parent_id) AS parent_kind,
				t.project_id, t.section_id
			FROM items i JOIN todos t ON t.item_id = i.id
			WHERE i.id = ? AND i.kind = 'todo' AND i.deleted_at IS NULL`,
			[id]
		)
	)[0];
	if (!me) return false;
	let beside: { id: string }[];
	if (me.parent_kind === 'todo') {
		if (await isStepOfUse(db, id)) return false;
		beside = await db.query(
			`SELECT i.id FROM items i JOIN todos t ON t.item_id = i.id
			WHERE i.parent_id = ? AND i.kind = 'todo' AND i.deleted_at IS NULL ${BESIDE_ORDER}`,
			[me.parent_id]
		);
	} else if (me.project_id) {
		beside = await db.query(
			`SELECT i.id FROM items i JOIN todos t ON t.item_id = i.id
			WHERE t.project_id = ? AND t.section_id IS ? AND i.kind = 'todo' AND i.deleted_at IS NULL
				AND NOT ${IS_STEP} ${BESIDE_ORDER}`,
			[me.project_id, me.section_id]
		);
	} else return false;
	const next = movedBy(
		beside,
		beside.findIndex((b) => b.id === id),
		by
	);
	if (!next) return false;
	const tx = new Tx(deviceId);
	// The order is not an edit of the to-dos, so it is logged without an item.
	next.forEach((b, i) => tx.update('todos', { item_id: b.id }, { position: i + 1 }, null, b.id));
	await tx.commit(db);
	return true;
}

export interface TodoPatch {
	title?: string;
	body?: string;
	due_day?: Day | null;
	due_time?: string | null;
	duration_min?: number | null;
	repeat?: string | null;
	tags?: string[];
	project_id?: string | null;
	section_id?: string | null;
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
	// A to-do that leaves its project, or moves to another, leaves its section too.
	if (patch.project_id !== undefined && patch.section_id === undefined) patch.section_id = null;
	for (const key of [
		'due_day',
		'due_time',
		'duration_min',
		'repeat',
		'project_id',
		'section_id'
	] as const) {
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

/** Deletes an item. A to-do takes its steps with it. */
export async function deleteItem(db: Db, deviceId: string, id: string): Promise<void> {
	const tx = new Tx(deviceId);
	tx.update('items', { id }, { deleted_at: tx.at }, id);
	const down = await db.query<Knot>(DOWN_SQL, [id]);
	for (const k of down.slice(1)) tx.update('items', { id: k.id }, { deleted_at: tx.at }, k.id);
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
			case 'project_id':
				return v ? 'Put in a project' : 'Taken out of its project';
			case 'section_id':
				return v ? 'Moved to another section' : null;
		}
	}
	if (c.tbl === 'items' && c.col === 'parent_id')
		return v ? 'Made a step' : 'Moved out of its to-do';
	if (c.tbl === 'items' && c.col === 'kind' && v === 'project') return 'Made a project';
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
