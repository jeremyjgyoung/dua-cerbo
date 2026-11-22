// Tests for the areas built after the first slice: inbox, journal, notes, saved, tags, calendar, export.

import { addBuy } from './buy';
import { addGrocery } from './grocery';
import { addProject } from './projects';
import { addStep, deleteItem, setDone } from './tasks';
import { addManualTime } from './time';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '#lib/db/driver.js';
import { seed } from '#lib/db/seed.js';
import { openTestDb } from '#lib/db/test-db.js';
import { Tx } from '#lib/db/tx.js';
import { addDays } from '#lib/utils/dates.js';
import { addItem } from './add';
import {
	ACTIVITY_SQL,
	EVENT_SQL,
	PLAN_EVENTS_SQL,
	PLAN_TODOS_SQL,
	activityMarks,
	buildPlan,
	updateEvent,
	type ChangeLogRow,
	type EventRow,
	type PlanEventRow,
	type PlanTodoRow
} from './calendar';
import { buildExport, slug, zipFiles } from './export';
import { INBOX_SQL, sortCapture, suggestKind, type CaptureRow } from './inbox';
import {
	LINKS_FROM_SQL,
	LINKS_TO_SQL,
	addLink,
	parseTags,
	removeLink,
	updateItem,
	type LinkedRow
} from './items';
import {
	DAY_SUMMARY_SQL,
	ENTRIES_SQL,
	ENTRY_DAYS_SQL,
	ENTRY_SQL,
	daySummaryParams,
	saveJournal,
	yearBefore,
	type DaySummary,
	type EntryRow
} from './journal';
import { NOTES_SQL, NOTE_SQL, previewText, type NoteListRow, type NoteRow } from './notes';
import {
	SAVED_KINDS_SQL,
	SAVED_ONE_SQL,
	SAVED_SQL,
	hostOf,
	updateMedia,
	type SavedItemRow
} from './saved';
import { SEARCH_SQL, TAGS_FIND_SQL, TAG_TOTAL_SQL, ftsQuery, type Hit } from './search';
import {
	TAGS_ALL_SQL,
	TAGS_WITH_SQL,
	cleanTagName,
	deleteTag,
	renameTag,
	type TagRow
} from './tags';
import { ONE_SQL, TODAY_SQL, todayParams, type TodoRow } from './tasks';

const NOW = new Date(2026, 10, 20, 9, 24); // Friday 20 November 2026, 09:24
const TODAY = '2026-11-20';
const DEVICE = 'test-device';

describe('inbox', () => {
	it('guesses what a capture is', () => {
		expect(suggestKind('https://example.com/a good read')).toBe('saved');
		expect(suggestKind('Dinner with Priya 19:00')).toBe('event');
		expect(suggestKind('Ask Priya about her review habit')).toBe('todo');
		expect(suggestKind('Passport office opening hours?')).toBe('todo');
		expect(suggestKind('A "why did this slip" note on moved to-dos')).toBe('note');
	});

	it('turns a capture into a to-do for today, and it leaves the inbox', async () => {
		const db = await openTestDb();
		const id = await addItem(db, DEVICE, { kind: 'capture', title: 'Ask about the lease' });
		await sortCapture(db, DEVICE, id, 'todo', TODAY);
		expect(await db.query<CaptureRow>(INBOX_SQL)).toEqual([]);
		const [todo] = await db.query<TodoRow>(ONE_SQL, [id]);
		expect(todo).toMatchObject({ title: 'Ask about the lease', due_day: TODAY, done_at: null });
	});

	it('turns a capture with a link into a saved item', async () => {
		const db = await openTestDb();
		const id = await addItem(db, DEVICE, {
			kind: 'capture',
			title: 'https://example.com/x Calm tools'
		});
		await sortCapture(db, DEVICE, id, 'saved', TODAY);
		const [saved] = await db.query<SavedItemRow>(SAVED_ONE_SQL, [id]);
		expect(saved).toMatchObject({
			title: 'Calm tools',
			url: 'https://example.com/x',
			status: 'todo'
		});
	});

	it('puts a capture into the journal entry for today', async () => {
		const db = await openTestDb();
		await saveJournal(db, DEVICE, TODAY, 'A good day.');
		const id = await addItem(db, DEVICE, { kind: 'capture', title: 'The walk helped.' });
		await sortCapture(db, DEVICE, id, 'journal', TODAY);
		const [entry] = await db.query<EntryRow>(ENTRY_SQL, [TODAY]);
		expect(entry.body).toBe('A good day.\n\nThe walk helped.');
		expect(await db.query<CaptureRow>(INBOX_SQL)).toEqual([]);
	});
});

describe('journal', () => {
	let db: Db;
	beforeAll(async () => {
		db = await openTestDb();
		await seed(db, DEVICE, NOW);
	});

	it('lists the newest entries and the days of a month that have one', async () => {
		const entries = await db.query<EntryRow>(ENTRIES_SQL, [3]);
		expect(entries.map((e) => e.day)).toEqual(['2026-11-19', '2026-11-18', '2026-11-16']);
		const days = await db.query<{ day: string }>(ENTRY_DAYS_SQL, ['2026-11-01', '2026-11-30']);
		expect(days).toHaveLength(5);
	});

	it('counts what happened on a day from the other areas', async () => {
		const [yesterday] = await db.query<DaySummary>(DAY_SUMMARY_SQL, daySummaryParams('2026-11-19'));
		expect(yesterday).toMatchObject({ todos_done: 6, events: 1, saved: 1 });
		expect(yesterday.habits_done).toBeGreaterThan(2);
	});

	it('finds the same day a year before', () => {
		expect(yearBefore('2026-11-20')).toBe('2025-11-20');
		expect(yearBefore('2028-02-29')).toBe('2027-02-28');
	});

	it('does not make an entry from empty text, and does not log an unchanged save', async () => {
		const empty = await openTestDb();
		await saveJournal(empty, DEVICE, TODAY, '   ');
		expect(await empty.query(ENTRY_SQL, [TODAY])).toEqual([]);
		await saveJournal(empty, DEVICE, TODAY, 'One line.');
		await saveJournal(empty, DEVICE, TODAY, 'One line.');
		const log = await empty.query("SELECT seq FROM change_log WHERE tbl = 'items'");
		expect(log).toHaveLength(1);
	});
});

describe('notes and links', () => {
	it('lists notes, newest change first, with a plain preview', async () => {
		const db = await openTestDb();
		const a = await addItem(db, DEVICE, {
			kind: 'note',
			title: 'First',
			body: '# Head\n\n- [ ] one\n- two',
			at: 1000
		});
		await addItem(db, DEVICE, { kind: 'note', title: 'Second', tags: ['x'], at: 2000 });
		await updateItem(db, DEVICE, a, { body: 'Changed **text**.' });
		const list = await db.query<NoteListRow>(NOTES_SQL);
		expect(list.map((n) => n.title)).toEqual(['First', 'Second']);
		expect(previewText(list[0].preview)).toBe('Changed text.');
		expect(previewText('# Head\n\n- [ ] one\n- two [link](http://x)')).toBe('Head one two link');
	});

	it('replaces tags and reads them from typed text', async () => {
		const db = await openTestDb();
		const id = await addItem(db, DEVICE, { kind: 'note', title: 'N', tags: ['a', 'b'] });
		await updateItem(db, DEVICE, id, { tags: parseTags('#b, #C  c') });
		const [note] = await db.query<NoteRow>(NOTE_SQL, [id]);
		expect(note.tags).toBe('b c');
	});

	it('links two items both ways round, once, and can take the link away', async () => {
		const db = await openTestDb();
		const note = await addItem(db, DEVICE, { kind: 'note', title: 'Plan' });
		const todo = await addItem(db, DEVICE, { kind: 'todo', title: 'Do the plan' });
		await addLink(db, DEVICE, note, todo);
		await addLink(db, DEVICE, note, todo);
		await addLink(db, DEVICE, note, note);
		const from = await db.query<LinkedRow>(LINKS_FROM_SQL, [note]);
		expect(from.map((l) => l.title)).toEqual(['Do the plan']);
		expect((await db.query<LinkedRow>(LINKS_TO_SQL, [todo])).map((l) => l.title)).toEqual(['Plan']);
		expect((await db.query<NoteListRow>(NOTES_SQL))[0].links).toBe(1);

		await removeLink(db, DEVICE, from[0].link_id, note);
		expect(await db.query<LinkedRow>(LINKS_FROM_SQL, [note])).toEqual([]);
		await addLink(db, DEVICE, note, todo);
		expect(await db.query<LinkedRow>(LINKS_FROM_SQL, [note])).toHaveLength(1);
	});

	it('a to-do written in a note is a real to-do that knows its note', async () => {
		const db = await openTestDb();
		const note = await addItem(db, DEVICE, { kind: 'note', title: 'Trip', at: NOW.getTime() });
		await addItem(db, DEVICE, {
			kind: 'todo',
			title: 'Book the train',
			parentId: note,
			at: NOW.getTime()
		});
		const today = await db.query<TodoRow>(TODAY_SQL, todayParams(TODAY));
		expect(today.map((t) => t.title)).toEqual(['Book the train']);
		const kids = await db.query<{ title: string }>(
			"SELECT title FROM items WHERE parent_id = ? AND kind = 'todo'",
			[note]
		);
		expect(kids).toEqual([{ title: 'Book the train' }]);
	});
});

describe('saved', () => {
	it('filters by type, counts each type, and changes the status', async () => {
		const db = await openTestDb();
		await seed(db, DEVICE, NOW);
		// Four things to read or watch, and three recipes.
		expect(await db.query<SavedItemRow>(SAVED_SQL, ['', ''])).toHaveLength(7);
		const videos = await db.query<SavedItemRow>(SAVED_SQL, ['video', 'video']);
		expect(videos.map((v) => v.title)).toEqual(['Talk: local-first software']);
		const kinds = await db.query<{ media_kind: string; n: number }>(SAVED_KINDS_SQL);
		expect(Object.fromEntries(kinds.map((k) => [k.media_kind, k.n]))).toEqual({
			article: 4,
			book: 1,
			podcast: 1,
			video: 1
		});
		await updateMedia(db, DEVICE, videos[0].id, { status: 'done', length_text: ' 48 min ' });
		const [after] = await db.query<SavedItemRow>(SAVED_ONE_SQL, [videos[0].id]);
		expect(after).toMatchObject({ status: 'done', length_text: '48 min' });
		expect(hostOf('https://www.example.com/a')).toBe('example.com');
		expect(hostOf('not a link')).toBe('');
	});
});

describe('tags', () => {
	it('counts each tag by area and finds the tags used with it', async () => {
		const db = await openTestDb();
		await seed(db, DEVICE, NOW);
		const all = await db.query<TagRow>(TAGS_ALL_SQL);
		const sync = all.find((t) => t.name === 'sync')!;
		expect(sync.total).toBe(
			sync.todo + sync.note + sync.journal + sync.saved + sync.event + sync.project + sync.checklist
		);
		expect(sync.project).toBe(1);
		expect(sync.note).toBe(2);
		expect(sync.saved).toBe(2);
		const withSync = await db.query<{ name: string }>(TAGS_WITH_SQL, ['sync']);
		expect(withSync[0].name).toBe('dua-cerbo');
	});

	it('renames a tag, and joins two tags when the new name exists', async () => {
		const db = await openTestDb();
		const a = await addItem(db, DEVICE, { kind: 'note', title: 'A', tags: ['food'] });
		const b = await addItem(db, DEVICE, { kind: 'note', title: 'B', tags: ['grocery', 'food'] });
		expect(await renameTag(db, DEVICE, 'food', ' #Meals ')).toBe('meals');
		expect((await db.query<NoteRow>(NOTE_SQL, [a]))[0].tags).toBe('meals');

		expect(await renameTag(db, DEVICE, 'grocery', 'meals')).toBe('meals');
		expect((await db.query<NoteRow>(NOTE_SQL, [b]))[0].tags).toBe('meals');
		const all = await db.query<TagRow>(TAGS_ALL_SQL);
		expect(all.find((t) => t.name === 'meals')!.total).toBe(2);
		// The tag that was joined into the other is on nothing now, so it is not listed.
		expect(all.find((t) => t.name === 'grocery')).toBeUndefined();

		expect(await renameTag(db, DEVICE, 'meals', 'meals')).toBeNull();
		expect(cleanTagName(' #Deep Work! ')).toBe('deep-work');
	});

	it('deletes a tag: it comes off its items, and the items stay', async () => {
		const db = await openTestDb();
		const a = await addItem(db, DEVICE, { kind: 'note', title: 'A', tags: ['food', 'home'] });
		await addItem(db, DEVICE, { kind: 'todo', title: 'B', tags: ['food'] });
		expect(await deleteTag(db, DEVICE, '#Food')).toBe(2);
		expect((await db.query<NoteRow>(NOTE_SQL, [a]))[0].tags).toBe('home');
		expect((await db.query<TagRow>(TAGS_ALL_SQL)).map((t) => t.name)).toEqual(['home']);
		expect(await db.query(TAG_TOTAL_SQL)).toEqual([{ n: 1 }]);
		expect(await db.query(TAGS_FIND_SQL, ['%foo%', 5])).toEqual([]);
		expect(await deleteTag(db, DEVICE, 'food')).toBe(0);
		// Typed again, it is a tag again.
		await addItem(db, DEVICE, { kind: 'note', title: 'C', tags: ['food'] });
		expect((await db.query<TagRow>(TAGS_ALL_SQL)).map((t) => t.name)).toEqual(['food', 'home']);
	});
});

describe('an event', () => {
	it('can be changed and deleted, and a search hit knows its day', async () => {
		const db = await openTestDb();
		const id = await addItem(db, DEVICE, {
			kind: 'event',
			title: 'Dentist',
			day: TODAY,
			time: '14:00',
			durationMin: 30,
			tags: ['health']
		});
		const event = async () => (await db.query<EventRow>(EVENT_SQL, [id]))[0];
		expect(await event()).toMatchObject({ title: 'Dentist', day: TODAY, time: '14:00' });

		const next = addDays(TODAY, 3);
		await updateEvent(db, DEVICE, id, {
			title: ' Dentist, check-up ',
			day: next,
			time: '09:30',
			duration_min: 45,
			tags: ['health', 'teeth']
		});
		expect(await event()).toEqual({
			id,
			title: 'Dentist, check-up',
			day: next,
			time: '09:30',
			duration_min: 45,
			tags: 'health teeth'
		});
		// No time makes it an event of the whole day. A day that is no day is not written.
		await updateEvent(db, DEVICE, id, { time: null, day: 'soon' });
		expect(await event()).toMatchObject({ day: next, time: null });
		const week = await db.query<PlanEventRow>(PLAN_EVENTS_SQL, [TODAY, addDays(TODAY, 6)]);
		expect(buildPlan([next], week, [])[0].allDay.map((e) => e.title)).toEqual([
			'Dentist, check-up'
		]);

		const hits = await db.query<Hit>(SEARCH_SQL, [ftsQuery('dentist')!, 5]);
		expect(hits.map((h) => [h.kind, h.day])).toEqual([['event', next]]);

		await deleteItem(db, DEVICE, id);
		expect(await event()).toBeUndefined();
		expect(await db.query(PLAN_EVENTS_SQL, [TODAY, addDays(TODAY, 6)])).toEqual([]);
	});
});

describe('calendar plan', () => {
	it('puts events and timed to-dos on their days', async () => {
		const db = await openTestDb();
		await seed(db, DEVICE, NOW);
		const days = [TODAY, addDays(TODAY, 1)];
		const events = await db.query<PlanEventRow>(PLAN_EVENTS_SQL, [days[0], days[1]]);
		const todos = await db.query<PlanTodoRow>(PLAN_TODOS_SQL, [days[0], days[1]]);
		const [today, tomorrow] = buildPlan(days, events, todos);
		expect(today.blocks.map((b) => `${b.type} ${b.title}`)).toEqual([
			'event Standup',
			'task Draft the task data model',
			'event Lunch with Priya',
			'task Review sync engine pull request',
			'event Design review',
			'event Gym'
		]);
		expect(today.eventMin).toBe(165);
		expect(today.taskMin).toBe(135);
		expect(today.loose.map((t) => t.title)).toEqual([
			'Outline post on medium-level primitives',
			'Book dentist appointment'
		]);
		expect(tomorrow.blocks.map((b) => b.title)).toContain('Call Sam about the weekend trip');
	});
});

describe('calendar activity', () => {
	it('shows one "new" mark when an item is made, and joins close edits into one', async () => {
		const db = await openTestDb();
		const t0 = NOW.getTime();
		const id = await addItem(db, DEVICE, {
			kind: 'note',
			title: 'Sync options',
			tags: ['sync'],
			at: t0
		});
		const edit = async (minutes: number, body: string) => {
			const tx = new Tx(DEVICE, t0 + minutes * 60_000);
			tx.update('items', { id }, { body }, id);
			await tx.commit(db);
		};
		await edit(60, 'a');
		await edit(70, 'ab');
		await edit(85, 'abc');
		await edit(300, 'abcd');

		const rows = await db.query<ChangeLogRow>(ACTIVITY_SQL, [t0 - 1, t0 + 86_400_000]);
		const marks = activityMarks(rows);
		expect(
			marks.map((m) => [m.act, Math.round((m.at - t0) / 60_000), m.minutes, m.detail])
		).toEqual([
			['new', 0, 0, ''],
			['edit', 60, 25, 'text'],
			['edit', 300, 0, 'text']
		]);
		expect(marks[0].title).toBe('Sync options');
	});

	it('does not count ticking a to-do or a habit as an edit', async () => {
		const db = await openTestDb();
		const t0 = NOW.getTime();
		const id = await addItem(db, DEVICE, { kind: 'todo', title: 'Tick me', at: t0 });
		const tx = new Tx(DEVICE, t0 + 3_600_000);
		tx.update('todos', { item_id: id }, { done_at: t0 + 3_600_000 }, id);
		await tx.commit(db);
		const marks = activityMarks(
			await db.query<ChangeLogRow>(ACTIVITY_SQL, [t0 - 1, t0 + 86_400_000])
		);
		expect(marks.map((m) => m.act)).toEqual(['new']);
	});
});

describe('export', () => {
	it('writes one Markdown file for each item, in a folder for its area', async () => {
		const db = await openTestDb();
		await addItem(db, DEVICE, {
			kind: 'todo',
			title: 'Buy milk',
			tags: ['grocery'],
			at: NOW.getTime()
		});
		await addItem(db, DEVICE, {
			kind: 'note',
			title: 'Sync: options & ideas',
			body: 'Text.',
			at: NOW.getTime()
		});
		await addItem(db, DEVICE, {
			kind: 'note',
			title: 'Sync: options & ideas',
			at: NOW.getTime() + 1
		});
		await saveJournal(db, DEVICE, TODAY, 'A good day.');
		const files = await buildExport(db);
		const paths = files.map((f) => f.path);
		expect(paths[0]).toBe('tasks/buy-milk.md');
		expect(paths[1]).toBe('notes/sync-options-ideas.md');
		expect(paths[2]).toMatch(/^notes\/sync-options-ideas-[0-9a-f]{6}\.md$/);
		expect(paths[3]).toBe(`journal/${TODAY}.md`);
		expect(files[0].text).toContain('- [ ] Buy milk');
		expect(files[0].text).toContain('tags: [grocery]');
		expect(files[3].text).toContain('A good day.');
		expect(slug('  Ünïcode & more!  ')).toBe('unicode-more');
	});

	it('writes steps, projects, clips and the grocery list in a form that reads well', async () => {
		const db = await openTestDb();
		const at = NOW.getTime();
		const project = await addProject(db, DEVICE, {
			title: 'Lisbon trip',
			goal: 'A week away.',
			sections: ['Book'],
			at
		});
		const [book] = await db.query<{ id: string }>(
			'SELECT id FROM project_sections WHERE project_id = ?',
			[project]
		);
		const flights = await addItem(db, DEVICE, {
			kind: 'todo',
			title: 'Book flights',
			projectId: project,
			sectionId: book.id,
			at: at + 1
		});
		const fees = (await addStep(db, DEVICE, flights, 'Check bag fees', at + 2))!;
		await addStep(db, DEVICE, fees, 'Measure the bag', at + 3);
		await addStep(db, DEVICE, flights, 'Pay', at + 4);
		await setDone(db, DEVICE, fees, true);
		await addManualTime(db, DEVICE, flights, 50, at);
		await addBuy(db, DEVICE, {
			title: 'Rain jacket',
			priceCents: 12900,
			url: 'https://shop.example/j',
			at: at + 4
		});
		await addGrocery(db, DEVICE, { name: 'Lemons', amount: 3, at: at + 5 });
		await addGrocery(db, DEVICE, { name: 'Red lentils', amount: 500, unit: 'g', at: at + 6 });

		const files = await buildExport(db);
		const text = (path: string) => files.find((f) => f.path === path)?.text ?? '';
		expect(files.map((f) => f.path)).toEqual([
			'projects/lisbon-trip.md',
			'tasks/book-flights.md',
			'to-buy/rain-jacket.md',
			'grocery/list.md'
		]);
		// A step is a line in the file of its to-do, not a file of its own.
		expect(text('tasks/book-flights.md')).toContain(
			'- [ ] Book flights\n  - [x] Check bag fees\n    - [x] Measure the bag\n  - [ ] Pay\n'
		);
		expect(text('tasks/book-flights.md')).toContain(
			'project: Lisbon trip\nsection: Book\ntracked: 50m'
		);
		expect(text('projects/lisbon-trip.md')).toContain(
			'# Lisbon trip\n\nA week away.\n\n## Book\n\n- [ ] Book flights\n  - [x] Check bag fees'
		);
		expect(text('to-buy/rain-jacket.md')).toContain('price: $129\nshop: shop.example');
		expect(text('grocery/list.md')).toBe(
			'# Grocery list\n\n## Produce\n\n- [ ] Lemons, 3\n\n## Pantry\n\n- [ ] Red lentils, 500 g\n'
		);
	});

	it('packs the files into a zip', async () => {
		const zip = await zipFiles([{ path: 'notes/a.md', text: '# A\n' }]);
		// A zip file starts with the letters "PK".
		expect([zip[0], zip[1]]).toEqual([0x50, 0x4b]);
	});
});
