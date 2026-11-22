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
}

const SELECT = `
SELECT s.id, s.item_id, i.title, s.kind, s.block_no, s.started_at, s.ended_at
FROM time_sessions s LEFT JOIN items i ON i.id = s.item_id
WHERE s.deleted_at IS NULL`;

export const TIME_TABLES = ['time_sessions', 'items', 'meta'] as const;

/** The session that is running, if one is. */
export const RUNNING_SQL = `${SELECT} AND s.ended_at IS NULL`;
/** The sessions that started in a span of time, oldest first. */
export const SESSIONS_BETWEEN_SQL = `${SELECT} AND s.started_at >= ? AND s.started_at < ? ORDER BY s.started_at, s.id`;
/** The sessions of one to-do, newest first. */
export const ITEM_SESSIONS_SQL = `${SELECT} AND s.item_id = ? ORDER BY s.started_at DESC, s.id DESC`;
export const daySessionsParams = (day: Day): SqlValue[] => dayRange(day);

export interface TrackedRow {
	item_id: string;
	/** Time in sessions that have ended, in milliseconds. A running session is added on screen. */
	ms: number;
	/** How many focus blocks were started. */
	blocks: number;
}

/** For each to-do: the time tracked on it. Breaks do not count. */
export const TRACKED_SQL = `
SELECT s.item_id, COALESCE(SUM(s.ended_at - s.started_at), 0) AS ms, COALESCE(SUM(s.kind = 'focus'), 0) AS blocks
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

export async function setSettings(db: Db, patch: Partial<TimerSettings>): Promise<void> {
	const next = { ...(await getSettings(db)), ...patch };
	const minutes = (n: number, max: number) => Math.min(max, Math.max(1, Math.round(n) || 1));
	next.focusMin = minutes(next.focusMin, 180);
	next.breakMin = minutes(next.breakMin, 60);
	next.longMin = minutes(next.longMin, 120);
	await db.write(
		[{ sql: SET_META_SQL, params: ['timer_settings', JSON.stringify(next)] }],
		['meta']
	);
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

/** Ends the session that is running, if one is. Returns how long it ran, in milliseconds. */
async function close(db: Db, tx: Tx, at: number): Promise<number> {
	const running = (await db.query<SessionRow>(RUNNING_SQL))[0];
	if (!running) return 0;
	const end = Math.max(running.started_at, at);
	tx.update('time_sessions', { id: running.id }, { ended_at: end }, null);
	return end - running.started_at;
}

/**
 * Starts the timer on a to-do. One timer runs at a time: a timer on another to-do is stopped,
 * and its time is kept. Starting the to-do that is paused goes on where it was.
 */
export async function startTimer(
	db: Db,
	deviceId: string,
	itemId: string,
	mode?: TimerMode,
	at: number = Date.now()
): Promise<void> {
	const tx = new Tx(deviceId, at);
	const was = await getCursor(db);
	const ran = await close(db, tx, at);
	const same = was && was.itemId === itemId && (!mode || mode === was.mode);
	const cursor: Cursor = same
		? { ...was, spentMs: was.spentMs + ran }
		: { itemId, mode: mode ?? was?.mode ?? 'pomodoro', phase: 'focus', block: 1, spentMs: 0 };
	open(tx, cursor, at);
	await commit(db, tx, cursor);
}

/** Pauses: the session ends, and the timer keeps its place. */
export async function pauseTimer(db: Db, deviceId: string, at: number = Date.now()): Promise<void> {
	const was = await getCursor(db);
	if (!was) return;
	const tx = new Tx(deviceId, at);
	const ran = await close(db, tx, at);
	await commit(db, tx, { ...was, spentMs: was.spentMs + ran });
}

/** Goes on after a pause. */
export async function resumeTimer(
	db: Db,
	deviceId: string,
	at: number = Date.now()
): Promise<void> {
	const was = await getCursor(db);
	if (!was) return;
	const tx = new Tx(deviceId, at);
	const ran = await close(db, tx, at);
	const cursor = { ...was, spentMs: was.spentMs + ran };
	open(tx, cursor, at);
	await commit(db, tx, cursor);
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
	const tx = new Tx(deviceId, at);
	await close(db, tx, at);
	const cursor = nextBlock(was);
	if (run) open(tx, cursor, at);
	await commit(db, tx, cursor);
}

/**
 * Call when the clock may have passed the end of a pomodoro block. If it has, the session ends
 * at the moment the block was over (not at "now": a sleeping tab must not add time), and the
 * next block starts if the settings say so. Returns the phase that ended, or null.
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
	const tx = new Tx(deviceId, end);
	await close(db, tx, end);
	const cursor = nextBlock(was);
	const run = cursor.phase === 'break' ? settings.autoBreak : settings.autoFocus;
	if (run) open(tx, cursor, end);
	await commit(db, tx, cursor);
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

/** Takes a session away, for time that was tracked by mistake. */
export async function removeSession(db: Db, deviceId: string, id: string): Promise<void> {
	const tx = new Tx(deviceId);
	tx.update('time_sessions', { id }, { deleted_at: tx.at }, null);
	await tx.commit(db);
}

/** How long the current block of a cursor is. For screens that have the cursor and the settings. */
export const lengthOf = blockMs;
