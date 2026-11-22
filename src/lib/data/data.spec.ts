import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '#lib/db/driver.js';
import { clearAll, hasSample, seed, seedOnce } from '#lib/db/seed.js';
import { openTestDb } from '#lib/db/test-db.js';
import { addDays } from '#lib/utils/dates.js';
import { addItem } from './add';
import {
	HABITS_SQL,
	HISTORY_SQL,
	ONE_SQL,
	SOMEDAY_SQL,
	TODAY_SQL,
	UPCOMING_SQL,
	historyLines,
	setDone,
	todayParams,
	updateTodo,
	type ChangeRow,
	type TodoRow
} from './tasks';
import {
	HABIT_DAYS_SQL,
	dayStates,
	recordsByHabit,
	setHabitDay,
	streak,
	type HabitDayRow
} from './habits';
import { NAV_COUNTS_SQL, TAG_ITEMS_SQL, type NavCounts } from './overview';
import {
	PEOPLE_FIND_SQL,
	SEARCH_SQL,
	TAGS_FIND_SQL,
	ftsQuery,
	likeContains,
	type Hit,
	type TagHit
} from './search';
import { toMarkdown } from './markdown';
import { toDay } from '#lib/utils/dates.js';

const NOW = new Date(2026, 10, 20, 9, 24); // Friday 20 November 2026, 09:24
const TODAY = '2026-11-20';
const DEVICE = 'test-device';

describe('with the sample data', () => {
	let db: Db;
	beforeAll(async () => {
		db = await openTestDb();
		await seed(db, DEVICE, NOW);
	});

	it("today's list has the five to-dos, the done one first", async () => {
		const rows = await db.query<TodoRow>(TODAY_SQL, todayParams(TODAY));
		expect(rows.map((r) => r.title)).toEqual([
			'Reply to landlord about the lease renewal',
			'Draft the task data model',
			'Review sync engine pull request',
			'Outline post on medium-level primitives',
			'Book dentist appointment'
		]);
		expect(rows[0].done_at).not.toBeNull();
		expect(rows[1].tags).toBe('dua-cerbo sync');
		expect(rows[1].due_time).toBe('10:00');
	});

	it('later this week and someday are separate lists', async () => {
		const later = await db.query<TodoRow>(UPCOMING_SQL, [TODAY, addDays(TODAY, 6)]);
		expect(later.map((r) => r.title)).toEqual([
			'Surf day',
			'Call Sam about the weekend trip',
			'Compare TipTap and Lexical',
			'Book flights',
			'Renew passport photos'
		]);
		// The first is a checklist in use: one to-do, with the things as its steps.
		expect([later[0].checklist, later[0].steps, later[0].steps_done]).toEqual(['Surf day', 11, 5]);
		// The last two are to-dos of a project that have a day. The rest of the project waits in it.
		expect(later.map((r) => r.project)).toEqual([
			null,
			null,
			null,
			'Lisbon trip, January',
			'Lisbon trip, January'
		]);
		expect(later[1].people).toBe('sam');
		expect(await db.query<TodoRow>(SOMEDAY_SQL)).toHaveLength(3);
	});

	it('habits have five weeks of history and the designed streaks', async () => {
		const habits = await db.query<TodoRow>(HABITS_SQL);
		expect(habits.map((h) => h.title)).toEqual([
			'Stretch',
			'Write the journal',
			'Walk 30 min',
			'Read 20 min',
			'Gym',
			'Weekly review'
		]);
		const records = recordsByHabit(
			await db.query<HabitDayRow>(HABIT_DAYS_SQL, [addDays(TODAY, -60)])
		);
		const streakOf = (title: string) => {
			const h = habits.find((x) => x.title === title)!;
			const states = dayStates(
				h.repeat!,
				h.due_day!,
				h.due_day!,
				TODAY,
				records.get(h.id) ?? new Map(),
				TODAY
			);
			return streak(states.map((s) => s.state));
		};
		expect(streakOf('Stretch')).toBe(12);
		expect(streakOf('Write the journal')).toBe(3);
		expect(streakOf('Walk 30 min')).toBe(7);
		expect(streakOf('Read 20 min')).toBe(2);
		expect(streakOf('Gym')).toBe(7);
	});

	it('a to-do keeps its history', async () => {
		const rows = await db.query<TodoRow>(TODAY_SQL, todayParams(TODAY));
		const model = rows.find((r) => r.title === 'Draft the task data model')!;
		const log = await db.query<ChangeRow>(HISTORY_SQL, [model.id]);
		const lines = historyLines(log, TODAY, (ms) => toDay(new Date(ms)));
		expect(lines.map((l) => l.text)).toEqual([
			'Made',
			'Tag added',
			'Tag added',
			'Moved to Fri 20',
			'Time set to 10:00'
		]);
		expect(lines[4].when).toBe('07:50');
	});

	it('search finds items by word, tags by name and people by name', async () => {
		const hits = await db.query<Hit>(SEARCH_SQL, [ftsQuery('sync eng')!, 10]);
		expect(hits.map((h) => h.title)).toContain('Review sync engine pull request');
		const tags = await db.query<TagHit>(TAGS_FIND_SQL, [likeContains('sy'), 8]);
		expect(tags[0].name).toBe('sync');
		expect(tags[0].n).toBeGreaterThan(4);
		const people = await db.query<{ handle: string; n: number }>(PEOPLE_FIND_SQL, [
			likeContains('sa'),
			likeContains('sa'),
			8
		]);
		// A to-do, a project, a to-do in that project and a gift to buy mention Sam.
		expect(people).toEqual([{ handle: 'sam', name: 'Sam', n: 4 }]);
	});

	it('a tag shows its items from every area', async () => {
		const rows = await db.query<{ kind: string }>(TAG_ITEMS_SQL, ['sync']);
		expect(new Set(rows.map((r) => r.kind))).toEqual(
			new Set(['todo', 'note', 'journal', 'saved', 'project'])
		);
	});

	it('the sidebar counts are right', async () => {
		const [counts] = await db.query<NavCounts>(NAV_COUNTS_SQL);
		expect(counts).toEqual({ inbox: 3, tasks: 9, notes: 5, saved: 7 });
	});
});

describe('changes', () => {
	it('adds the example to-do with its tag, due today', async () => {
		const db = await openTestDb();
		const id = await addItem(db, DEVICE, {
			kind: 'todo',
			title: 'buy milk',
			tags: ['grocery'],
			at: NOW.getTime()
		});
		const [row] = await db.query<TodoRow>(ONE_SQL, [id]);
		expect(row).toMatchObject({
			title: 'buy milk',
			tags: 'grocery',
			due_day: TODAY,
			done_at: null,
			repeat: null
		});
	});

	it('uses one tag row for the same tag, whatever the capitals', async () => {
		const db = await openTestDb();
		await addItem(db, DEVICE, { kind: 'todo', title: 'a', tags: ['Home'] });
		await addItem(db, DEVICE, { kind: 'todo', title: 'b', tags: ['home', 'HOME'] });
		expect(await db.query('SELECT name FROM tags')).toEqual([{ name: 'home' }]);
	});

	it('puts journal lines for one day into one entry', async () => {
		const db = await openTestDb();
		const a = await addItem(db, DEVICE, {
			kind: 'journal',
			title: 'First line',
			at: NOW.getTime()
		});
		const b = await addItem(db, DEVICE, {
			kind: 'journal',
			title: 'Second line',
			at: NOW.getTime() + 1000
		});
		expect(b).toBe(a);
		const rows = await db.query<{ body: string }>('SELECT body FROM items WHERE id = ?', [a]);
		expect(rows[0].body).toBe('First line\n\nSecond line');
	});

	it('ticks and unticks a to-do, and replaces its tags', async () => {
		const db = await openTestDb();
		const id = await addItem(db, DEVICE, { kind: 'todo', title: 'x', tags: ['a', 'b'] });
		await setDone(db, DEVICE, id, true);
		expect((await db.query<TodoRow>(ONE_SQL, [id]))[0].done_at).not.toBeNull();
		await setDone(db, DEVICE, id, false);
		expect((await db.query<TodoRow>(ONE_SQL, [id]))[0].done_at).toBeNull();
		await updateTodo(db, DEVICE, id, { tags: ['b', 'c'], due_time: '12:30' });
		const [row] = await db.query<TodoRow>(ONE_SQL, [id]);
		expect(row.tags?.split(' ').sort()).toEqual(['b', 'c']);
		expect(row.due_time).toBe('12:30');
	});

	it('marks a habit day and takes the mark back', async () => {
		const db = await openTestDb();
		const id = await addItem(db, DEVICE, {
			kind: 'todo',
			title: 'Stretch',
			repeat: 'daily',
			at: NOW.getTime()
		});
		await setHabitDay(db, DEVICE, id, TODAY, 'done');
		await setHabitDay(db, DEVICE, id, TODAY, 'open');
		const rows = await db.query<HabitDayRow>(HABIT_DAYS_SQL, [TODAY]);
		expect(rows).toHaveLength(1);
		expect(rows[0].state).toBe('open');
	});

	it('saves a link from the typed text', async () => {
		const db = await openTestDb();
		const id = await addItem(db, DEVICE, {
			kind: 'saved',
			title: 'https://example.com/a Good read'
		});
		const rows = await db.query<{ title: string; url: string }>(
			'SELECT i.title, m.url FROM items i JOIN media m ON m.item_id = i.id WHERE i.id = ?',
			[id]
		);
		expect(rows[0]).toEqual({ title: 'Good read', url: 'https://example.com/a' });
	});

	it('is loaded again from the start when the first load was cut off', async () => {
		const db = await openTestDb();
		// What a closed page leaves behind: the mark, and the part that was written.
		await db.write(
			[{ sql: "INSERT INTO meta (key, value) VALUES ('seeded', 'loading')" }],
			['meta']
		);
		await addItem(db, DEVICE, { kind: 'note', title: 'Half of the sample data' });

		expect(await seedOnce(db, DEVICE)).toBe(true);
		expect(await hasSample(db)).toBe(true);
		expect(
			await db.query("SELECT title FROM items WHERE title = 'Half of the sample data'")
		).toEqual([]);
		// Each sample item is there once.
		expect(
			await db.query("SELECT COUNT(*) AS n FROM items WHERE title = 'Draft the task data model'")
		).toEqual([{ n: 1 }]);
		expect(await seedOnce(db, DEVICE)).toBe(false);
	});

	it('loads the sample data once and can clear it', async () => {
		const db = await openTestDb();
		expect(await seedOnce(db, DEVICE)).toBe(true);
		expect(await seedOnce(db, DEVICE)).toBe(false);
		expect(await hasSample(db)).toBe(true);
		await clearAll(db);
		expect(await hasSample(db)).toBe(false);
		expect(await db.query('SELECT COUNT(*) AS n FROM items')).toEqual([{ n: 0 }]);
		expect(await seedOnce(db, DEVICE)).toBe(false);
	});
});

describe('toMarkdown', () => {
	it('writes a to-do with a header and a checkbox', () => {
		const md = toMarkdown({
			id: 'abc',
			kind: 'todo',
			title: 'Buy milk',
			body: 'Oat, not soy.',
			tags: ['grocery'],
			people: ['sam'],
			created_at: NOW.getTime(),
			updated_at: NOW.getTime(),
			due_day: TODAY,
			due_time: '12:30',
			duration_min: 10,
			repeat: null,
			done_at: null
		});
		expect(md).toBe(
			[
				'---',
				'id: abc',
				'kind: todo',
				'due: 2026-11-20 12:30',
				'estimate: 10m',
				'tags: [grocery]',
				'people: [sam]',
				'created: 2026-11-20',
				'updated: 2026-11-20',
				'---',
				'',
				'- [ ] Buy milk',
				'',
				'Oat, not soy.',
				''
			].join('\n')
		);
	});

	it('writes a note and a journal entry', () => {
		const base = {
			id: 'n1',
			tags: [],
			people: [],
			created_at: NOW.getTime(),
			updated_at: NOW.getTime()
		};
		expect(toMarkdown({ ...base, kind: 'note', title: 'Sync options', body: 'Text.' })).toContain(
			'# Sync options\n\nText.\n'
		);
		expect(
			toMarkdown({ ...base, kind: 'journal', title: '', body: 'A good day.', day: TODAY })
		).toContain('day: 2026-11-20');
	});
});

describe('the sample data early in the morning', () => {
	it('has no tracked time that ends after now', async () => {
		const db = await openTestDb();
		const early = new Date(2026, 10, 20, 7, 0);
		await seed(db, DEVICE, early);
		const sessions = await db.query<{ started_at: number; ended_at: number }>(
			'SELECT started_at, ended_at FROM time_sessions'
		);
		// Only yesterday's block is there: the ones from 08:30 on have not happened yet.
		expect(sessions).toHaveLength(1);
		for (const s of sessions) {
			expect(s.ended_at).toBeLessThanOrEqual(early.getTime());
			expect(s.ended_at).toBeGreaterThan(s.started_at);
		}
	});
});
