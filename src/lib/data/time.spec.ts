import { describe, expect, it } from 'vitest';
import type { Db } from '#lib/db/driver.js';
import { openTestDb } from '#lib/db/test-db.js';
import {
	DEFAULT_SETTINGS,
	blockMs,
	clockText,
	nextBlock,
	phaseText,
	remainingMs,
	type Cursor
} from '#lib/timer/core.js';
import { addItem } from './add';
import { ACTIVITY_SQL } from './calendar';
import { HISTORY_SQL } from './tasks';
import {
	ITEM_SESSIONS_SQL,
	RUNNING_SQL,
	TRACKED_SQL,
	addManualTime,
	finishBlockIfOver,
	getCursor,
	getSettings,
	nextTimerBlock,
	pauseTimer,
	restartBlock,
	resumeTimer,
	setSettings,
	startTimer,
	stopTimer,
	type SessionRow,
	type TrackedRow
} from './time';

const DEVICE = 'test-device';
const T0 = new Date(2026, 10, 20, 9, 0).getTime();
const MIN = 60_000;

const todo = (db: Db, title: string) => addItem(db, DEVICE, { kind: 'todo', title, at: T0 });
const running = async (db: Db) => (await db.query<SessionRow>(RUNNING_SQL))[0];
const tracked = async (db: Db, id: string) =>
	(await db.query<TrackedRow>(TRACKED_SQL)).find((t) => t.item_id === id);

describe('the rules of the timer', () => {
	const c: Cursor = { itemId: 'a', mode: 'pomodoro', phase: 'focus', block: 1, spentMs: 0 };

	it('know the length of a block, what is left, and what comes next', () => {
		expect(blockMs(c, DEFAULT_SETTINGS)).toBe(25 * MIN);
		expect(remainingMs(c, DEFAULT_SETTINGS, T0, T0 + 10 * MIN)).toBe(15 * MIN);
		expect(remainingMs({ ...c, spentMs: 20 * MIN }, DEFAULT_SETTINGS, null, T0)).toBe(5 * MIN);
		expect(remainingMs(c, DEFAULT_SETTINGS, T0, T0 + 60 * MIN)).toBe(0);

		const rest = nextBlock(c);
		expect([rest.phase, rest.block]).toEqual(['break', 1]);
		expect(blockMs(rest, DEFAULT_SETTINGS)).toBe(5 * MIN);
		expect(nextBlock(rest)).toMatchObject({ phase: 'focus', block: 2 });
		// After the fourth block the break is long, and then it starts at block 1 again.
		const long = nextBlock({ ...c, block: 4 });
		expect(blockMs(long, DEFAULT_SETTINGS)).toBe(15 * MIN);
		expect(phaseText(long)).toBe('long break');
		expect(nextBlock(long)).toMatchObject({ phase: 'focus', block: 1 });
	});

	it('write the time as a clock', () => {
		expect(clockText(18 * MIN + 24_000)).toBe('18:24');
		expect(clockText(0)).toBe('00:00');
		expect(clockText(62 * MIN + 5000)).toBe('1:02:05');
		expect(phaseText({ ...c, block: 2 })).toBe('focus · block 2 of 4');
		expect(phaseText({ ...c, mode: 'stopwatch' })).toBe('stopwatch');
	});
});

describe('the timer', () => {
	it('tracks time on a to-do through a pause, and keeps it when it stops', async () => {
		const db = await openTestDb();
		const a = await todo(db, 'Draft the model');
		await startTimer(db, DEVICE, a, 'pomodoro', T0);
		expect((await running(db)).kind).toBe('focus');

		await pauseTimer(db, DEVICE, T0 + 10 * MIN);
		expect(await running(db)).toBeUndefined();
		expect(await getCursor(db)).toMatchObject({
			itemId: a,
			phase: 'focus',
			block: 1,
			spentMs: 10 * MIN
		});

		await resumeTimer(db, DEVICE, T0 + 30 * MIN);
		await stopTimer(db, DEVICE, T0 + 36 * MIN);
		expect(await getCursor(db)).toBeNull();
		expect(await tracked(db, a)).toMatchObject({ ms: 16 * MIN, blocks: 2 });
		const sessions = await db.query<SessionRow>(ITEM_SESSIONS_SQL, [a]);
		expect(sessions.map((s) => (s.ended_at! - s.started_at) / MIN)).toEqual([6, 10]);
	});

	it('runs one timer at a time', async () => {
		const db = await openTestDb();
		const a = await todo(db, 'First');
		const b = await todo(db, 'Second');
		await startTimer(db, DEVICE, a, 'stopwatch', T0);
		await startTimer(db, DEVICE, b, undefined, T0 + 7 * MIN);
		expect((await running(db)).item_id).toBe(b);
		expect((await running(db)).kind).toBe('stopwatch');
		expect((await tracked(db, a))?.ms).toBe(7 * MIN);
		// The database itself refuses a second running session.
		await expect(
			db.write(
				[{ sql: `INSERT INTO time_sessions (id, kind, started_at) VALUES ('x', 'break', 1)` }],
				['time_sessions']
			)
		).rejects.toThrow();
	});

	it('ends a block at its own end, however late the clock is looked at', async () => {
		const db = await openTestDb();
		const a = await todo(db, 'Draft the model');
		await startTimer(db, DEVICE, a, 'pomodoro', T0);
		expect(await finishBlockIfOver(db, DEVICE, T0 + 24 * MIN)).toBeNull();

		// The tab slept for an hour. The block still counts 25 minutes, and the break began then.
		expect(await finishBlockIfOver(db, DEVICE, T0 + 85 * MIN)).toBe('focus');
		expect((await tracked(db, a))?.ms).toBe(25 * MIN);
		const rest = await running(db);
		expect([rest.kind, rest.item_id, rest.started_at]).toEqual(['break', null, T0 + 25 * MIN]);

		// The break ends too. The next focus block waits for a click, by the usual settings.
		expect(await finishBlockIfOver(db, DEVICE, T0 + 85 * MIN)).toBe('break');
		expect(await running(db)).toBeUndefined();
		expect(await getCursor(db)).toMatchObject({ phase: 'focus', block: 2, spentMs: 0 });
		// A break is not time on the to-do.
		expect((await tracked(db, a))?.ms).toBe(25 * MIN);
	});

	it('can skip to the break, start a block again, and take time added by hand', async () => {
		const db = await openTestDb();
		const a = await todo(db, 'Draft the model');
		await startTimer(db, DEVICE, a, 'pomodoro', T0);
		await nextTimerBlock(db, DEVICE, true, T0 + 12 * MIN);
		expect((await running(db)).kind).toBe('break');
		await restartBlock(db, DEVICE, T0 + 14 * MIN);
		expect(await getCursor(db)).toMatchObject({ phase: 'break', spentMs: 0 });

		await addManualTime(db, DEVICE, a, 30, T0);
		expect((await tracked(db, a))?.ms).toBe(42 * MIN);
	});

	it('keeps its lengths, within sensible bounds', async () => {
		const db = await openTestDb();
		expect(await getSettings(db)).toEqual(DEFAULT_SETTINGS);
		await setSettings(db, { focusMin: 50, breakMin: 0, bell: false });
		expect(await getSettings(db)).toMatchObject({
			focusMin: 50,
			breakMin: 1,
			longMin: 15,
			bell: false
		});
	});

	it('does not show as edits of the to-do', async () => {
		const db = await openTestDb();
		const a = await todo(db, 'Draft the model');
		const before = (await db.query(HISTORY_SQL, [a])).length;
		await startTimer(db, DEVICE, a, 'pomodoro', T0);
		await stopTimer(db, DEVICE, T0 + 5 * MIN);
		expect(await db.query(HISTORY_SQL, [a])).toHaveLength(before);
		const marks = await db.query<{ tbl: string }>(ACTIVITY_SQL, [0, T0 + 100 * MIN]);
		expect(marks.some((m) => m.tbl === 'time_sessions')).toBe(false);
	});
});
