import { describe, expect, it } from 'vitest';
import type { Db } from '#lib/db/driver.js';
import { openTestDb } from '#lib/db/test-db.js';
import { addItem } from './add';
import {
	CHECKLISTS_SQL,
	CHECKLIST_SQL,
	GROUPS_SQL,
	RUN_SQL,
	THINGS_SQL,
	addChecklist,
	addForThisTime,
	addGroup,
	addThing,
	copyChecklist,
	decide,
	inGroups,
	lastUseDay,
	leaveOut,
	matchesChecklist,
	moveGroup,
	readChecklistAsk,
	moveThing,
	oftenLeftOut,
	putBack,
	removeGroup,
	runChanges,
	runGroups,
	saveAsChecklist,
	updateThing,
	useChecklist,
	type ChecklistRow,
	type GroupRow,
	type RunStep,
	type ThingRow
} from './checklists';
import { updateItem } from './items';
import { SEARCH_SQL, ftsQuery, type Hit } from './search';
import {
	ONE_SQL,
	STEPS_SQL,
	TODAY_SQL,
	USES_OPEN_SQL,
	addStep,
	canHoldSteps,
	deleteItem,
	nestOut,
	nestUnder,
	setDone,
	stepsParams,
	todayParams,
	type TodoRow
} from './tasks';

const DEVICE = 'test-device';
const NOW = new Date(2026, 10, 20, 9, 24).getTime();
const TODAY = '2026-11-20';

const one = async (db: Db, id: string) => (await db.query<TodoRow>(ONE_SQL, [id]))[0];
const list = async (db: Db, id: string) => (await db.query<ChecklistRow>(CHECKLIST_SQL, [id]))[0];
const thingsOf = (db: Db, id: string) => db.query<ThingRow>(THINGS_SQL, [id]);
const run = (db: Db, useId: string) => db.query<RunStep>(RUN_SQL, [useId]);
const names = (rows: { name: string }[]) => rows.map((r) => r.name);

const surfDay = (db: Db) =>
	addChecklist(db, DEVICE, {
		title: 'Surf day',
		tags: ['surf'],
		groups: [
			{
				name: 'Board and gear',
				things: ['Board', 'Leash', { name: 'Wetsuit', note: 'when the water is cold' }]
			},
			{ name: 'Car', things: ['Roof straps', 'Key lock box'] }
		],
		at: NOW
	});

describe('a checklist', () => {
	it('holds things in groups, and its text lists them so search finds them', async () => {
		const db = await openTestDb();
		const id = await surfDay(db);
		const c = await list(db, id);
		expect([c.title, c.tags, c.things, c.groups, c.uses]).toEqual(['Surf day', 'surf', 5, 2, 0]);
		expect(c.body).toBe(
			'## Board and gear\n\n- Board\n- Leash\n- Wetsuit (when the water is cold)\n\n## Car\n\n- Roof straps\n- Key lock box'
		);
		const hits = await db.query<Hit>(SEARCH_SQL, [ftsQuery('wetsuit')!, 5]);
		expect(hits.map((h) => [h.kind, h.title])).toEqual([['checklist', 'Surf day']]);
	});

	it('can be changed: a thing added, moved, taken off, and a group taken away', async () => {
		const db = await openTestDb();
		const id = await surfDay(db);
		const [gear, car] = await db.query<GroupRow>(GROUPS_SQL, [id]);
		await addThing(db, DEVICE, id, gear.id, 'Fins and fin key');
		const fins = (await thingsOf(db, id)).find((t) => t.name === 'Fins and fin key')!;
		await moveThing(db, DEVICE, id, fins.id, -1);
		await moveThing(db, DEVICE, id, fins.id, -1);
		const leash = (await thingsOf(db, id)).find((t) => t.name === 'Leash')!;
		await updateThing(db, DEVICE, id, leash.id, { removed: true });
		expect(names(await thingsOf(db, id))).toEqual([
			'Board',
			'Fins and fin key',
			'Wetsuit',
			'Roof straps',
			'Key lock box'
		]);

		// A group that goes leaves its things on the checklist, first, in no group.
		await removeGroup(db, DEVICE, id, car.id);
		const towels = await addGroup(db, DEVICE, id, 'For after');
		await addThing(db, DEVICE, id, towels, 'Towel');
		const shaped = inGroups(await db.query<GroupRow>(GROUPS_SQL, [id]), await thingsOf(db, id));
		expect(shaped.map((g) => [g.name, names(g.things)])).toEqual([
			['', ['Roof straps', 'Key lock box']],
			['Board and gear', ['Board', 'Fins and fin key', 'Wetsuit']],
			['For after', ['Towel']]
		]);
		expect((await list(db, id)).body).toContain('## For after\n\n- Towel');
	});

	it('can be copied to a new checklist', async () => {
		const db = await openTestDb();
		const id = await surfDay(db);
		const copy = await copyChecklist(db, DEVICE, id, 'Surf trip, a week');
		const c = await list(db, copy);
		expect([c.title, c.tags, c.things, c.groups]).toEqual(['Surf trip, a week', 'surf', 5, 2]);
		expect(await db.query<ChecklistRow>(CHECKLISTS_SQL)).toHaveLength(2);
	});
});

describe('using a checklist', () => {
	it('makes a to-do with one step for each thing, in the order of the checklist', async () => {
		const db = await openTestDb();
		const id = await surfDay(db);
		const use = (await useChecklist(db, DEVICE, id, { day: TODAY, time: '07:00', at: NOW }))!;

		const todo = await one(db, use);
		expect([todo.title, todo.tags, todo.due_time, todo.steps, todo.checklist]).toEqual([
			'Surf day',
			'surf',
			'07:00',
			5,
			'Surf day'
		]);
		const steps = await db.query<TodoRow>(STEPS_SQL, stepsParams([use]));
		expect(steps.map((s) => s.title)).toEqual([
			'Board',
			'Leash',
			'Wetsuit',
			'Roof straps',
			'Key lock box'
		]);
		// The day shows one to-do, not six.
		expect((await db.query<TodoRow>(TODAY_SQL, todayParams(TODAY))).map((t) => t.title)).toEqual([
			'Surf day'
		]);
		expect((await db.query<TodoRow>(USES_OPEN_SQL)).map((t) => t.id)).toEqual([use]);
		const c = await list(db, id);
		expect([c.uses, c.last_use_day]).toEqual([1, TODAY]);
		expect(runGroups(await run(db, use)).map((g) => [g.name, g.things.length])).toEqual([
			['Board and gear', 3],
			['Car', 2]
		]);
	});

	it('lets a thing be left out and put back, without touching the checklist', async () => {
		const db = await openTestDb();
		const id = await surfDay(db);
		const use = (await useChecklist(db, DEVICE, id, { day: TODAY, at: NOW }))!;
		const steps = await run(db, use);
		const lock = steps.find((s) => s.title === 'Key lock box')!;

		await leaveOut(db, DEVICE, lock.id);
		expect((await one(db, use)).steps).toBe(4);
		expect((await list(db, id)).things).toBe(5);

		// When everything else is ticked, leaving out is what finishes it, and putting back opens it.
		const suit = steps.find((s) => s.title === 'Wetsuit')!;
		for (const s of steps) {
			if (s.id !== lock.id && s.id !== suit.id) await setDone(db, DEVICE, s.id, true);
		}
		expect((await one(db, use)).done_at).toBeNull();
		await leaveOut(db, DEVICE, suit.id);
		expect((await one(db, use)).done_at).not.toBeNull();
		await putBack(db, DEVICE, suit.id);
		expect((await one(db, use)).done_at).toBeNull();
		expect((await one(db, use)).steps).toBe(4);
	});

	it('asks what each change means, and changes the checklist only on "list"', async () => {
		const db = await openTestDb();
		const id = await surfDay(db);
		const use = (await useChecklist(db, DEVICE, id, { day: TODAY, at: NOW }))!;
		const lock = (await run(db, use)).find((s) => s.title === 'Key lock box')!;
		await leaveOut(db, DEVICE, lock.id);
		const booties = (await addForThisTime(
			db,
			DEVICE,
			use,
			'Reef booties',
			'Board and gear',
			NOW + 5
		))!;

		// The added thing sits at the end of its group, before the next group.
		expect((await run(db, use)).map((s) => s.title)).toEqual([
			'Board',
			'Leash',
			'Wetsuit',
			'Reef booties',
			'Roof straps',
			'Key lock box'
		]);
		expect(runChanges(await run(db, use)).map((c) => [c.kind, c.step.title])).toEqual([
			['added', 'Reef booties'],
			['left', 'Key lock box']
		]);
		expect((await list(db, id)).things).toBe(5);

		await decide(db, DEVICE, booties, 'list');
		await decide(db, DEVICE, lock.id, 'list');
		expect(
			inGroups(await db.query<GroupRow>(GROUPS_SQL, [id]), await thingsOf(db, id)).map((g) =>
				names(g.things)
			)
		).toEqual([['Board', 'Leash', 'Wetsuit', 'Reef booties'], ['Roof straps']]);
		// The use still shows both changes, with what was chosen.
		expect(runChanges(await run(db, use)).map((c) => c.step.decision)).toEqual(['list', 'list']);

		// Taking a choice back puts the checklist as it was. "Once" leaves it alone.
		await decide(db, DEVICE, booties, null);
		await decide(db, DEVICE, lock.id, 'once');
		expect(names(await thingsOf(db, id))).toEqual([
			'Board',
			'Leash',
			'Wetsuit',
			'Roof straps',
			'Key lock box'
		]);

		// The next use has the things of the checklist as it is then.
		await decide(db, DEVICE, booties, 'list');
		const next = (await useChecklist(db, DEVICE, id, { at: NOW + 60_000 }))!;
		expect((await run(db, next)).map((s) => s.title)).toContain('Reef booties');
		expect(runChanges(await run(db, next))).toEqual([]);
	});

	it('notices a thing that is left out more often than not', async () => {
		const db = await openTestDb();
		const id = await surfDay(db);
		for (const [n, skip] of [true, true, false].entries()) {
			const use = (await useChecklist(db, DEVICE, id, { at: NOW + n * 1000 }))!;
			const lock = (await run(db, use)).find((s) => s.title === 'Key lock box')!;
			if (skip) await leaveOut(db, DEVICE, lock.id);
		}
		const things = await thingsOf(db, id);
		const lock = things.find((t) => t.name === 'Key lock box')!;
		expect([lock.offered, lock.left_out]).toEqual([3, 2]);
		expect(oftenLeftOut(things)?.name).toBe('Key lock box');
		// "Keep it" stops the question.
		await updateThing(db, DEVICE, id, lock.id, { kept: true });
		expect(oftenLeftOut(await thingsOf(db, id))).toBeNull();
	});
});

describe('the library of checklists', () => {
	const titles = async (db: Db) =>
		(await db.query<ChecklistRow>(CHECKLISTS_SQL)).map((l) => l.title);

	it('keeps pinned checklists on top, then the most used', async () => {
		const db = await openTestDb();
		const surf = await surfDay(db);
		const pack = await addChecklist(db, DEVICE, {
			title: 'Packing',
			tags: ['travel'],
			groups: [{ name: '', things: ['Passport', 'Charger'] }],
			at: NOW + 1
		});
		const house = await addChecklist(db, DEVICE, {
			title: 'Leaving the house',
			groups: [{ name: '', things: ['Bins'] }],
			at: NOW + 2
		});
		await useChecklist(db, DEVICE, surf, {});
		expect(await titles(db)).toEqual(['Surf day', 'Packing', 'Leaving the house']);

		await updateItem(db, DEVICE, house, { pinned: true });
		expect(await titles(db)).toEqual(['Leaving the house', 'Surf day', 'Packing']);
		expect((await list(db, house)).pinned_at).not.toBeNull();
		// A second pin goes below the first: pins keep the order they were made in.
		await new Promise((later) => setTimeout(later, 5));
		await updateItem(db, DEVICE, pack, { pinned: true });
		expect(await titles(db)).toEqual(['Leaving the house', 'Packing', 'Surf day']);
		await updateItem(db, DEVICE, house, { pinned: false });
		expect(await titles(db)).toEqual(['Packing', 'Surf day', 'Leaving the house']);
	});

	it('is searched by name, by a thing on a list, and by tag', async () => {
		const db = await openTestDb();
		const surf = await list(db, await surfDay(db));
		expect(matchesChecklist(surf, '')).toBe(true);
		expect(matchesChecklist(surf, 'surf')).toBe(true);
		expect(matchesChecklist(surf, 'WETSUIT')).toBe(true);
		expect(matchesChecklist(surf, 'cold water')).toBe(true);
		expect(matchesChecklist(surf, 'passport')).toBe(false);
		expect(matchesChecklist(surf, '#surf')).toBe(true);
		expect(matchesChecklist(surf, '#su')).toBe(true);
		expect(matchesChecklist(surf, '#travel')).toBe(false);
		expect(matchesChecklist(surf, '#surf leash')).toBe(true);
		expect(matchesChecklist(surf, '#surf passport')).toBe(false);
		// A word is not looked for in the tags, and a tag not in the words.
		expect(matchesChecklist({ title: 'Packing', body: '', tags: 'travel' }, 'travel')).toBe(false);
	});

	it('moves a group, and a thing from one group to another', async () => {
		const db = await openTestDb();
		const id = await surfDay(db);
		const [gear, car] = await db.query<GroupRow>(GROUPS_SQL, [id]);
		await moveGroup(db, DEVICE, id, car.id, -1);
		expect((await db.query<GroupRow>(GROUPS_SQL, [id])).map((g) => g.name)).toEqual([
			'Car',
			'Board and gear'
		]);
		await moveGroup(db, DEVICE, id, car.id, -1); // It is first already.
		expect((await list(db, id)).body.startsWith('## Car')).toBe(true);

		const leash = (await thingsOf(db, id)).find((t) => t.name === 'Leash')!;
		await updateThing(db, DEVICE, id, leash.id, { group_id: car.id });
		expect(names(await thingsOf(db, id))).toEqual([
			'Roof straps',
			'Key lock box',
			'Leash',
			'Board',
			'Wetsuit'
		]);
		await updateThing(db, DEVICE, id, leash.id, { group_id: null });
		expect(names(await thingsOf(db, id))[0]).toBe('Leash');
		expect(gear.name).toBe('Board and gear');
	});

	it('reads what "/checklist" in the bar asks for', () => {
		const lists = [{ title: 'Packing' }, { title: 'Surf day' }, { title: 'Friday shutdown' }];
		const ask = (title: string, plain = title, make = false) =>
			readChecklistAsk({ title, plain, make }, lists);

		// A name, or the start of one, uses that checklist.
		expect(ask('surf')).toEqual({ do: 'use', list: lists[1], runName: null, timed: true });
		// "name: what this time is for" names the to-do.
		expect(ask('packing: Bali trip', 'packing: Bali trip fri')).toEqual({
			do: 'use',
			list: lists[0],
			runName: 'Bali trip',
			timed: true
		});
		expect(ask('camping: Bali trip')).toEqual({ do: 'none', asked: 'camping' });
		// Words that begin with a whole name use it, under those words.
		expect(ask('packing for bali')).toEqual({
			do: 'use',
			list: lists[0],
			runName: 'packing for bali',
			timed: true
		});
		// A day word that is part of a name is not a day: the title came in without "friday".
		expect(ask('shutdown', 'friday shutdown')).toEqual({
			do: 'use',
			list: lists[2],
			runName: null,
			timed: false
		});
		// Anything else makes a checklist, with the day words kept in its name.
		expect(ask('review', 'monday review')).toEqual({ do: 'make', name: 'monday review' });
		// "new" makes one even when the name is part of another.
		expect(ask('surf', 'surf', true)).toEqual({ do: 'make', name: 'surf' });
		expect(ask('', '')).toBeNull();
	});
});

describe('a checklist in use, at its edges', () => {
	it('can start with things left out, the same as leaving them out afterwards', async () => {
		const db = await openTestDb();
		const id = await surfDay(db);
		const things = await thingsOf(db, id);
		const wetsuit = things.find((t) => t.name === 'Wetsuit')!;

		const a = (await useChecklist(db, DEVICE, id, { title: 'Bali trip', skip: [wetsuit.id] }))!;
		const b = (await useChecklist(db, DEVICE, id, {}))!;
		await leaveOut(db, DEVICE, (await run(db, b)).find((s) => s.title === 'Wetsuit')!.id);

		const shape = (rows: RunStep[]) =>
			rows.map((s) => [s.title, s.group_name, s.deleted_at !== null, s.thing_id]);
		expect(shape(await run(db, a))).toEqual(shape(await run(db, b)));
		expect((await one(db, a)).title).toBe('Bali trip');
		expect((await one(db, a)).steps).toBe(4);
		// The thing counts as offered and left out, so the checklist can ask about it.
		expect((await thingsOf(db, id)).find((t) => t.name === 'Wetsuit')).toMatchObject({
			offered: 2,
			left_out: 2
		});
		// It can be put back.
		await putBack(db, DEVICE, (await run(db, a)).find((s) => s.title === 'Wetsuit')!.id);
		expect((await one(db, a)).steps).toBe(5);
	});

	it('is not made when there is nothing to do', async () => {
		const db = await openTestDb();
		const empty = await addChecklist(db, DEVICE, { title: 'Empty', at: NOW });
		expect(await useChecklist(db, DEVICE, empty, {})).toBeNull();
		const id = await surfDay(db);
		const all = (await thingsOf(db, id)).map((t) => t.id);
		expect(await useChecklist(db, DEVICE, id, { skip: all })).toBeNull();
		expect((await list(db, id)).uses).toBe(0);
		expect((await list(db, empty)).uses).toBe(0);
	});

	it('takes a choice back when the change it was about is undone', async () => {
		const db = await openTestDb();
		const id = await surfDay(db);
		const use = (await useChecklist(db, DEVICE, id, {}))!;
		const leash = (await run(db, use)).find((s) => s.title === 'Leash')!;

		// Left out, then "take it off the checklist", then put back after all.
		await leaveOut(db, DEVICE, leash.id);
		await decide(db, DEVICE, leash.id, 'list');
		expect(names(await thingsOf(db, id))).not.toContain('Leash');
		await putBack(db, DEVICE, leash.id);
		expect(names(await thingsOf(db, id))).toContain('Leash');
		expect((await run(db, use)).find((s) => s.id === leash.id)!.decision).toBeNull();
		expect((await list(db, id)).body).toContain('- Leash');

		// Added, then "add it to the checklist", then left out after all.
		const wax = (await addForThisTime(db, DEVICE, use, 'Wax', 'Board and gear'))!;
		await decide(db, DEVICE, wax, 'list');
		expect(names(await thingsOf(db, id))).toContain('Wax');
		await leaveOut(db, DEVICE, wax);
		expect(names(await thingsOf(db, id))).not.toContain('Wax');
		expect(runChanges(await run(db, use))).toEqual([]);

		// Leaving a thing of the checklist out keeps the choice that is made about it afterwards.
		await leaveOut(db, DEVICE, leash.id);
		await decide(db, DEVICE, leash.id, 'once');
		expect((await run(db, use)).find((s) => s.id === leash.id)!.decision).toBe('once');
	});

	it('shows steps that were added on Tasks, and keeps its steps flat', async () => {
		const db = await openTestDb();
		const id = await surfDay(db);
		const use = (await useChecklist(db, DEVICE, id, {}))!;
		const [board, leash] = await run(db, use);

		// "Add a step" on the to-do: it is on the use screen too, as a thing added this time.
		const extra = (await addStep(db, DEVICE, use, 'Sunscreen', NOW + 1000))!;
		const steps = await run(db, use);
		expect(steps.map((s) => s.title)).toContain('Sunscreen');
		expect(steps.filter((s) => s.deleted_at === null)).toHaveLength((await one(db, use)).steps);
		expect(runChanges(steps).map((c) => [c.step.title, c.kind])).toEqual([['Sunscreen', 'added']]);
		// It can go on the checklist like any other added thing.
		await decide(db, DEVICE, extra, 'list');
		expect(names(await thingsOf(db, id))).toContain('Sunscreen');
		await decide(db, DEVICE, extra, null);
		expect(names(await thingsOf(db, id))).not.toContain('Sunscreen');

		// A step of a use takes no steps, and is not moved under another step or out of the use.
		expect(await canHoldSteps(db, board.id)).toBe(false);
		expect(await addStep(db, DEVICE, board.id, 'Wax it')).toBeNull();
		expect(await nestUnder(db, DEVICE, leash.id, board.id)).toBe(false);
		expect(await nestOut(db, DEVICE, leash.id)).toBe(false);
		expect((await run(db, use)).map((s) => s.title)).toContain('Leash');
	});

	it('lives on when its checklist is deleted, and no longer changes it', async () => {
		const db = await openTestDb();
		const id = await surfDay(db);
		const use = (await useChecklist(db, DEVICE, id, {}))!;
		expect((await one(db, use)).checklist).toBe('Surf day');
		await deleteItem(db, DEVICE, id);

		const todo = await one(db, use);
		expect([todo.checklist, todo.checklist_id]).toEqual([null, id]);
		const leash = (await run(db, use)).find((s) => s.title === 'Leash')!;
		await leaveOut(db, DEVICE, leash.id);
		await decide(db, DEVICE, leash.id, 'list');
		expect(names(await thingsOf(db, id))).toContain('Leash');
		expect((await run(db, use)).find((s) => s.id === leash.id)!.decision).toBeNull();
		// Ticking and putting back still work.
		await putBack(db, DEVICE, leash.id);
		await setDone(db, DEVICE, use, true);
		expect((await one(db, use)).done_at).not.toBeNull();
	});

	it('counts a use with no day by the day it was made', () => {
		const dayOf = (ms: number) => (ms >= NOW ? TODAY : '2026-11-10');
		expect(lastUseDay({ last_use_at: null, last_use_day: null }, dayOf)).toBeNull();
		expect(lastUseDay({ last_use_at: NOW, last_use_day: null }, dayOf)).toBe(TODAY);
		// An older use has a day, the newest has none: the newest is the last use.
		expect(lastUseDay({ last_use_at: NOW, last_use_day: '2026-11-14' }, dayOf)).toBe(TODAY);
		// A use that is planned for a later day is the one to show.
		expect(lastUseDay({ last_use_at: NOW, last_use_day: '2026-11-28' }, dayOf)).toBe('2026-11-28');
	});
});

describe('a to-do with steps', () => {
	it('can be kept as a checklist: a step with steps becomes a group', async () => {
		const db = await openTestDb();
		const todo = await addItem(db, DEVICE, {
			kind: 'todo',
			title: 'Close the cabin',
			tags: ['home'],
			at: NOW
		});
		await addStep(db, DEVICE, todo, 'Lock the shed', NOW + 1);
		const inside = (await addStep(db, DEVICE, todo, 'Inside', NOW + 2))!;
		await addStep(db, DEVICE, inside, 'Empty the fridge', NOW + 3);
		await addStep(db, DEVICE, inside, 'Turn the water off', NOW + 4);

		const id = (await saveAsChecklist(db, DEVICE, todo))!;
		const c = await list(db, id);
		expect([c.title, c.tags, c.things]).toEqual(['Close the cabin', 'home', 3]);
		expect(
			inGroups(await db.query<GroupRow>(GROUPS_SQL, [id]), await thingsOf(db, id)).map((g) => [
				g.name,
				names(g.things)
			])
		).toEqual([
			['', ['Lock the shed']],
			['Inside', ['Empty the fridge', 'Turn the water off']]
		]);
		// The to-do itself is as it was, and a to-do without steps makes no checklist.
		expect((await one(db, todo)).steps).toBe(2);
		const plain = await addItem(db, DEVICE, { kind: 'todo', title: 'Plain', at: NOW });
		expect(await saveAsChecklist(db, DEVICE, plain)).toBeNull();
	});
});
