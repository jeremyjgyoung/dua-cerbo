import { describe, expect, it } from 'vitest';
import type { Db } from '#lib/db/driver.js';
import { openTestDb } from '#lib/db/test-db.js';
import {
	DEFAULT_SETTINGS,
	blockMs,
	clockText,
	makeQueue,
	nextBlock,
	phaseText,
	remainingMs,
	startsItself,
	type Cursor
} from '#lib/timer/core.js';
import { clearAll } from '#lib/db/seed.js';
import { addItem } from './add';
import { ACTIVITY_SQL } from './calendar';
import { likeContains } from './search';
import {
	FIND_OPEN_TODO_SQL,
	HISTORY_SQL,
	OPEN_TODOS_FIND_SQL,
	addStep,
	deleteItem,
	setDone,
	type TodoChoice
} from './tasks';
import {
	ITEM_SESSIONS_SQL,
	RUNNING_SQL,
	TRACKED_SQL,
	addManualTime,
	discardTimer,
	finishBlockIfOver,
	getCursor,
	getSettings,
	nextTimerBlock,
	pauseTimer,
	putOnTodo,
	removeSession,
	restartBlock,
	resumeTimer,
	setSettings,
	setTimerMode,
	startTimer,
	stopTimer,
	stopTimerIfGone,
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

	it('start a break however late, but a focus block only if someone is there', () => {
		const both = { ...DEFAULT_SETTINGS, autoBreak: true, autoFocus: true };
		expect(startsItself({ phase: 'break' }, both, T0, T0 + 300 * MIN)).toBe(true);
		expect(startsItself({ phase: 'focus' }, both, T0, T0 + 1 * MIN)).toBe(true);
		expect(startsItself({ phase: 'focus' }, both, T0, T0 + 3 * MIN)).toBe(false);
		expect(startsItself({ phase: 'focus' }, DEFAULT_SETTINGS, T0, T0)).toBe(false);
		expect(startsItself({ phase: 'break' }, { ...both, autoBreak: false }, T0, T0)).toBe(false);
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
		// The block was paused and then stopped early: no block was finished.
		expect(await tracked(db, a)).toMatchObject({ ms: 16 * MIN, blocks: 0 });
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
		expect(await tracked(db, a)).toMatchObject({ ms: 25 * MIN, blocks: 1 });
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
		await setSettings(db, DEVICE, { focusMin: 50, breakMin: 0, bell: false });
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

	it('counts a block that was paused on the way as one block', async () => {
		const db = await openTestDb();
		const a = await todo(db, 'Draft the model');
		await startTimer(db, DEVICE, a, 'pomodoro', T0);
		await pauseTimer(db, DEVICE, T0 + 10 * MIN);
		await resumeTimer(db, DEVICE, T0 + 20 * MIN);
		// 15 minutes were left, so the block is over at 09:35.
		expect(await finishBlockIfOver(db, DEVICE, T0 + 35 * MIN)).toBe('focus');
		expect(await tracked(db, a)).toMatchObject({ ms: 25 * MIN, blocks: 1 });
	});

	it('takes two clicks on Start as one', async () => {
		const db = await openTestDb();
		const a = await todo(db, 'Draft the model');
		const errors: unknown[] = [];
		const run = makeQueue((e) => errors.push(e));
		await Promise.all([
			run(() => startTimer(db, DEVICE, a, 'pomodoro', T0)),
			run(() => startTimer(db, DEVICE, a, 'pomodoro', T0 + 1)),
			run(() => resumeTimer(db, DEVICE, T0 + 2))
		]);
		expect(errors).toEqual([]);
		const sessions = await db.query<SessionRow>(ITEM_SESSIONS_SQL, [a]);
		expect(sessions).toHaveLength(1);
		expect(sessions[0].started_at).toBe(T0);

		// A job that fails is reported, and the next one still runs.
		await run(() => Promise.reject(new Error('no')));
		await run(() => stopTimer(db, DEVICE, T0 + MIN));
		expect(errors).toHaveLength(1);
		expect(await getCursor(db)).toBeNull();
	});

	it('stops when its to-do is ticked or deleted, also with the to-do above it', async () => {
		const db = await openTestDb();
		const parent = await todo(db, 'Plan the trip');
		const step = (await addStep(db, DEVICE, parent, 'Book the flights', T0))!;
		await startTimer(db, DEVICE, step, 'stopwatch', T0);
		expect(await stopTimerIfGone(db, DEVICE, T0 + MIN)).toBe(false);

		// Ticking the to-do above ticks the step. The timer was on the step.
		await setDone(db, DEVICE, parent, true, T0 + 5 * MIN);
		expect(await stopTimerIfGone(db, DEVICE, T0 + 5 * MIN)).toBe(true);
		expect(await getCursor(db)).toBeNull();
		expect(await running(db)).toBeUndefined();
		expect((await tracked(db, step))?.ms).toBe(5 * MIN);
		// A done to-do is not timed.
		expect(await startTimer(db, DEVICE, step, 'stopwatch', T0 + 6 * MIN)).toBe(false);

		await setDone(db, DEVICE, parent, false, T0 + 7 * MIN);
		expect(await startTimer(db, DEVICE, step, 'stopwatch', T0 + 8 * MIN)).toBe(true);
		await deleteItem(db, DEVICE, parent);
		expect(await stopTimerIfGone(db, DEVICE, T0 + 9 * MIN)).toBe(true);
		expect(await running(db)).toBeUndefined();
	});

	it('is cleared, not broken, when its to-do is gone at the next click', async () => {
		const db = await openTestDb();
		const a = await todo(db, 'Draft the model');
		await startTimer(db, DEVICE, a, 'pomodoro', T0);
		await pauseTimer(db, DEVICE, T0 + MIN);
		await deleteItem(db, DEVICE, a);
		await resumeTimer(db, DEVICE, T0 + 2 * MIN);
		expect(await getCursor(db)).toBeNull();
		expect(await running(db)).toBeUndefined();

		// Clearing the sample data takes the timer's place with it.
		const b = await todo(db, 'Another');
		await startTimer(db, DEVICE, b, 'pomodoro', T0 + 3 * MIN);
		await clearAll(db);
		expect(await getCursor(db)).toBeNull();
		await resumeTimer(db, DEVICE, T0 + 4 * MIN);
		expect(await running(db)).toBeUndefined();
	});

	it('does not make up hours of work after a long time away', async () => {
		const db = await openTestDb();
		const a = await todo(db, 'Draft the model');
		await setSettings(db, DEVICE, { autoBreak: true, autoFocus: true });
		await startTimer(db, DEVICE, a, 'pomodoro', T0);
		// The laptop was closed for six hours. Each look at the clock ends at most one block.
		const later = T0 + 6 * 60 * MIN;
		let looks = 0;
		while ((await finishBlockIfOver(db, DEVICE, later)) && looks < 50) looks++;
		expect(looks).toBe(2);
		expect(await tracked(db, a)).toMatchObject({ ms: 25 * MIN, blocks: 1 });
		expect(await running(db)).toBeUndefined();
		expect(await getCursor(db)).toMatchObject({ phase: 'focus', block: 2, spentMs: 0 });
	});

	it('still starts the next focus block by itself when someone is there', async () => {
		const db = await openTestDb();
		const a = await todo(db, 'Draft the model');
		await setSettings(db, DEVICE, { autoBreak: true, autoFocus: true });
		await startTimer(db, DEVICE, a, 'pomodoro', T0);
		expect(await finishBlockIfOver(db, DEVICE, T0 + 25 * MIN + 1000)).toBe('focus');
		expect(await finishBlockIfOver(db, DEVICE, T0 + 30 * MIN + 1000)).toBe('break');
		const next = await running(db);
		expect([next.kind, next.block_no, next.started_at]).toEqual(['focus', 2, T0 + 30 * MIN]);
	});

	it('keeps the time worked when the focus length is made shorter than it', async () => {
		const db = await openTestDb();
		const a = await todo(db, 'Draft the model');
		await startTimer(db, DEVICE, a, 'pomodoro', T0);
		await setSettings(db, DEVICE, { focusMin: 5 }, T0 + 10 * MIN);
		// The block ends now, with the ten minutes that were worked, and the break starts.
		expect(await tracked(db, a)).toMatchObject({ ms: 10 * MIN, blocks: 1 });
		const rest = await running(db);
		expect([rest.kind, rest.started_at]).toEqual(['break', T0 + 10 * MIN]);
		// A longer length changes nothing that is running.
		await setSettings(db, DEVICE, { breakMin: 20 }, T0 + 11 * MIN);
		expect((await running(db)).started_at).toBe(T0 + 10 * MIN);
	});

	it('can throw away the run that is going, and take away time that was tracked', async () => {
		const db = await openTestDb();
		const a = await todo(db, 'Draft the model');
		await startTimer(db, DEVICE, a, 'stopwatch', T0);
		await pauseTimer(db, DEVICE, T0 + 10 * MIN);
		await resumeTimer(db, DEVICE, T0 + 20 * MIN);
		// The timer was left on over lunch. The ten minutes before the pause are kept.
		await discardTimer(db, DEVICE, T0 + 90 * MIN);
		expect(await getCursor(db)).toBeNull();
		expect(await running(db)).toBeUndefined();
		expect((await tracked(db, a))?.ms).toBe(10 * MIN);

		await addManualTime(db, DEVICE, a, 30, T0 + 100 * MIN);
		const sessions = await db.query<SessionRow>(ITEM_SESSIONS_SQL, [a]);
		expect(sessions.map((s) => s.kind)).toEqual(['manual', 'stopwatch']);
		await removeSession(db, DEVICE, sessions[0].id);
		expect((await tracked(db, a))?.ms).toBe(10 * MIN);

		// The session that is running is not taken away like that: it is stopped or discarded.
		await startTimer(db, DEVICE, a, 'stopwatch', T0 + 110 * MIN);
		await removeSession(db, DEVICE, (await running(db)).id);
		expect(await running(db)).toBeDefined();
	});

	it('starts the kind of timer that was used last', async () => {
		const db = await openTestDb();
		const a = await todo(db, 'First');
		const b = await todo(db, 'Second');
		await startTimer(db, DEVICE, a, undefined, T0);
		expect((await running(db)).kind).toBe('focus');
		await stopTimer(db, DEVICE, T0 + MIN);

		await startTimer(db, DEVICE, a, 'stopwatch', T0 + 2 * MIN);
		await stopTimer(db, DEVICE, T0 + 3 * MIN);
		expect((await getSettings(db)).mode).toBe('stopwatch');
		// From a row there is no choice of kind: it is the one from last time.
		await startTimer(db, DEVICE, b, undefined, T0 + 4 * MIN);
		expect((await running(db)).kind).toBe('stopwatch');

		await setTimerMode(db, DEVICE, 'pomodoro', T0 + 5 * MIN);
		expect((await getSettings(db)).mode).toBe('pomodoro');
		// The other settings are still there.
		expect(await getSettings(db)).toMatchObject({ focusMin: 25, bell: true });
	});

	it('finds only open to-dos to time', async () => {
		const db = await openTestDb();
		const open = await todo(db, 'Book the dentist');
		const done = await todo(db, 'Book the flights');
		await setDone(db, DEVICE, done, true, T0);
		const found = await db.query<{ id: string }>(FIND_OPEN_TODO_SQL, [
			likeContains('book'),
			'book'
		]);
		expect(found.map((f) => f.id)).toEqual([open]);
		expect(await db.query(FIND_OPEN_TODO_SQL, [likeContains('flights'), 'flights'])).toEqual([]);

		const choices = await db.query<TodoChoice>(OPEN_TODOS_FIND_SQL, [likeContains('')]);
		expect(choices.map((c) => c.title)).toEqual(['Book the dentist']);
	});

	it('runs on no to-do, and its time is put on a to-do afterwards', async () => {
		const db = await openTestDb();
		const a = await todo(db, 'Sort the receipts');
		expect(await startTimer(db, DEVICE, null, 'stopwatch', T0)).toBe(true);
		expect(await getCursor(db)).toMatchObject({ itemId: null, mode: 'stopwatch' });
		expect((await running(db)).item_id).toBeNull();
		expect((await running(db)).kind).toBe('stopwatch');
		// Nothing is done or gone, so it is not stopped as a timer whose to-do went away.
		expect(await stopTimerIfGone(db, DEVICE, T0 + MIN)).toBe(false);

		await pauseTimer(db, DEVICE, T0 + 10 * MIN);
		await resumeTimer(db, DEVICE, T0 + 20 * MIN);
		// It is on no to-do, so no to-do has tracked time yet.
		expect(await db.query<TrackedRow>(TRACKED_SQL)).toEqual([]);

		// While it runs: all of it goes onto the to-do, and the timer is on that to-do from now on.
		expect(await putOnTodo(db, DEVICE, a)).toBe(2);
		expect(await getCursor(db)).toMatchObject({ itemId: a });
		expect((await running(db)).item_id).toBe(a);
		await stopTimer(db, DEVICE, T0 + 25 * MIN);
		expect((await tracked(db, a))?.ms).toBe(15 * MIN);

		// After it was stopped: one session at a time.
		await startTimer(db, DEVICE, null, 'stopwatch', T0 + 30 * MIN);
		await stopTimer(db, DEVICE, T0 + 34 * MIN);
		const [free] = await db.query<{ id: string }>(
			`SELECT id FROM time_sessions WHERE item_id IS NULL AND kind <> 'break'`
		);
		expect(await putOnTodo(db, DEVICE, 'no-such-to-do', free.id)).toBe(0);
		expect(await putOnTodo(db, DEVICE, a, free.id)).toBe(1);
		expect(await putOnTodo(db, DEVICE, a, free.id)).toBe(0);
		expect((await tracked(db, a))?.ms).toBe(19 * MIN);
	});
});
