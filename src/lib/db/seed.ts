// Sample data for the first run, so the app is not empty.
// Every date is counted from today, and every row goes through the normal write path,
// so the history and the search index are real.

import { addItem, type NewItem } from '#lib/data/add.js';
import { addBuy } from '#lib/data/buy.js';
import {
	RUN_SQL,
	addChecklist,
	addForThisTime,
	leaveOut,
	useChecklist,
	type RunStep
} from '#lib/data/checklists.js';
import { addGrocery, addRecipe, setGot } from '#lib/data/grocery.js';
import { isDue } from '#lib/data/habits.js';
import { PROJECT_SECTIONS_SQL, addProject, type SectionRow } from '#lib/data/projects.js';
import { addStep, setDone } from '#lib/data/tasks.js';
import { addLog, addTracker } from '#lib/data/trackers.js';
import { parseRecipeText } from '#lib/grocery/ingredients.js';
import { addDays, atOnDay, fromDay, toDay, type Day } from '#lib/utils/dates.js';
import { newId } from '#lib/utils/ids.js';
import type { Db } from './driver';
import { Tx } from './tx';

const SET_SEEDED =
	"INSERT INTO meta (key, value) VALUES ('seeded', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value";

/**
 * Loads the sample data once. Returns true if it did.
 * The sample data is many writes. If the page was closed while they ran, the next start
 * finds the mark 'loading', takes away the part that was written, and loads it all again.
 */
export async function seedOnce(db: Db, deviceId: string): Promise<boolean> {
	const rows = await db.query<{ value: string }>("SELECT value FROM meta WHERE key = 'seeded'");
	const mark = rows[0]?.value;
	if (mark && mark !== 'loading') return false;
	if (mark === 'loading') await wipe(db);
	await db.write([{ sql: SET_SEEDED, params: ['loading'] }], ['meta']);
	await seed(db, deviceId);
	await db.write([{ sql: SET_SEEDED, params: ['sample'] }], ['meta']);
	return true;
}

export async function hasSample(db: Db): Promise<boolean> {
	const rows = await db.query<{ value: string }>("SELECT value FROM meta WHERE key = 'seeded'");
	return rows[0]?.value === 'sample';
}

/** The tables that hold items, in an order that lets each be emptied before the ones it points at. */
const TABLES = [
	'change_log',
	'recordings',
	'tracker_alerts',
	'tracker_logs',
	'trackers',
	'time_sessions',
	'buys',
	'grocery_sources',
	'grocery_items',
	'store_sections',
	'stores',
	'checklist_steps',
	'checklist_uses',
	'checklist_things',
	'checklist_groups',
	'links',
	'shares',
	'item_people',
	'people',
	'item_tags',
	'tags',
	'media',
	'journals',
	'events',
	'habit_days',
	'todos',
	'project_sections',
	'projects',
	'items'
];

async function wipe(db: Db): Promise<void> {
	await db.write(
		// The timer's place points at a to-do, so it goes with them. The settings stay.
		[
			// `items` is a view of one space. The rows of every space are in the table behind it.
			...TABLES.map((t) => ({ sql: `DELETE FROM ${t === 'items' ? 'all_items' : t}` })),
			{ sql: "DELETE FROM meta WHERE key = 'timer'" }
		],
		[...TABLES, 'meta']
	);
}

/** Removes everything. Only for clearing the sample data. */
export async function clearAll(db: Db): Promise<void> {
	await wipe(db);
	await db.write([{ sql: SET_SEEDED, params: ['cleared'] }], ['meta']);
}

export async function seed(db: Db, deviceId: string, now: Date = new Date()): Promise<void> {
	const today = toDay(now);
	/** A time on a day counted from today. `at(-1, '21:30')` is yesterday evening. */
	const at = (offset: number, time: string): number =>
		// Never later than now: nothing in the history happened in the future.
		Math.min(atOnDay(addDays(today, offset), time), now.getTime());
	const add = (item: NewItem) => addItem(db, deviceId, item);
	const done = async (id: string, when: number) => {
		const tx = new Tx(deviceId, when);
		tx.update('todos', { item_id: id }, { done_at: when }, id);
		await tx.commit(db);
	};

	// ---- Projects. They come first, so the to-dos below can be put in them as they are made. ----
	const sectionsOf = async (projectId: string) => {
		const rows = await db.query<SectionRow>(PROJECT_SECTIONS_SQL, [projectId]);
		return Object.fromEntries(rows.map((s) => [s.name, s.id]));
	};
	const sync = await addProject(db, deviceId, {
		title: 'Dua Cerbo: sync',
		goal: 'Notes and to-dos on two devices without losing an edit.',
		tags: ['dua-cerbo', 'sync'],
		sections: ['Decide', 'Build', 'Test'],
		at: at(-14, '09:00')
	});
	const syncIn = await sectionsOf(sync);
	const lisbon = await addProject(db, deviceId, {
		title: 'Lisbon trip, January',
		goal: 'A week away with Sam: three nights in Lisbon, four by the surf in Ericeira.',
		dueDay: addDays(today, 54),
		tags: ['travel'],
		people: ['sam'],
		sections: ['Decide', 'Book', 'Before leaving'],
		at: at(-13, '20:15')
	});
	const lisbonIn = await sectionsOf(lisbon);
	const office = await addProject(db, deviceId, {
		title: 'Move the home office',
		goal: 'Desk by the window, shelves up, cables out of sight.',
		status: 'someday',
		tags: ['home'],
		at: at(-25, '19:00')
	});
	/** A to-do that waits in its project: it has no day. `doneOn` is a day counted from today. */
	const inProject = async (
		projectId: string,
		sectionId: string | undefined,
		title: string,
		madeOn: number,
		more: Partial<NewItem> = {},
		doneOn?: number
	) => {
		const id = await add({
			kind: 'todo',
			title,
			projectId,
			sectionId,
			day: null,
			at: at(madeOn, '09:30'),
			...more
		});
		if (doneOn !== undefined) await done(id, at(doneOn, '11:00'));
		return id;
	};
	await inProject(sync, syncIn.Decide, 'Pick local-first or server-first', -14, {}, -12);
	await inProject(sync, syncIn.Decide, 'Choose how two edits are merged', -14, {}, -10);
	await inProject(sync, syncIn.Decide, 'Decide what sharing needs from sync', -12);
	await inProject(sync, syncIn.Build, 'Send the change log to a server', -9, { durationMin: 120 });
	await inProject(sync, syncIn.Test, 'Edit one note on two devices at once', -9, {
		durationMin: 45
	});
	await inProject(lisbon, lisbonIn.Decide, 'Pick the dates', -13, {}, -11);
	await inProject(lisbon, lisbonIn.Decide, 'Ask Sam about the week', -13, { people: ['sam'] }, -10);
	await inProject(lisbon, lisbonIn.Decide, 'Set a budget', -13, {}, -9);
	await inProject(lisbon, lisbonIn.Book, 'Book the first three nights in Lisbon', -8, {
		durationMin: 30
	});
	{
		const house = await inProject(lisbon, lisbonIn.Book, 'Book the surf house in Ericeira', -8, {
			durationMin: 30
		});
		await addStep(db, deviceId, house, 'Ask about board storage', at(-8, '09:40'));
		await addStep(db, deviceId, house, 'Pay the deposit', at(-8, '09:41'));
	}
	await inProject(lisbon, lisbonIn.Book, 'Rent a car with roof straps', -8, { durationMin: 20 });
	await inProject(lisbon, lisbonIn['Before leaving'], 'Travel insurance that covers surfing', -7, {
		durationMin: 20
	});
	await inProject(office, undefined, 'Measure the wall for shelves', -25);
	await inProject(office, undefined, 'Order the shelves', -25);
	await inProject(office, undefined, 'Tidy the cables', -25);

	// ---- Checklists: lists that are used again and again ----
	const CLOTHES = [
		'T-shirts, 2',
		'Jumper',
		'Trousers',
		'Underwear and socks, 3',
		'Sleepwear',
		'Rain jacket',
		'Shoes for walking'
	];
	const WASH = ['Toothbrush and paste', 'Deodorant', 'Sunscreen', 'Any medicine'];
	const TECH = ['Phone charger', 'Headphones', 'Power bank', 'Book or reader'];
	const PAPERS = ['Wallet', 'Keys', 'Tickets'];
	const surf = await addChecklist(db, deviceId, {
		title: 'Surf day',
		tags: ['surf'],
		groups: [
			{
				name: 'Board and gear',
				things: [
					'Board',
					'Leash',
					'Fins and fin key',
					'Wax and comb',
					{ name: 'Wetsuit', note: 'when the water is cold' }
				]
			},
			{
				name: 'For after',
				things: ['Towel or poncho', 'Dry clothes', 'Water, 2 litres', 'Sunscreen']
			},
			{ name: 'Car', things: ['Roof straps', 'Key lock box'] }
		],
		at: at(-60, '10:00')
	});
	// The one that is used most is pinned, so it stays on top whatever else is used.
	{
		const tx = new Tx(deviceId, at(-30, '10:00'));
		tx.update('items', { id: surf }, { pinned_at: tx.at }, surf);
		await tx.commit(db);
	}
	await addChecklist(db, deviceId, {
		title: 'Weekend packing',
		tags: ['travel'],
		groups: [
			{ name: 'Clothes', things: CLOTHES },
			{ name: 'Wash bag', things: WASH },
			{ name: 'Tech', things: TECH },
			{ name: 'Papers', things: PAPERS }
		],
		at: at(-50, '10:00')
	});
	const longTrip = await addChecklist(db, deviceId, {
		title: 'Long trip packing',
		tags: ['travel'],
		groups: [
			{ name: 'Clothes', things: [...CLOTHES, 'Laundry bag'] },
			{ name: 'Wash bag', things: WASH },
			{ name: 'Tech', things: [...TECH, 'Plug adapter'] },
			{ name: 'Papers', things: [...PAPERS, 'Passport', 'Travel insurance papers'] }
		],
		at: at(-50, '10:10')
	});
	await addChecklist(db, deviceId, {
		title: 'Leaving the house for a week',
		tags: ['home'],
		groups: [
			{
				name: 'Inside',
				things: [
					'Empty the fridge',
					'Take out the bins',
					'Water the plants',
					'Close the windows',
					'Turn the heating down',
					'Unplug the chargers'
				]
			},
			{
				name: 'On the way out',
				things: ['Hold the mail', 'Leave a key with Sam', 'Lock the back door']
			}
		],
		at: at(-45, '10:00')
	});
	{
		const stepOf = async (useId: string, title: string) =>
			(await db.query<RunStep>(RUN_SQL, [useId])).find((s) => s.title === title)!.id;
		// Three earlier surf days. Twice the key lock box stayed at home.
		for (const [offset, noLock] of [
			[-22, true],
			[-15, true],
			[-8, false]
		] as const) {
			const use = (await useChecklist(db, deviceId, surf, {
				day: addDays(today, offset),
				time: '07:00',
				at: at(offset - 1, '20:00')
			}))!;
			if (noLock) await leaveOut(db, deviceId, await stepOf(use, 'Key lock box'));
			await setDone(db, deviceId, use, true, at(offset, '06:50'));
		}
		// The surf day that is being packed now: tomorrow morning.
		const next = (await useChecklist(db, deviceId, surf, {
			day: addDays(today, 1),
			time: '07:00',
			at: at(-1, '19:00')
		}))!;
		await leaveOut(db, deviceId, await stepOf(next, 'Key lock box'));
		await addForThisTime(db, deviceId, next, 'Reef booties', 'Board and gear', at(-1, '19:05'));
		for (const title of ['Board', 'Leash', 'Fins and fin key', 'Wax and comb', 'Towel or poncho']) {
			await done(await stepOf(next, title), at(0, '07:10'));
		}
		// Packing for the trip is a to-do of the project, made from the long packing list.
		await useChecklist(db, deviceId, longTrip, {
			title: 'Pack',
			projectId: lisbon,
			sectionId: lisbonIn['Before leaving'],
			at: at(-7, '10:00')
		});
	}

	// ---- To-dos for today ----
	const landlord = await add({
		kind: 'todo',
		title: 'Reply to landlord about the lease renewal',
		tags: ['home'],
		durationMin: 15,
		day: today,
		at: at(-1, '18:10')
	});
	await done(landlord, at(0, '08:42'));
	const model = await add({
		kind: 'todo',
		title: 'Draft the task data model',
		tags: ['dua-cerbo', 'sync'],
		durationMin: 90,
		day: addDays(today, -1),
		projectId: sync,
		sectionId: syncIn.Build,
		at: at(-5, '08:20')
	});
	{
		// It was planned for yesterday and then moved, so it has a history.
		const tx = new Tx(deviceId, at(-1, '08:45'));
		tx.update('todos', { item_id: model }, { due_day: today }, model);
		await tx.commit(db);
		const tx2 = new Tx(deviceId, at(0, '07:50'));
		tx2.update('todos', { item_id: model }, { due_time: '10:00' }, model);
		await tx2.commit(db);
	}
	{
		// Its steps. They have no day of their own: they follow the to-do.
		const step = (title: string, minute: number, under = model) =>
			addStep(db, deviceId, under, title, at(-4, `09:0${minute}`));
		const kinds = await step('List the kinds of item', 0);
		const tables = await step('Sketch the tables', 1);
		await step('Decide how nesting is stored', 2, tables!);
		await step('Decide how a checklist is stored', 3, tables!);
		await step('Write up the open questions', 4);
		await done(kinds!, at(-1, '16:30'));
	}
	{
		// Time tracked on it and on the reply to the landlord. A session that would start
		// after "now" is left out, so nothing was tracked in the future.
		const session = async (
			itemId: string | null,
			kind: 'focus' | 'stopwatch' | 'break',
			offset: number,
			from: string,
			to: string
		) => {
			const start = at(offset, from);
			const end = at(offset, to);
			if (end <= start) return;
			await db.write(
				[
					{
						sql: 'INSERT INTO time_sessions (id, item_id, kind, block_no, started_at, ended_at, completed) VALUES (?, ?, ?, ?, ?, ?, ?)',
						params: [
							newId(start),
							itemId,
							kind,
							kind === 'stopwatch' ? null : 1,
							start,
							end,
							// A focus block that ran its 25 minutes was finished.
							kind === 'focus' && end - start >= 25 * 60_000 ? 1 : 0
						]
					}
				],
				['time_sessions']
			);
		};
		await session(model, 'focus', -1, '15:10', '15:35');
		await session(landlord, 'stopwatch', 0, '08:30', '08:42');
		await session(model, 'focus', 0, '08:50', '09:15');
		await session(null, 'break', 0, '09:15', '09:20');
	}
	await add({
		kind: 'todo',
		title: 'Review sync engine pull request',
		tags: ['sync'],
		durationMin: 45,
		day: today,
		time: '14:00',
		projectId: sync,
		sectionId: syncIn.Build,
		at: at(-1, '12:20')
	});
	await add({
		kind: 'todo',
		title: 'Outline post on medium-level primitives',
		tags: ['writing'],
		durationMin: 60,
		day: today,
		at: at(-4, '17:10')
	});
	await add({
		kind: 'todo',
		title: 'Book dentist appointment',
		tags: ['health'],
		durationMin: 10,
		day: today,
		at: at(-3, '10:30')
	});

	// ---- Later this week and someday ----
	await add({
		kind: 'todo',
		title: 'Call Sam about the weekend trip',
		tags: ['home'],
		people: ['sam'],
		durationMin: 20,
		day: addDays(today, 1),
		time: '17:30',
		at: at(-6, '17:40')
	});
	await add({
		kind: 'todo',
		title: 'Compare TipTap and Lexical',
		tags: ['dua-cerbo', 'editor'],
		durationMin: 60,
		day: addDays(today, 2),
		time: '10:00',
		at: at(-4, '16:10')
	});
	await add({
		kind: 'todo',
		title: 'Renew passport photos',
		tags: ['home'],
		durationMin: 30,
		day: addDays(today, 3),
		projectId: lisbon,
		sectionId: lisbonIn['Before leaving'],
		at: at(-12, '09:00')
	});
	{
		// A to-do of the trip that has a day, so it shows in the week. It has steps.
		const flights = await add({
			kind: 'todo',
			title: 'Book flights',
			tags: ['travel'],
			durationMin: 45,
			day: addDays(today, 2),
			projectId: lisbon,
			sectionId: lisbonIn.Book,
			at: at(-8, '09:35')
		});
		const compare = await addStep(
			db,
			deviceId,
			flights,
			'Compare morning and evening flights',
			at(-8, '09:36')
		);
		const fees = await addStep(db, deviceId, flights, 'Check board bag fees', at(-8, '09:37'));
		await addStep(db, deviceId, fees!, 'Measure the board bag', at(-8, '09:38'));
		await addStep(
			db,
			deviceId,
			flights,
			'Pay, and add the flights to the calendar',
			at(-8, '09:39')
		);
		await done(compare!, at(-2, '20:10'));
	}
	for (const title of [
		'Learn to bake sourdough',
		'Sort the photo archive',
		'Plan a week of hiking'
	]) {
		await add({ kind: 'todo', title, day: null, at: at(-20, '20:00') });
	}

	// ---- To-dos done on the last six days, for the "done" chart ----
	const past: [number, string, string, string][] = [
		[-6, 'Make quick capture open instantly', 'dua-cerbo', '11:40'],
		[-6, 'Pay the electricity bill', 'home', '13:05'],
		[-6, 'Send the invoice for October', 'work', '16:30'],
		[-5, 'Write first sketch of the data model', 'dua-cerbo', '10:55'],
		[-5, 'Sketch the today view', 'dua-cerbo', '14:51'],
		[-5, 'Reply to Marta about planning', 'work', '15:20'],
		[-5, 'Order printer paper', 'home', '17:02'],
		[-5, 'Back up the laptop', 'home', '21:15'],
		[-4, 'Read the sync engine design notes', 'sync', '09:50'],
		[-4, 'Fix the tag colour contrast', 'dua-cerbo', '12:10'],
		[-4, 'Book train tickets', 'home', '13:30'],
		[-4, 'Draft the weekly review template', 'writing', '16:45'],
		[-3, 'Buy a birthday card', 'home', '11:20'],
		[-1, 'Tidy the inbox', 'dua-cerbo', '09:25'],
		[-1, 'Name the seven areas', 'dua-cerbo', '10:40'],
		[-1, 'Write up the capture rule', 'writing', '12:05'],
		[-1, 'Call the bank', 'home', '14:15'],
		[-1, 'Stretch goals for the quarter', 'work', '15:50'],
		[-1, 'Water the plants', 'home', '18:40']
	];
	for (const [offset, title, tag, time] of past) {
		const id = await add({
			kind: 'todo',
			title,
			tags: [tag],
			durationMin: 30,
			day: addDays(today, offset),
			at: at(offset, '08:00')
		});
		await done(id, at(offset, time));
	}

	// ---- Habits, with five weeks of history ----
	// Each pattern is read backwards from yesterday, one letter for each due day:
	// x done, o missed, s skipped.
	const start = addDays(today, -34);
	const habits: { item: NewItem; pattern: string; today?: boolean }[] = [
		{
			item: { kind: 'todo', title: 'Stretch', tags: ['health'], durationMin: 10, repeat: 'daily' },
			pattern: 'xxxxxxxxxxxoxxxxxxxxxxxxxoxxxxxxxox',
			today: true
		},
		{
			item: {
				kind: 'todo',
				title: 'Write the journal',
				tags: ['writing'],
				durationMin: 10,
				repeat: 'daily',
				time: '21:30'
			},
			pattern: 'xxxoxxxxxxoxxxxxxxxoxxxxoxxxxxxxxxx'
		},
		{
			item: {
				kind: 'todo',
				title: 'Walk 30 min',
				tags: ['health'],
				durationMin: 30,
				repeat: 'daily'
			},
			pattern: 'xxxxxxsxoxoxxxxxoxxxxxxosxxxxxxxxxx'
		},
		{
			item: {
				kind: 'todo',
				title: 'Read 20 min',
				tags: ['reading'],
				durationMin: 20,
				repeat: 'daily',
				time: '21:00'
			},
			pattern: 'xxoxxxoxxxxxoxxoxxxoxxxoxxoxxxxxoxx'
		},
		{
			item: {
				kind: 'todo',
				title: 'Gym',
				tags: ['health'],
				durationMin: 60,
				repeat: 'weekly:2,4,6',
				time: '18:30'
			},
			pattern: 'xxxxxxxoxxoxxxx'
		},
		{
			item: {
				kind: 'todo',
				title: 'Weekly review',
				tags: ['review'],
				durationMin: 45,
				repeat: 'weekly:5',
				time: '16:00'
			},
			pattern: 'xoxxx'
		}
	];
	for (const h of habits) {
		const id = await add({ ...h.item, day: start, at: at(-34, '07:00') });
		const tx = new Tx(deviceId);
		let k = 0;
		for (let offset = -1; offset >= -34; offset--) {
			const day: Day = addDays(today, offset);
			if (!isDue(h.item.repeat!, day, start)) continue;
			const letter = h.pattern[k++ % h.pattern.length];
			if (letter === 'o') continue;
			tx.at = at(offset, '19:00');
			tx.upsert(
				'habit_days',
				{ item_id: id, day },
				{ state: letter === 's' ? 'skipped' : 'done', at: tx.at },
				id
			);
		}
		if (h.today) {
			tx.at = at(0, '07:05');
			tx.upsert('habit_days', { item_id: id, day: today }, { state: 'done', at: tx.at }, id);
		}
		await tx.commit(db);
	}

	// ---- Events ----
	for (let offset = -2; offset <= 4; offset++) {
		if (fromDay(addDays(today, offset)).getDay() % 6 === 0) continue; // no standup at the weekend
		await add({
			kind: 'event',
			title: 'Standup',
			day: addDays(today, offset),
			time: '09:00',
			durationMin: 15,
			at: at(-30, '09:00')
		});
	}
	await add({
		kind: 'event',
		title: 'Lunch with Priya',
		people: ['priya'],
		day: today,
		time: '13:00',
		durationMin: 60,
		at: at(-3, '11:00')
	});
	await add({
		kind: 'event',
		title: 'Design review',
		day: today,
		time: '15:00',
		durationMin: 60,
		at: at(-7, '10:00')
	});
	await add({
		kind: 'event',
		title: 'Gym',
		tags: ['health'],
		day: today,
		time: '18:30',
		durationMin: 30,
		at: at(-30, '09:00')
	});
	await add({
		kind: 'event',
		title: '1:1 with Marta',
		people: ['marta'],
		day: addDays(today, 1),
		time: '11:00',
		durationMin: 30,
		at: at(-7, '10:05')
	});

	// ---- Notes ----
	await add({
		kind: 'note',
		title: 'Reading: How to Take Smart Notes',
		tags: ['writing', 'reading'],
		body: 'A note is only useful if it connects to another note.',
		at: at(-11, '20:30')
	});
	await add({
		kind: 'note',
		title: 'Weekly review template',
		tags: ['writing', 'review'],
		body: '1. What got done?\n2. What slipped, and why?\n3. What matters next week?',
		at: at(-5, '19:30')
	});
	await add({
		kind: 'note',
		title: 'Task data model sketch',
		tags: ['dua-cerbo', 'sync'],
		body: 'Store what happened to a task, not only its current state.',
		at: at(-5, '09:10')
	});
	await add({
		kind: 'note',
		title: 'Editor: TipTap or Lexical',
		tags: ['dua-cerbo', 'editor'],
		body: 'TipTap has the better schema for custom blocks. Lexical is lighter.',
		at: at(-4, '15:00')
	});
	await add({
		kind: 'note',
		title: 'Local-first sync options',
		tags: ['dua-cerbo', 'sync'],
		body: 'A change log on each device, pushed to the server. Last write wins for each field.',
		at: at(0, '07:24')
	});

	// ---- Journal: one entry for each day, written in the evening ----
	const entries: [number, string, string[]][] = [
		[-6, 'Slow day. Paid bills, cleared the desk, and felt better for it.', []],
		[-5, 'First sketch of the data model. It is simpler than I feared.', ['sync']],
		[-4, 'Long walk at lunch. The afternoon went well because of it.', ['health']],
		[-2, 'Store what happened to a task, not just the tick.', ['sync']],
		[
			-1,
			'Quick capture finally feels instant. The trick was not asking what kind of thing it is until later.',
			['dua-cerbo']
		]
	];
	for (const [offset, text, tags] of entries) {
		await add({
			kind: 'journal',
			title: text,
			tags,
			day: addDays(today, offset),
			at: at(offset, '21:20')
		});
	}

	// ---- Saved media ----
	await add({
		kind: 'saved',
		title: 'How to Take Smart Notes',
		mediaKind: 'book',
		lengthText: '14 marks',
		status: 'done',
		tags: ['writing', 'reading'],
		at: at(-11, '20:00')
	});
	await add({
		kind: 'saved',
		title: 'Interview on calm software',
		mediaKind: 'podcast',
		lengthText: '55 min',
		url: 'https://example.com/calm-software',
		tags: ['ideas'],
		at: at(-12, '08:30')
	});
	await add({
		kind: 'saved',
		title: 'Talk: local-first software',
		mediaKind: 'video',
		lengthText: '20 min left',
		url: 'https://example.com/local-first-talk',
		status: 'going',
		tags: ['sync'],
		at: at(-5, '16:00')
	});
	await add({
		kind: 'saved',
		title: 'A plain-language CRDT explainer',
		mediaKind: 'article',
		lengthText: '12 min',
		url: 'https://example.com/crdt-explainer',
		tags: ['sync', 'reading'],
		at: at(-1, '13:30')
	});

	// ---- Recipes, kept in Media with the tag "recipe", and the grocery list ----
	const recipe = async (title: string, serves: number, ingredients: string[], madeOn: number) => {
		const body = `Serves ${serves}\n\n## Ingredients\n\n${ingredients.map((i) => `- ${i}`).join('\n')}`;
		const id = await add({
			kind: 'saved',
			title,
			body,
			mediaKind: 'article',
			status: 'going',
			tags: ['recipe'],
			at: at(madeOn, '19:40')
		});
		return { itemId: id, title, ...parseRecipeText(body) };
	};
	const traybake = await recipe(
		'Lemon chicken traybake',
		4,
		['3 lemons', '8 chicken thighs', '500 g greek yogurt', '1 head garlic', '2 tbsp olive oil'],
		-9
	);
	const soup = await recipe(
		'Red lentil soup',
		6,
		[
			'500 g red lentils',
			'4 carrots',
			'1 bag baby spinach',
			'1 l vegetable stock',
			'1 jar ground cumin',
			'1 head garlic'
		],
		-6
	);
	await recipe(
		'Sheet-pan gnocchi with sausage',
		4,
		[
			'500 g potato gnocchi',
			'6 italian sausages',
			'300 g cherry tomatoes',
			'1 red onion',
			'1 bag baby spinach',
			'50 g parmesan',
			'3 cloves garlic',
			'2 tbsp olive oil',
			'Salt and pepper'
		],
		-2
	);
	{
		const byHand: [string, number | null, string][] = [
			['Bananas', 6, ''],
			['Sourdough loaf', 1, ''],
			['Oat milk', 2, ''],
			['Eggs', 12, ''],
			['Frozen peas', 1, 'bag'],
			['Sparkling water', 12, ''],
			['Dish soap', null, ''],
			['Paper towels', 6, 'roll']
		];
		const ids: Record<string, string> = {};
		for (const [name, amount, unit] of byHand) {
			ids[name] = (await addGrocery(db, deviceId, { name, amount, unit, at: at(-1, '18:00') }))!;
		}
		const oil = (ing: { name: string }) => ing.name !== 'olive oil';
		await addRecipe(db, deviceId, {
			itemId: traybake.itemId,
			title: traybake.title,
			serves: traybake.serves,
			things: traybake.ingredients.filter(oil)
		});
		await addRecipe(db, deviceId, {
			itemId: soup.itemId,
			title: soup.title,
			serves: soup.serves,
			things: soup.ingredients
		});
		// A few things are in the basket already.
		for (const name of ['Eggs', 'Paper towels']) await setGot(db, deviceId, ids[name], true);
	}

	// ---- To buy: things clipped to buy later ----
	await addBuy(db, deviceId, {
		title: 'Film camera for Sam',
		url: 'https://example.com/shop/film-camera',
		shop: 'Lumen Supply',
		priceCents: 18500,
		state: 'decided',
		dueDay: addDays(today, 21),
		tags: ['gift'],
		people: ['sam'],
		note: 'Takes 35 mm film. Get two rolls with it.',
		at: at(-6, '21:10')
	});
	await addBuy(db, deviceId, {
		title: 'Cast-iron pan, 26 cm',
		url: 'https://example.com/shop/cast-iron-pan',
		shop: 'Kiln and Co',
		priceCents: 4800,
		state: 'decided',
		tags: ['home'],
		at: at(-11, '12:30')
	});
	await addBuy(db, deviceId, {
		title: 'Rain jacket',
		url: 'https://example.com/shop/rain-jacket',
		shop: 'Northtrail',
		priceCents: 12900,
		tags: ['clothes'],
		note: 'Try one on in a shop first.',
		at: at(-3, '19:20')
	});
	await addBuy(db, deviceId, {
		title: 'Desk lamp with a warm bulb',
		url: 'https://example.com/shop/desk-lamp',
		shop: 'Lumen Supply',
		priceCents: 6400,
		tags: ['home', 'desk'],
		at: at(-8, '08:15')
	});
	await addBuy(db, deviceId, {
		title: 'Noise-cancelling headphones',
		url: 'https://example.com/shop/headphones',
		shop: 'Fieldhouse',
		priceCents: 27900,
		tags: ['desk'],
		note: 'Compare with the pair Marta has.',
		at: at(-18, '13:00')
	});
	await addBuy(db, deviceId, {
		title: 'Hiking socks, 3 pairs',
		url: 'https://example.com/shop/hiking-socks',
		shop: 'Northtrail',
		priceCents: 3600,
		tags: ['clothes'],
		at: at(-3, '19:25')
	});
	await addBuy(db, deviceId, { title: 'Standing desk mat', tags: ['desk'], at: at(0, '08:10') });

	// ---- Trackers: things that are logged each time they happen ----
	const logs = async (id: string, times: [number, string, string?][]) => {
		for (const [offset, from, to] of times) {
			const start = at(offset, from);
			const end = to ? at(offset, to) : start;
			// A time of today that has not come yet did not happen.
			if (end >= now.getTime() && offset === 0) continue;
			await addLog(db, deviceId, id, { start, end }, end);
		}
	};
	const ferns = await addTracker(db, deviceId, {
		title: 'Water the ferns',
		verb: 'Watered',
		tags: ['plants'],
		alerts: [{ kind: 'after', minutes: 3 * 1440, atTime: '09:00' }],
		at: at(-30, '09:00')
	});
	// Watered four days ago with an alert after three: it is a day late.
	await logs(
		ferns,
		[-19, -16, -13, -10, -7, -4].map((d) => [d, '08:30'])
	);
	const monstera = await addTracker(db, deviceId, {
		title: 'Water the monstera',
		verb: 'Watered',
		tags: ['plants'],
		alerts: [{ kind: 'after', minutes: 7 * 1440, atTime: '09:00' }],
		at: at(-60, '09:00')
	});
	await logs(
		monstera,
		[-51, -44, -37, -30, -21, -15, -7].map((d) => [d, '09:10'])
	);
	const naps = await addTracker(db, deviceId, {
		title: 'Naps',
		logKind: 'span',
		verb: 'Start nap',
		tags: ['baby'],
		alerts: [
			{ kind: 'after', minutes: 105, againMin: 15 },
			{ kind: 'running', minutes: 120 }
		],
		quietFrom: '19:00',
		quietTo: '07:00',
		at: at(-20, '08:00')
	});
	await logs(naps, [
		[-6, '09:20', '10:30'],
		[-6, '13:00', '14:40'],
		[-5, '09:00', '10:15'],
		[-5, '12:40', '14:10'],
		[-5, '16:30', '17:00'],
		[-4, '09:30', '10:20'],
		[-4, '13:10', '15:00'],
		[-3, '08:50', '10:10'],
		[-3, '12:30', '14:00'],
		[-2, '09:15', '10:35'],
		[-2, '13:20', '14:50'],
		[-2, '16:40', '17:05'],
		[-1, '09:10', '10:25'],
		[-1, '12:45', '14:20'],
		[0, '09:05', '10:20'],
		[0, '12:50', '14:25']
	]);
	const filter = await addTracker(db, deviceId, {
		title: 'Water filter',
		verb: 'Changed',
		tags: ['home'],
		alerts: [{ kind: 'after', minutes: 60 * 1440, atTime: '09:00' }],
		at: at(-110, '10:00')
	});
	await logs(filter, [
		[-104, '10:00'],
		[-44, '10:00']
	]);

	// ---- Inbox ----
	for (const text of [
		'Idea: a "why did this slip" note on moved to-dos',
		'Ask Priya about her review habit',
		'Passport office opening hours?'
	]) {
		await add({ kind: 'capture', title: text, at: at(-1, '22:10') });
	}
}
