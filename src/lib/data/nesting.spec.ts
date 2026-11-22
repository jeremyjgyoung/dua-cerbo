import { describe, expect, it } from 'vitest';
import type { Db } from '#lib/db/driver.js';
import { openTestDb } from '#lib/db/test-db.js';
import { addItem } from './add';
import { NAV_COUNTS_SQL, type NavCounts } from './overview';
import {
	DONE_SINCE_SQL,
	ONE_SQL,
	SOMEDAY_SQL,
	STEPS_SQL,
	TODAY_SQL,
	addStep,
	deleteItem,
	nestOut,
	nestUnder,
	setDone,
	stepsParams,
	todayParams,
	updateTodo,
	type TodoRow
} from './tasks';
import { buildTree, flatten, stepCount } from './tree';

const DEVICE = 'test-device';
const NOW = new Date(2026, 10, 20, 9, 24).getTime();
const TODAY = '2026-11-20';

const one = async (db: Db, id: string) => (await db.query<TodoRow>(ONE_SQL, [id]))[0];
const todayTitles = async (db: Db) =>
	(await db.query<TodoRow>(TODAY_SQL, todayParams(TODAY))).map((t) => t.title);
const isDone = async (db: Db, id: string) => (await one(db, id)).done_at !== null;

/** "Pack" with three steps, the second of which has two steps of its own. */
async function packing(db: Db) {
	const pack = await addItem(db, DEVICE, { kind: 'todo', title: 'Pack', at: NOW });
	const clothes = (await addStep(db, DEVICE, pack, 'Clothes', NOW))!;
	const gear = (await addStep(db, DEVICE, pack, 'Gear', NOW))!;
	const papers = (await addStep(db, DEVICE, pack, 'Papers', NOW))!;
	const board = (await addStep(db, DEVICE, gear, 'Board', NOW))!;
	const leash = (await addStep(db, DEVICE, gear, 'Leash', NOW))!;
	return { pack, clothes, gear, papers, board, leash };
}

describe('steps', () => {
	it('sit under their to-do, in the order they were added, and have no day of their own', async () => {
		const db = await openTestDb();
		const { pack, gear } = await packing(db);

		const steps = await db.query<TodoRow>(STEPS_SQL, stepsParams([pack]));
		expect(steps.map((s) => s.title).sort()).toEqual([
			'Board',
			'Clothes',
			'Gear',
			'Leash',
			'Papers'
		]);
		expect(steps.every((s) => s.due_day === null)).toBe(true);

		const top = await one(db, pack);
		expect(stepCount(top)).toBe('0 of 3');
		const rows = flatten(buildTree([top], steps));
		expect(rows.map((r) => `${r.depth} ${r.todo.title}`)).toEqual([
			'0 Pack',
			'1 Clothes',
			'1 Gear',
			'2 Board',
			'2 Leash',
			'1 Papers'
		]);
		// A to-do whose steps are hidden shows as one line.
		expect(flatten(buildTree([top], steps), (t) => t.id === gear).map((r) => r.todo.title)).toEqual(
			['Pack', 'Clothes', 'Gear', 'Papers']
		);
	});

	it('stop at three levels', async () => {
		const db = await openTestDb();
		const { board } = await packing(db);
		expect(await addStep(db, DEVICE, board, 'Too deep', NOW)).toBeNull();
	});

	it('do not show or count as to-dos of the day', async () => {
		const db = await openTestDb();
		const { clothes } = await packing(db);
		expect(await todayTitles(db)).toEqual(['Pack']);
		expect(await db.query(SOMEDAY_SQL)).toEqual([]);
		const nav = await db.query<NavCounts>(NAV_COUNTS_SQL);
		expect(nav[0].tasks).toBe(1);

		// Ticking one step is not a to-do done today.
		await setDone(db, DEVICE, clothes, true);
		expect(await todayTitles(db)).toEqual(['Pack']);
		expect(await db.query(DONE_SINCE_SQL, [0])).toEqual([]);
	});

	it('show on their own day when they have one, and say what they belong to', async () => {
		const db = await openTestDb();
		const trip = await addItem(db, DEVICE, {
			kind: 'todo',
			title: 'Plan the trip',
			day: null,
			at: NOW
		});
		const step = (await addStep(db, DEVICE, trip, 'Book the ferry', NOW))!;
		expect(await todayTitles(db)).toEqual([]);

		await updateTodo(db, DEVICE, step, { due_day: TODAY });
		const today = await db.query<TodoRow>(TODAY_SQL, todayParams(TODAY));
		expect(today.map((t) => [t.title, t.step_of])).toEqual([['Book the ferry', 'Plan the trip']]);

		// In a list that also holds its to-do, it is shown once, under it.
		await updateTodo(db, DEVICE, trip, { due_day: TODAY });
		const both = await db.query<TodoRow>(TODAY_SQL, todayParams(TODAY));
		const steps = await db.query<TodoRow>(STEPS_SQL, stepsParams(both.map((t) => t.id)));
		const rows = flatten(buildTree(both, steps));
		expect(rows.map((r) => `${r.depth} ${r.todo.title}`)).toEqual([
			'0 Plan the trip',
			'1 Book the ferry'
		]);
	});
});

describe('ticking', () => {
	it('the last open step ticks the to-do above it, all the way up', async () => {
		const db = await openTestDb();
		const { pack, clothes, gear, papers, board, leash } = await packing(db);
		await setDone(db, DEVICE, clothes, true);
		await setDone(db, DEVICE, papers, true);
		await setDone(db, DEVICE, board, true);
		expect(await isDone(db, gear)).toBe(false);
		expect(await isDone(db, pack)).toBe(false);

		await setDone(db, DEVICE, leash, true);
		expect(await isDone(db, gear)).toBe(true);
		expect(await isDone(db, pack)).toBe(true);
		expect(stepCount(await one(db, pack))).toBe('3 of 3');
		// The whole thing is one to-do done.
		expect(await db.query(DONE_SINCE_SQL, [0])).toHaveLength(1);
	});

	it('a to-do ticks its open steps, and unticking it gives back only those', async () => {
		const db = await openTestDb();
		const { pack, clothes, gear, board } = await packing(db);
		await setDone(db, DEVICE, clothes, true, NOW + 1000);
		const before = (await one(db, clothes)).done_at;

		await setDone(db, DEVICE, pack, true, NOW + 2000);
		expect(await isDone(db, gear)).toBe(true);
		expect(await isDone(db, board)).toBe(true);

		await setDone(db, DEVICE, pack, false);
		expect(await isDone(db, pack)).toBe(false);
		expect(await isDone(db, gear)).toBe(false);
		expect(await isDone(db, board)).toBe(false);
		// The step ticked by hand before stays done.
		expect((await one(db, clothes)).done_at).toBe(before);
	});

	it('unticking a step opens the to-dos above it again', async () => {
		const db = await openTestDb();
		const { pack, gear, board } = await packing(db);
		await setDone(db, DEVICE, pack, true);
		await setDone(db, DEVICE, board, false);
		expect(await isDone(db, gear)).toBe(false);
		expect(await isDone(db, pack)).toBe(false);
	});

	it('a new step opens a done to-do again', async () => {
		const db = await openTestDb();
		const { pack } = await packing(db);
		await setDone(db, DEVICE, pack, true);
		await addStep(db, DEVICE, pack, 'Charger', NOW + 1000);
		expect(await isDone(db, pack)).toBe(false);
	});
});

describe('moving', () => {
	it('a to-do under another makes it a step that follows that to-do', async () => {
		const db = await openTestDb();
		const a = await addItem(db, DEVICE, { kind: 'todo', title: 'Book flights', at: NOW });
		const b = await addItem(db, DEVICE, { kind: 'todo', title: 'Check bag fees', at: NOW + 1 });
		expect(await nestUnder(db, DEVICE, b, a)).toBe(true);
		expect(await todayTitles(db)).toEqual(['Book flights']);
		const step = await one(db, b);
		expect([step.parent_id, step.due_day, step.step_of]).toEqual([a, null, 'Book flights']);

		// Back out again: it stands beside the to-do, on the same day.
		expect(await nestOut(db, DEVICE, b)).toBe(true);
		expect((await todayTitles(db)).sort()).toEqual(['Book flights', 'Check bag fees']);
		expect((await one(db, b)).parent_id).toBeNull();
	});

	it('is refused when it would go deeper than three levels or under itself', async () => {
		const db = await openTestDb();
		const { pack, gear, board } = await packing(db);
		const other = await addItem(db, DEVICE, { kind: 'todo', title: 'Other', at: NOW });
		// Other > Pack > Gear > Board would be four levels.
		expect(await nestUnder(db, DEVICE, pack, other)).toBe(false);
		expect((await one(db, pack)).parent_id).toBeNull();
		expect(await nestUnder(db, DEVICE, other, board)).toBe(false);
		expect(await nestUnder(db, DEVICE, gear, gear)).toBe(false);
		expect(await nestUnder(db, DEVICE, pack, board)).toBe(false);
		// Other > Gear > Board is three, so that is allowed.
		expect(await nestUnder(db, DEVICE, gear, other)).toBe(true);
		expect((await one(db, gear)).parent_id).toBe(other);
	});
});

describe('deleting', () => {
	it('a to-do takes its steps with it', async () => {
		const db = await openTestDb();
		const { pack, board } = await packing(db);
		await updateTodo(db, DEVICE, board, { due_day: TODAY });
		await deleteItem(db, DEVICE, pack);
		expect(await todayTitles(db)).toEqual([]);
		expect(await db.query(STEPS_SQL, stepsParams([pack]))).toEqual([]);
	});
});
