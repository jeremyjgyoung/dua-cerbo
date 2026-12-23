import { describe, expect, it } from 'vitest';
import { createDb, type Db } from '#lib/db/driver.js';
import { migrate } from '#lib/db/migrate.js';
import { createNodeDriver } from '#lib/db/node-driver.js';
import { MIGRATIONS } from '#lib/db/schema.js';
import { openTestDb } from '#lib/db/test-db.js';
import { addItem } from './add';
import { buildExport } from './export';
import { ENTRY_SQL, saveJournal, type EntryRow } from './journal';
import { NAV_COUNTS_SQL, TAG_ITEMS_SQL, type NavCounts } from './overview';
import {
	MENTIONS_SQL,
	PEOPLE_TOP_SQL,
	SHARES_OF_ITEM_SQL,
	SHARES_SQL,
	SHARE_COUNT_SQL,
	shareText,
	type MentionRow,
	type PersonRow,
	type ShareRow
} from './people';
import { addProject } from './projects';
import {
	PEOPLE_FIND_SQL,
	SEARCH_SQL,
	TAGS_FIND_SQL,
	ftsQuery,
	type Hit,
	type TagHit
} from './search';
import {
	DELETED_SPACES_SQL,
	OPEN_SPACE_SQL,
	SPACES_SQL,
	addSpace,
	cleanSpaceName,
	deleteSpace,
	moveToSpace,
	openSpace,
	renameSpace,
	restoreSpace,
	type DeletedSpaceRow,
	spaceAccess,
	spaceIsShared,
	spaceShareText,
	spaceText,
	type SpaceRow
} from './spaces';
import { TAGS_ALL_SQL, deleteTag, renameTag, type TagRow } from './tags';
import { TODAY_SQL, addStep, todayParams, type TodoRow } from './tasks';
import {
	RUNNING_SQL,
	SESSIONS_BETWEEN_SQL,
	getCursor,
	startTimer,
	stopTimer,
	stopTimerIfGone,
	type SessionRow
} from './time';

const NOW = new Date(2026, 10, 20, 9, 24).getTime(); // Friday 20 November 2026
const TODAY = '2026-11-20';
const DEVICE = 'test-device';

const spacesOf = (db: Db) => db.query<SpaceRow>(SPACES_SQL);
const titlesToday = async (db: Db) =>
	(await db.query<TodoRow>(TODAY_SQL, todayParams(TODAY))).map((t) => t.title);

/** A database with two spaces. Personal is open and has a to-do, a note and a journal entry. */
async function twoSpaces() {
	const db = await openTestDb();
	const personal = (await spacesOf(db))[0].id;
	await addItem(db, DEVICE, {
		kind: 'todo',
		title: 'Water the plants',
		tags: ['home', 'weekly'],
		people: ['sam'],
		day: TODAY,
		at: NOW
	});
	await addItem(db, DEVICE, { kind: 'note', title: 'Surf trip ideas', tags: ['travel'], at: NOW });
	await saveJournal(db, DEVICE, TODAY, 'A slow morning at home.');
	const work = (await addSpace(db, DEVICE, 'Work', NOW))!;
	return { db, personal, work };
}

describe('spaces', () => {
	it('start with one space, Personal, which is open', async () => {
		const db = await openTestDb();
		const spaces = await spacesOf(db);
		expect(spaces.map((s) => [s.name, s.open, s.items])).toEqual([['Personal', 1, 0]]);
		expect(await db.query(OPEN_SPACE_SQL)).toEqual([{ id: spaces[0].id, name: 'Personal' }]);
	});

	it('put everything a database already had into the first space, and keep its search', async () => {
		const driver = createNodeDriver();
		await driver.open();
		const before = MIGRATIONS.filter((m) => m.version < 8);
		await migrate(driver, before);
		await driver.batch([
			{
				sql: `INSERT INTO items (id, kind, title, body, created_at, updated_at) VALUES ('n1', 'note', 'Trip notes', 'pack the tent', 1, 1)`
			},
			{
				sql: `INSERT INTO items (id, kind, title, created_at, updated_at) VALUES ('j1', 'journal', '', 2, 2)`
			},
			{ sql: `INSERT INTO journals (item_id, day) VALUES ('j1', '2026-11-19')` }
		]);
		expect(await migrate(driver, MIGRATIONS)).toBe(MIGRATIONS.length - before.length);
		const db = createDb(driver, { persistent: false, sqliteVersion: '' });

		const [space] = await spacesOf(db);
		expect(space).toMatchObject({ name: 'Personal', open: 1, items: 2, notes: 1 });
		expect(await db.query('SELECT id, space_id FROM all_items ORDER BY n')).toEqual([
			{ id: 'n1', space_id: space.id },
			{ id: 'j1', space_id: space.id }
		]);
		expect(await db.query('SELECT id FROM items ORDER BY n')).toEqual([{ id: 'n1' }, { id: 'j1' }]);
		expect(await db.query('SELECT day FROM journals')).toEqual([{ day: '2026-11-19' }]);
		const hits = await db.query<Hit>(SEARCH_SQL, [ftsQuery('tent')!, 5]);
		expect(hits.map((h) => h.id)).toEqual(['n1']);
		expect(await db.query('PRAGMA foreign_key_check')).toEqual([]);
	});

	it('are added with a name that no other space has, and can be renamed', async () => {
		const { db, work } = await twoSpaces();
		expect(await addSpace(db, DEVICE, '  work ')).toBeNull();
		expect(await addSpace(db, DEVICE, '   ')).toBeNull();
		expect(cleanSpaceName('  Side   projects ')).toBe('Side projects');

		expect(await renameSpace(db, DEVICE, work, 'personal')).toBe(false);
		expect(await renameSpace(db, DEVICE, work, 'Studio')).toBe(true);
		expect((await spacesOf(db)).map((s) => s.name)).toEqual(['Personal', 'Studio']);
		// Adding a space does not open it.
		expect((await spacesOf(db)).map((s) => s.open)).toEqual([1, 0]);
	});

	it('each hold their own to-dos, notes, counts and search', async () => {
		const { db, personal, work } = await twoSpaces();
		expect(await titlesToday(db)).toEqual(['Water the plants']);

		expect(await openSpace(db, work)).toBe(true);
		expect(await titlesToday(db)).toEqual([]);
		expect((await db.query<NavCounts>(NAV_COUNTS_SQL))[0]).toMatchObject({ tasks: 0, notes: 0 });
		expect(await db.query<Hit>(SEARCH_SQL, [ftsQuery('plants')!, 5])).toEqual([]);

		await addItem(db, DEVICE, {
			kind: 'todo',
			title: 'Send the plants invoice',
			day: TODAY,
			at: NOW
		});
		expect(await titlesToday(db)).toEqual(['Send the plants invoice']);
		const hits = await db.query<Hit>(SEARCH_SQL, [ftsQuery('plants')!, 5]);
		expect(hits.map((h) => h.title)).toEqual(['Send the plants invoice']);

		expect(await openSpace(db, personal)).toBe(true);
		expect(await titlesToday(db)).toEqual(['Water the plants']);
		expect((await db.query<NavCounts>(NAV_COUNTS_SQL))[0]).toMatchObject({ tasks: 1, notes: 1 });

		const spaces = await spacesOf(db);
		expect(spaces.map((s) => [s.name, s.open, s.todos, s.notes, s.items])).toEqual([
			['Personal', 1, 1, 1, 3],
			['Work', 0, 1, 0, 1]
		]);
		expect(spaceText(spaces[0])).toBe('1 to-do open · 1 note');
		expect(spaceText({ todos: 0, notes: 0, saved: 0, items: 0 })).toBe('empty');
		expect(await openSpace(db, 'no-such-space')).toBe(false);
	});

	it('write the space of a new item in the change log', async () => {
		const { db, work } = await twoSpaces();
		await openSpace(db, work);
		const id = await addItem(db, DEVICE, { kind: 'note', title: 'Roadmap', at: NOW });
		const log = await db.query<{ value: string }>(
			`SELECT value FROM change_log WHERE item_id = ? AND tbl = 'items' AND op = 'insert'`,
			[id]
		);
		expect(JSON.parse(log[0].value)).toMatchObject({ title: 'Roadmap', space_id: work });
	});

	it('each have their own journal entry for the same day', async () => {
		const { db, personal, work } = await twoSpaces();
		await openSpace(db, work);
		expect(await db.query<EntryRow>(ENTRY_SQL, [TODAY])).toEqual([]);
		await saveJournal(db, DEVICE, TODAY, 'Shipped the release.');
		await addItem(db, DEVICE, {
			kind: 'journal',
			title: 'Then a long lunch.',
			day: TODAY,
			at: NOW
		});
		expect((await db.query<EntryRow>(ENTRY_SQL, [TODAY]))[0].body).toBe(
			'Shipped the release.\n\nThen a long lunch.'
		);
		await openSpace(db, personal);
		expect((await db.query<EntryRow>(ENTRY_SQL, [TODAY]))[0].body).toBe('A slow morning at home.');
	});

	it('show the tags and the people of their own items only', async () => {
		const { db, work } = await twoSpaces();
		await openSpace(db, work);
		expect(await db.query<TagRow>(TAGS_ALL_SQL)).toEqual([]);
		expect(await db.query<TagHit>(TAGS_FIND_SQL, ['%', 5])).toEqual([]);
		expect(await db.query<PersonRow>(PEOPLE_TOP_SQL, [5])).toEqual([]);
		// A person is the same in every space, so "@sa" still finds Sam, to mention here.
		const found = await db.query<{ handle: string; n: number }>(PEOPLE_FIND_SQL, [
			'%sa%',
			'%sa%',
			5
		]);
		expect(found).toMatchObject([{ handle: 'sam', n: 0 }]);

		await addItem(db, DEVICE, {
			kind: 'note',
			title: 'Offsite',
			tags: ['travel'],
			people: ['sam']
		});
		expect((await db.query<TagRow>(TAGS_ALL_SQL)).map((t) => [t.name, t.total])).toEqual([
			['travel', 1]
		]);
		expect((await db.query<PersonRow>(PEOPLE_TOP_SQL, [5])).map((p) => [p.handle, p.n])).toEqual([
			['sam', 1]
		]);
		// A tag that the other space used first is found here all the same, with this space's count.
		expect(await db.query<TagHit>(TAGS_FIND_SQL, ['%', 5])).toEqual([{ name: 'travel', n: 1 }]);
		await addItem(db, DEVICE, { kind: 'todo', title: 'Pack', tags: ['home'], people: ['sam'] });
		expect(await db.query<TagHit>(TAGS_FIND_SQL, ['%', 5])).toEqual([
			{ name: 'home', n: 1 },
			{ name: 'travel', n: 1 }
		]);
		expect((await db.query<PersonRow>(PEOPLE_TOP_SQL, [5])).map((p) => [p.handle, p.n])).toEqual([
			['sam', 2]
		]);
	});

	it('keep a tag in the other space when it is deleted or renamed here', async () => {
		const { db, personal, work } = await twoSpaces();
		await openSpace(db, work);
		await addItem(db, DEVICE, { kind: 'note', title: 'Offsite', tags: ['travel', 'home'] });

		// Renamed in Work: the note here gets the new tag, and Personal keeps "travel".
		expect(await renameTag(db, DEVICE, 'travel', 'trips')).toBe('trips');
		expect((await db.query<TagRow>(TAGS_ALL_SQL)).map((t) => t.name).sort()).toEqual([
			'home',
			'trips'
		]);
		// Deleted in Work: it comes off one item, the one here.
		expect(await deleteTag(db, DEVICE, 'home')).toBe(1);

		await openSpace(db, personal);
		expect((await db.query<TagRow>(TAGS_ALL_SQL)).map((t) => t.name).sort()).toEqual([
			'home',
			'travel',
			'weekly'
		]);
		expect(
			(await db.query<{ title: string }>(TAG_ITEMS_SQL, ['travel'])).map((i) => i.title)
		).toEqual(['Surf trip ideas']);
		// A tag that only this space uses is renamed as before: the tag itself gets the new name.
		expect(await renameTag(db, DEVICE, 'weekly', 'every-week')).toBe('every-week');
		expect(await db.query(`SELECT name FROM tags WHERE name = 'weekly'`)).toEqual([]);
	});

	it('list what is shared for each space', async () => {
		const { db, work } = await twoSpaces();
		const todo = (await db.query<{ id: string }>(`SELECT id FROM items WHERE kind = 'todo'`))[0].id;
		const sam = (await db.query<{ id: string }>(`SELECT id FROM people WHERE handle = 'sam'`))[0]
			.id;
		// Sharing has no screen yet (it needs accounts), so the row is written as sync will write it.
		await db.write(
			[
				{
					sql: `INSERT INTO shares (id, item_id, person_id, role, created_at) VALUES ('s1', ?, ?, 'edit', 1)`,
					params: [todo, sam]
				}
			],
			['shares']
		);
		expect((await db.query<{ title: string }>(SHARES_SQL)).map((s) => s.title)).toEqual([
			'Water the plants'
		]);
		const [personalRow, workRow] = await spacesOf(db);
		expect(spaceShareText(personalRow)).toBe('1 item shared with 1 person');
		expect(spaceShareText(workRow)).toBe('Private, only you');

		await openSpace(db, work);
		expect(await db.query(SHARES_SQL)).toEqual([]);
	});

	/** Writes shares as sync will write them: sharing has no screen yet, it needs accounts. */
	const share = (
		db: Db,
		rows: [
			id: string,
			what: 'item' | 'space',
			of: string,
			person: string,
			role: string,
			fromMe: number
		][]
	) =>
		db.write(
			rows.map(([id, what, of, person, role, fromMe]) => ({
				sql: `INSERT INTO shares (id, ${what}_id, person_id, role, from_me, created_at)
					VALUES (?, ?, (SELECT id FROM people WHERE handle = ?), ?, ?, 1)`,
				params: [id, of, person, role, fromMe]
			})),
			['shares']
		);
	const whoSees = async (db: Db, itemId: string) =>
		shareText(await db.query<ShareRow>(SHARES_OF_ITEM_SQL, [itemId]));

	it('tell what you share from what is shared with you, and edit from read only', async () => {
		const { db, work } = await twoSpaces();
		const idOf = async (title: string) =>
			(await db.query<{ id: string }>(`SELECT id FROM items WHERE title = ?`, [title]))[0].id;
		const todo = await idOf('Water the plants');
		const note = await idOf('Surf trip ideas');
		await addItem(db, DEVICE, { kind: 'note', title: 'House rules', people: ['priya'], at: NOW });
		const rules = await idOf('House rules');
		await share(db, [
			['s1', 'item', todo, 'sam', 'edit', 1],
			['s2', 'item', note, 'sam', 'view', 1],
			['s3', 'item', note, 'priya', 'edit', 1],
			['s4', 'item', rules, 'priya', 'view', 0]
		]);

		expect(await whoSees(db, todo)).toBe('Shared with Sam · can edit');
		expect(await whoSees(db, note)).toBe('Shared with Priya (can edit) and Sam (read only)');
		expect(await whoSees(db, rules)).toBe('Priya shares this with you · read only');
		// A mention says whether the item is shared at all, with anybody.
		expect(
			(await db.query<MentionRow>(MENTIONS_SQL, ['sam'])).map((m) => [m.title, m.shared])
		).toEqual([['Water the plants', 1]]);
		expect((await db.query<MentionRow>(MENTIONS_SQL, ['priya']))[0].shared).toBe(1);
		// The list of the space has yours first, by person, then what is another person's.
		const listed = await db.query<ShareRow>(SHARES_SQL);
		expect(listed.map((s) => [s.name, s.from_me])).toEqual([
			['Priya', 1],
			['Sam', 1],
			['Sam', 1],
			['Priya', 0]
		]);
		expect(listed.filter((s) => s.name === 'Sam').map((s) => `${s.title}: ${s.role}`)).toEqual(
			expect.arrayContaining(['Water the plants: edit', 'Surf trip ideas: view'])
		);
		expect(listed[3]).toMatchObject({ title: 'House rules', role: 'view' });
		expect(await db.query(SHARE_COUNT_SQL)).toEqual([{ n: 4 }]);

		const [personalRow, workRow] = await spacesOf(db);
		expect(spaceShareText(personalRow)).toBe(
			'2 items shared with 2 people · 1 item shared with you'
		);
		expect(spaceIsShared(personalRow)).toBe(true);
		expect(spaceIsShared(workRow)).toBe(false);
		await openSpace(db, work);
		expect(await db.query(SHARE_COUNT_SQL)).toEqual([{ n: 0 }]);
	});

	it('share what is in an item with it: the steps of a project, and their steps', async () => {
		const { db } = await twoSpaces();
		const project = await addProject(db, DEVICE, { title: 'Move house', at: NOW });
		const step = await addItem(db, DEVICE, {
			kind: 'todo',
			title: 'Book the van',
			projectId: project,
			at: NOW
		});
		const inner = await addItem(db, DEVICE, {
			kind: 'todo',
			title: 'Compare prices',
			parentId: step,
			at: NOW
		});
		const other = (
			await db.query<{ id: string }>(`SELECT id FROM items WHERE title = 'Water the plants'`)
		)[0].id;
		await share(db, [['s1', 'item', project, 'sam', 'view', 1]]);

		expect(await whoSees(db, project)).toBe('Shared with Sam · read only');
		expect(await whoSees(db, step)).toBe('Shared with Sam · read only');
		expect(await whoSees(db, inner)).toBe('Shared with Sam · read only');
		expect(await whoSees(db, other)).toBe('Private, only you');
		// A step that is shared for editing too says the most that Sam can do, once.
		await share(db, [['s2', 'item', step, 'sam', 'edit', 1]]);
		expect(await whoSees(db, inner)).toBe('Shared with Sam · can edit');
		expect(await whoSees(db, project)).toBe('Shared with Sam · read only');
	});

	it('can be shared as a whole, by you or with you', async () => {
		const { db, personal, work } = await twoSpaces();
		const todo = (await db.query<{ id: string }>(`SELECT id FROM items WHERE kind = 'todo'`))[0].id;
		await share(db, [
			['s1', 'space', personal, 'sam', 'edit', 1],
			['s2', 'space', work, 'sam', 'view', 0]
		]);
		const [personalRow, workRow] = await spacesOf(db);
		expect(spaceAccess(personalRow)).toEqual([{ name: 'Sam', role: 'edit', from_me: 1 }]);
		expect(spaceShareText(personalRow)).toBe('Shared with Sam · can edit');
		expect(spaceShareText(workRow)).toBe('Sam shares this space with you · read only');
		expect(spaceIsShared(workRow)).toBe(true);
		// Everything in the space is covered, and what is added to it later too.
		expect(await whoSees(db, todo)).toBe('Shared with Sam · can edit');
		await openSpace(db, work);
		const roadmap = await addItem(db, DEVICE, { kind: 'note', title: 'Roadmap', at: NOW });
		expect(await whoSees(db, roadmap)).toBe('Sam shares this with you · read only');

		// A share is of an item or of a space, never of both and never of neither.
		await expect(
			db.write(
				[
					{
						sql: `INSERT INTO shares (id, person_id, created_at)
							VALUES ('s9', (SELECT id FROM people WHERE handle = 'sam'), 1)`
					}
				],
				['shares']
			)
		).rejects.toThrow();
		expect(spaceAccess((await spacesOf(db))[1])).toHaveLength(1);
	});

	it('are each a folder in the export, when there is more than one', async () => {
		const { db, work } = await twoSpaces();
		// One space with something in it and one empty: the folders are there all the same.
		expect((await buildExport(db)).map((f) => f.path)).toEqual([
			'personal/tasks/water-the-plants.md',
			'personal/notes/surf-trip-ideas.md',
			`personal/journal/${TODAY}.md`
		]);
		await openSpace(db, work);
		await addItem(db, DEVICE, { kind: 'note', title: 'Roadmap', at: NOW });
		// The export is of every space, whichever is open.
		expect((await buildExport(db)).map((f) => f.path)).toContain('work/notes/roadmap.md');
		expect((await buildExport(db)).map((f) => f.path)).toContain(
			'personal/notes/surf-trip-ideas.md'
		);
	});

	it('leave the timer going when another space is opened', async () => {
		const { db, work } = await twoSpaces();
		const todo = (await db.query<{ id: string }>(`SELECT id FROM items WHERE kind = 'todo'`))[0].id;
		await startTimer(db, DEVICE, todo, 'stopwatch', NOW);
		await openSpace(db, work);

		expect(await stopTimerIfGone(db, DEVICE, NOW + 60_000)).toBe(false);
		const running = await db.query<SessionRow>(RUNNING_SQL);
		expect(running).toMatchObject([{ item_id: todo, title: 'Water the plants' }]);
		expect((await getCursor(db))?.itemId).toBe(todo);

		// The time belongs to the space of its to-do: Work's day has none of it.
		await stopTimer(db, DEVICE, NOW + 120_000);
		expect(await db.query(SESSIONS_BETWEEN_SQL, [NOW - 1, NOW + 1])).toEqual([]);
	});

	it('are deleted with everything in them, but never the last one', async () => {
		const { db, personal, work } = await twoSpaces();
		const todo = (await db.query<{ id: string }>(`SELECT id FROM items WHERE kind = 'todo'`))[0].id;

		// The timer is on a to-do of Personal: it has to be stopped first.
		await startTimer(db, DEVICE, todo, 'stopwatch', NOW);
		expect(await deleteSpace(db, DEVICE, personal)).toBe('timer');
		await stopTimer(db, DEVICE, NOW + 1000);

		// Deleting the open space opens another one.
		expect(await deleteSpace(db, DEVICE, personal)).toBe('ok');
		expect((await spacesOf(db)).map((s) => [s.name, s.open])).toEqual([['Work', 1]]);
		expect(await titlesToday(db)).toEqual([]);
		expect(await buildExport(db)).toEqual([]);
		// Nothing is removed from the database.
		expect(await db.query(`SELECT COUNT(*) AS n FROM all_items`)).toEqual([{ n: 3 }]);

		expect(await deleteSpace(db, DEVICE, work)).toBe('last');
		expect(await deleteSpace(db, DEVICE, personal)).toBe('gone');
		// A name is free again once its space is deleted.
		expect(await addSpace(db, DEVICE, 'Personal')).not.toBeNull();
	});

	it('tell every question on screen to be asked again when another space is opened', async () => {
		const { db, work } = await twoSpaces();
		let asked = 0;
		const off = db.subscribe(['todos'], () => asked++);
		await openSpace(db, work);
		await Promise.resolve();
		expect(asked).toBe(1);
		off();
	});

	it('bring a deleted space back with what was in it, under a name that is free', async () => {
		const { db, personal, work } = await twoSpaces();
		expect(await deleteSpace(db, DEVICE, personal)).toBe('ok');
		const gone = await db.query<DeletedSpaceRow>(DELETED_SPACES_SQL);
		expect(gone.map((s) => [s.id, s.name, s.items])).toEqual([[personal, 'Personal', 3]]);

		expect(await restoreSpace(db, DEVICE, personal)).toBe('Personal');
		expect(await db.query(DELETED_SPACES_SQL)).toEqual([]);
		// It is back, and it is not opened.
		expect((await spacesOf(db)).map((s) => [s.name, s.open, s.items])).toEqual([
			['Work', 1, 0],
			['Personal', 0, 3]
		]);
		await openSpace(db, personal);
		expect(await titlesToday(db)).toEqual(['Water the plants']);

		// Its name was taken while it was gone.
		expect(await deleteSpace(db, DEVICE, work)).toBe('ok');
		await addSpace(db, DEVICE, 'Work');
		expect(await restoreSpace(db, DEVICE, work)).toBe('Work (restored)');
		expect(await restoreSpace(db, DEVICE, work)).toBeNull();
		expect(await restoreSpace(db, DEVICE, 'no-such-space')).toBeNull();
	});

	it('move an item to another space with what is under it, and with its tags', async () => {
		const { db, personal, work } = await twoSpaces();
		const [todo] = await db.query<TodoRow>(TODAY_SQL, todayParams(TODAY));
		const step = (await addStep(db, DEVICE, todo.id, 'Fill the can'))!;
		const project = await addProject(db, DEVICE, { title: 'Garden' });
		const inProject = await addItem(db, DEVICE, {
			kind: 'todo',
			title: 'Buy soil',
			projectId: project,
			at: NOW
		});

		expect(await moveToSpace(db, DEVICE, todo.id, work)).toBe('ok');
		expect(await moveToSpace(db, DEVICE, todo.id, work)).toBe('same');
		expect(await moveToSpace(db, DEVICE, todo.id, 'no-such-space')).toBe('gone');
		expect(await titlesToday(db)).toEqual([]);
		const where = async (id: string) =>
			(await db.query<{ space_id: string }>('SELECT space_id FROM all_items WHERE id = ?', [id]))[0]
				.space_id;
		expect(await where(step)).toBe(work);

		// A project takes its to-dos with it.
		expect(await moveToSpace(db, DEVICE, project, work)).toBe('ok');
		expect(await where(inProject)).toBe(work);

		// The journal entry of a day stays in its space.
		const [entry] = await db.query<{ id: string }>(`SELECT id FROM items WHERE kind = 'journal'`);
		expect(await moveToSpace(db, DEVICE, entry.id, work)).toBe('journal');

		await openSpace(db, work);
		expect(await titlesToday(db)).toEqual(['Water the plants']);
		const tags = await db.query<TagHit>(TAGS_FIND_SQL, ['%', 9]);
		expect(tags.map((t) => t.name).sort()).toEqual(['home', 'weekly']);

		// A step that is moved alone leaves the to-do it was under, and a to-do leaves its project.
		expect(await moveToSpace(db, DEVICE, step, personal)).toBe('ok');
		expect(await moveToSpace(db, DEVICE, inProject, personal)).toBe('ok');
		expect(
			await db.query(
				`SELECT i.parent_id, t.project_id FROM all_items i JOIN todos t ON t.item_id = i.id
				WHERE i.id IN (?, ?)`,
				[step, inProject]
			)
		).toEqual([
			{ parent_id: null, project_id: null },
			{ parent_id: null, project_id: null }
		]);
	});
});
