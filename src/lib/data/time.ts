// Time tracking: sessions with a start and an end, and the timer that makes them.
// The timer's place (which to-do, which block, how much of it is spent) is kept in `meta`,
// so a paused timer and a reload both find it again.
// Session rows are logged without an item, so they are not shown as edits of the to-do.

import type { Db, SqlValue } from '#lib/db/driver.js';
import { Tx } from '#lib/db/tx.js';
import {
	DEFAULT_SETTINGS,
	blockMs,
	endsAt,
	nextBlock,
	startsItself,
	type Cursor,
	type TimerMode,
	type TimerSettings
} from '#lib/timer/core.js';
import { dayRange, type Day } from '#lib/utils/dates.js';
import { newId } from '#lib/utils/ids.js';

export type SessionKind = 'focus' | 'stopwatch' | 'break' | 'manual';

export interface SessionRow {
	id: string;
	item_id: string | null;
	/** The title of the to-do. Null for a break. */
	title: string | null;
	kind: SessionKind;
	block_no: number | null;
	started_at: number;
	ended_at: number | null;
	/** 1 for a focus block that ran to its end. */
	completed: number;
}

// The timer is one for the person, not one for each space: it goes on when another space is
// opened. So a session finds its to-do in `all_items`, whichever space the to-do is in.
const SELECT = `
SELECT s.id, s.item_id, i.title, s.kind, s.block_no, s.started_at, s.ended_at, s.completed
FROM time_sessions s LEFT JOIN all_items i ON i.id = s.item_id
WHERE s.deleted_at IS NULL`;

export const TIME_TABLES = ['time_sessions', 'items', 'todos', 'meta'] as const;

/** The session that is running, if one is. */
export const RUNNING_SQL = `${SELECT} AND s.ended_at IS NULL`;
/** True for a session of the space that is open. A break belongs to no to-do, so it is in every space. Use with the alias `s`. */
export const SESSION_HERE = `(s.item_id IS NULL OR s.item_id IN (SELECT id FROM items))`;
/** The sessions of this space that started in a span of time, oldest first. */
export const SESSIONS_BETWEEN_SQL = `${SELECT} AND ${SESSION_HERE} AND s.started_at >= ? AND s.started_at < ? ORDER BY s.started_at, s.id`;
/** The sessions of one to-do, newest first. */
export const ITEM_SESSIONS_SQL = `${SELECT} AND s.item_id = ? ORDER BY s.started_at DESC, s.id DESC`;
export const daySessionsParams = (day: Day): SqlValue[] => dayRange(day);

export interface TrackedRow {
	item_id: string;
	/** Time in sessions that have ended, in milliseconds. A running session is added on screen. */
	ms: number;
	/** How many focus blocks ran to their end. A block that was paused on the way counts once. */
	blocks: number;
}

/** For each to-do: the time tracked on it. Breaks do not count. */
export const TRACKED_SQL = `
SELECT s.item_id, COALESCE(SUM(s.ended_at - s.started_at), 0) AS ms, COALESCE(SUM(s.kind = 'focus' AND s.completed), 0) AS blocks
FROM time_sessions s
WHERE s.deleted_at IS NULL AND s.item_id IS NOT NULL AND s.kind <> 'break'
GROUP BY s.item_id`;

export interface EstimateRow {
	id: string;
	title: string;
	duration_min: number | null;
	/** Time tracked since the start that was asked for, in milliseconds, in sessions that have ended. */
	ms: number;
	done_at: number | null;
}

/** To-dos with time tracked since a moment, most time first, with their estimates. */
export const ESTIMATES_SQL = `
SELECT i.id, i.title, t.duration_min, t.done_at, COALESCE(SUM(s.ended_at - s.started_at), 0) AS ms
FROM time_sessions s
JOIN items i ON i.id = s.item_id AND i.deleted_at IS NULL
JOIN todos t ON t.item_id = i.id
WHERE s.deleted_at IS NULL AND s.kind <> 'break' AND s.started_at >= ?
GROUP BY i.id
ORDER BY MAX(s.started_at) DESC
LIMIT 8`;

// ---- what is kept in meta ----

const META_SQL = 'SELECT value FROM meta WHERE key = ?';
const SET_META_SQL =
	'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value';

async function readJson<T>(db: Db, key: string): Promise<T | null> {
	const rows = await db.query<{ value: string }>(META_SQL, [key]);
	if (!rows.length) return null;
	try {
		return JSON.parse(rows[0].value) as T;
	} catch {
		return null;
	}
}

export async function getSettings(db: Db): Promise<TimerSettings> {
	return {
		...DEFAULT_SETTINGS,
		...((await readJson<Partial<TimerSettings>>(db, 'timer_settings')) ?? {})
	};
}

/**
 * Changes the settings. If the block that is running is already longer than its new length,
 * it ends now (not in the past: the time that was worked is kept), and what comes next
 * follows the settings, as when a block ends by itself.
 */
export async function setSettings(
	db: Db,
	deviceId: string,
	patch: Partial<TimerSettings>,
	at: number = Date.now()
): Promise<void> {
	const next = { ...(await getSettings(db)), ...patch };
	const minutes = (n: number, max: number) => Math.min(max, Math.max(1, Math.round(n) || 1));
	next.focusMin = minutes(next.focusMin, 180);
	next.breakMin = minutes(next.breakMin, 60);
	next.longMin = minutes(next.longMin, 120);
	if (next.mode !== 'stopwatch') next.mode = 'pomodoro';
	await db.write(
		[{ sql: SET_META_SQL, params: ['timer_settings', JSON.stringify(next)] }],
		['meta']
	);
	const was = await getCursor(db);
	const running = (await db.query<SessionRow>(RUNNING_SQL))[0];
	if (!was || !running || was.mode !== 'pomodoro') return;
	if (at - running.started_at + was.spentMs < blockMs(was, next)) return;
	await endBlock(db, deviceId, was, next, Math.max(running.started_at, at), at);
}

export const getCursor = (db: Db): Promise<Cursor | null> => readJson<Cursor>(db, 'timer');

const cursorStmt = (c: Cursor | null) =>
	c
		? { sql: SET_META_SQL, params: ['timer', JSON.stringify(c)] as SqlValue[] }
		: { sql: "DELETE FROM meta WHERE key = 'timer'", params: [] as SqlValue[] };

// ---- the timer ----

/** Writes session changes and the timer's place in one batch. */
async function commit(db: Db, tx: Tx, cursor: Cursor | null): Promise<void> {
	tx.raw(cursorStmt(cursor).sql, cursorStmt(cursor).params, ['meta']);
	await tx.commit(db);
}

function open(tx: Tx, c: Cursor, at: number): void {
	const isBreak = c.mode === 'pomodoro' && c.phase === 'break';
	tx.insert(
		'time_sessions',
		{
			id: newId(at),
			item_id: isBreak ? null : c.itemId,
			kind: c.mode === 'stopwatch' ? 'stopwatch' : c.phase,
			block_no: c.mode === 'pomodoro' ? c.block : null,
			started_at: at
		},
		null
	);
}

/**
 * Ends the session that is running, if one is. Returns how long it ran, in milliseconds.
 * `completed` marks a focus block that ran to its end.
 */
async function close(db: Db, tx: Tx, at: number, completed = false): Promise<number> {
	const running = (await db.query<SessionRow>(RUNNING_SQL))[0];
	if (!running) return 0;
	const end = Math.max(running.started_at, at);
	tx.update(
		'time_sessions',
		{ id: running.id },
		{ ended_at: end, completed: completed && running.kind === 'focus' ? 1 : undefined },
		null
	);
	return end - running.started_at;
}

const OPEN_TODO_SQL = `
SELECT 1 AS ok FROM all_items i JOIN todos t ON t.item_id = i.id
WHERE i.id = ? AND i.deleted_at IS NULL AND t.done_at IS NULL`;

/**
 * True while the to-do is there and not done. Only such a to-do is timed.
 * A timer on no to-do (null) has nothing that can be done or gone, so it can always go on.
 */
async function isOpenTodo(db: Db, itemId: string | null): Promise<boolean> {
	if (itemId === null) return true;
	return (await db.query(OPEN_TODO_SQL, [itemId])).length > 0;
}

/**
 * Stops the timer if its to-do is done or deleted, in whatever way that came about: ticked
 * itself, ticked with the to-do above it, ticked when its last step was, deleted with a
 * project, or cleared with the sample data. Returns true if it stopped the timer.
 */
export async function stopTimerIfGone(
	db: Db,
	deviceId: string,
	at: number = Date.now()
): Promise<boolean> {
	const was = await getCursor(db);
	if (!was || (await isOpenTodo(db, was.itemId))) return false;
	await stopTimer(db, deviceId, at);
	return true;
}

/**
 * Starts the timer on a to-do. One timer runs at a time: a timer on another to-do is stopped,
 * and its time is kept. Starting the to-do that is paused goes on where it was, and starting
 * the one that is running changes nothing. Returns false for a to-do that is done or gone.
 * With null for the to-do, the time is on no to-do: `putOnTodo` gives it one afterwards.
 */
export async function startTimer(
	db: Db,
	deviceId: string,
	itemId: string | null,
	mode?: TimerMode,
	at: number = Date.now()
): Promise<boolean> {
	if (!(await isOpenTodo(db, itemId))) return false;
	const was = await getCursor(db);
	const same = was && was.itemId === itemId && (!mode || mode === was.mode);
	if (same && (await db.query(RUNNING_SQL)).length) return true;
	const settings = await getSettings(db);
	const tx = new Tx(deviceId, at);
	const ran = await close(db, tx, at);
	const cursor: Cursor = same
		? { ...was, spentMs: was.spentMs + ran }
		: { itemId, mode: mode ?? was?.mode ?? settings.mode, phase: 'focus', block: 1, spentMs: 0 };
	open(tx, cursor, at);
	rememberMode(tx, settings, cursor.mode);
	await commit(db, tx, cursor);
	return true;
}

/** Keeps the kind of timer as the one to use next time, in the same write. */
function rememberMode(tx: Tx, settings: TimerSettings, mode: TimerMode): void {
	if (settings.mode === mode) return;
	tx.raw(SET_META_SQL, ['timer_settings', JSON.stringify({ ...settings, mode })], ['meta']);
}

/** Pauses: the session ends, and the timer keeps its place. */
export async function pauseTimer(db: Db, deviceId: string, at: number = Date.now()): Promise<void> {
	const was = await getCursor(db);
	if (!was) return;
	const tx = new Tx(deviceId, at);
	const ran = await close(db, tx, at);
	await commit(db, tx, { ...was, spentMs: was.spentMs + ran });
}

/** Goes on after a pause. If the to-do is done or gone by now, the timer is cleared. */
export async function resumeTimer(
	db: Db,
	deviceId: string,
	at: number = Date.now()
): Promise<void> {
	const was = await getCursor(db);
	if (!was) return;
	// A second click on Resume, or a click in another tab: it is running already.
	if ((await db.query(RUNNING_SQL)).length) return;
	if (!(await isOpenTodo(db, was.itemId))) return stopTimer(db, deviceId, at);
	const tx = new Tx(deviceId, at);
	open(tx, was, at);
	await commit(db, tx, was);
}

/**
 * Stops the timer and throws away the session that is running: the time since Start or Resume
 * was pressed last. Time tracked before that is kept. For a timer that was left on by mistake.
 */
export async function discardTimer(
	db: Db,
	deviceId: string,
	at: number = Date.now()
): Promise<void> {
	const running = (await db.query<SessionRow>(RUNNING_SQL))[0];
	const tx = new Tx(deviceId, at);
	if (running) {
		tx.update(
			'time_sessions',
			{ id: running.id },
			{ ended_at: Math.max(running.started_at, at), deleted_at: at },
			null
		);
	}
	await commit(db, tx, null);
}

/** Stops the timer. The time that was tracked is kept. */
export async function stopTimer(db: Db, deviceId: string, at: number = Date.now()): Promise<void> {
	const tx = new Tx(deviceId, at);
	await close(db, tx, at);
	await commit(db, tx, null);
}

/**
 * Goes to what comes next: the break after a focus block, or the next focus block after a break.
 * `run` says whether the next block starts at once.
 */
export async function nextTimerBlock(
	db: Db,
	deviceId: string,
	run: boolean,
	at: number = Date.now()
): Promise<void> {
	const was = await getCursor(db);
	if (!was || was.mode !== 'pomodoro') return;
	if (!(await isOpenTodo(db, was.itemId))) return stopTimer(db, deviceId, at);
	const tx = new Tx(deviceId, at);
	await close(db, tx, at);
	const cursor = nextBlock(was);
	if (run) open(tx, cursor, at);
	await commit(db, tx, cursor);
}

/**
 * Ends the block that is running at `end`, as a block that ran its full length, and goes to
 * what comes next. `now` is when this was noticed, which decides if the next block starts.
 */
async function endBlock(
	db: Db,
	deviceId: string,
	was: Cursor,
	settings: TimerSettings,
	end: number,
	now: number
): Promise<void> {
	const tx = new Tx(deviceId, end);
	await close(db, tx, end, true);
	if (!(await isOpenTodo(db, was.itemId))) return commit(db, tx, null);
	const cursor = nextBlock(was);
	if (startsItself(cursor, settings, end, now)) open(tx, cursor, end);
	await commit(db, tx, cursor);
}

/**
 * Call when the clock may have passed the end of a pomodoro block. If it has, the session ends
 * at the moment the block was over (not at "now": a sleeping tab must not add time), and the
 * next block starts if the settings say so (see `startsItself`). Returns the phase that ended,
 * or null.
 */
export async function finishBlockIfOver(
	db: Db,
	deviceId: string,
	now: number = Date.now()
): Promise<'focus' | 'break' | null> {
	const was = await getCursor(db);
	const running = (await db.query<SessionRow>(RUNNING_SQL))[0];
	if (!was || !running || was.mode !== 'pomodoro') return null;
	const settings = await getSettings(db);
	const end = endsAt(was, settings, running.started_at);
	if (now < end) return null;
	await endBlock(db, deviceId, was, settings, end, now);
	return was.phase;
}

/** Starts the current block again from its full length. */
export async function restartBlock(
	db: Db,
	deviceId: string,
	at: number = Date.now()
): Promise<void> {
	const was = await getCursor(db);
	if (!was) return;
	const tx = new Tx(deviceId, at);
	await close(db, tx, at);
	await commit(db, tx, { ...was, spentMs: 0 });
}

/** Changes between the pomodoro timer and the stopwatch. The timer is paused at the start of a block. */
export async function setTimerMode(
	db: Db,
	deviceId: string,
	mode: TimerMode,
	at: number = Date.now()
): Promise<void> {
	const was = await getCursor(db);
	if (!was || was.mode === mode) return;
	const tx = new Tx(deviceId, at);
	await close(db, tx, at);
	rememberMode(tx, await getSettings(db), mode);
	await commit(db, tx, { ...was, mode, phase: 'focus', spentMs: 0 });
}

/** Adds time to a to-do by hand: so many minutes, ending at a moment. */
export async function addManualTime(
	db: Db,
	deviceId: string,
	itemId: string,
	minutes: number,
	endAt: number = Date.now()
): Promise<void> {
	const min = Math.round(minutes);
	if (!(min > 0)) return;
	const tx = new Tx(deviceId, endAt);
	tx.insert(
		'time_sessions',
		{
			id: newId(endAt),
			item_id: itemId,
			kind: 'manual',
			started_at: endAt - min * 60_000,
			ended_at: endAt
		},
		null
	);
	await tx.commit(db);
}

/**
 * Takes a session away, for time that was tracked by mistake.
 * Not the one that is running: that one is stopped or discarded.
 */
export async function removeSession(db: Db, deviceId: string, id: string): Promise<void> {
	const rows = await db.query<{ ended_at: number | null }>(
		'SELECT ended_at FROM time_sessions WHERE id = ? AND deleted_at IS NULL',
		[id]
	);
	if (!rows.length || rows[0].ended_at === null) return;
	const tx = new Tx(deviceId);
	tx.update('time_sessions', { id }, { deleted_at: tx.at }, null);
	await tx.commit(db);
}

/**
 * Puts time that was tracked on no to-do onto a to-do: one session, or with no session named,
 * all of them. If the timer is on no to-do, it is on this one from now on. Breaks stay breaks.
 * Returns how many sessions were moved.
 */
export async function putOnTodo(
	db: Db,
	deviceId: string,
	itemId: string,
	sessionId?: string
): Promise<number> {
	const found = await db.query(
		`SELECT 1 AS ok FROM all_items i JOIN todos t ON t.item_id = i.id
		WHERE i.id = ? AND i.deleted_at IS NULL`,
		[itemId]
	);
	if (!found.length) return 0;
	const free = await db.query<{ id: string; ended_at: number | null }>(
		`SELECT id, ended_at FROM time_sessions
		WHERE item_id IS NULL AND kind <> 'break' AND deleted_at IS NULL AND (? IS NULL OR id = ?)`,
		[sessionId ?? null, sessionId ?? null]
	);
	if (!free.length) return 0;
	const tx = new Tx(deviceId);
	for (const s of free) tx.update('time_sessions', { id: s.id }, { item_id: itemId }, itemId);
	const was = await getCursor(db);
	// The timer follows its time: the session that is running, or all of the time when none is named.
	const follows = !!was && was.itemId === null && (!sessionId || free.some((s) => !s.ended_at));
	if (follows)
		tx.raw(cursorStmt({ ...was, itemId }).sql, cursorStmt({ ...was, itemId }).params, ['meta']);
	await tx.commit(db);
	return free.length;
}
