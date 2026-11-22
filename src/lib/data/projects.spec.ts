import { describe, expect, it } from 'vitest';
import type { Db } from '#lib/db/driver.js';
import { openTestDb } from '#lib/db/test-db.js';
import { addItem } from './add';
import { LINKS_FROM_SQL, type LinkedRow } from './items';
import {
	PROJECTS_SQL,
	PROJECT_SECTIONS_SQL,
	PROJECT_SQL,
	addProject,
	addSection,
	deleteProject,
	matchProject,
	moveSection,
	nextByProject,
	projectSlug,
	projectState,
	removeSection,
	sectionsLine,
	todoToProject,
	updateProject,
	type ProjectRow,
	type SectionRow
} from './projects';
import {
	HISTORY_SQL,
	PROJECTS_OPEN_SQL,
	PROJECT_TODOS_SQL,
	SOMEDAY_SQL,
	TODAY_SQL,
	UPCOMING_SQL,
	ONE_SQL,
	STEPS_SQL,
	addStep,
	historyLines,
	moveTodo,
	nestOut,
	nestUnder,
	setDone,
	stepsParams,
	todayParams,
	updateTodo,
	type ChangeRow,
	type TodoRow
} from './tasks';
import { toDay } from '#lib/utils/dates.js';

const DEVICE = 'test-device';
const NOW = new Date(2026, 10, 20, 9, 24).getTime();
const TODAY = '2026-11-20';

const titles = (rows: { title: string }[]) => rows.map((r) => r.title);
const sectionsOf = (db: Db, id: string) => db.query<SectionRow>(PROJECT_SECTIONS_SQL, [id]);

/** "Lisbon trip" with three sections and a few to-dos. */
async function trip(db: Db) {
	const id = await addProject(db, DEVICE, {
		title: 'Lisbon trip, January',
		goal: 'A week away.',
		dueDay: '2027-01-13',
		tags: ['travel'],
		people: ['sam'],
		sections: ['Decide', 'Book', 'Before leaving'],
		at: NOW
	});
	const [decide, book, before] = await sectionsOf(db, id);
	const todo = (title: string, sectionId: string, more: object = {}) =>
		addItem(db, DEVICE, { kind: 'todo', title, projectId: id, sectionId, at: NOW, ...more });
	const dates = await todo('Pick the dates', decide.id);
	const flights = await todo('Book flights', book.id, { day: '2026-11-22', durationMin: 45 });
	const car = await todo('Rent a car', book.id, { durationMin: 20 });
	const pack = await todo('Pack', before.id);
	return { id, decide, book, before, dates, flights, car, pack };
}

describe('a project', () => {
	it('keeps its to-dos in its sections, in order, and counts the done ones', async () => {
		const db = await openTestDb();
		const { id, dates } = await trip(db);
		await setDone(db, DEVICE, dates, true);

		const p = (await db.query<ProjectRow>(PROJECT_SQL, [id]))[0];
		expect([p.title, p.body, p.due_day, p.tags, p.people]).toEqual([
			'Lisbon trip, January',
			'A week away.',
			'2027-01-13',
			'travel',
			'sam'
		]);
		expect([p.todos, p.todos_done, p.left_min]).toEqual([4, 1, 65]);
		expect(projectState(p)).toBe('active');

		const sections = await sectionsOf(db, id);
		expect(sectionsLine(sections)).toBe('Decide 1/1 · Book 0/2 · Before leaving 0/1');
		expect(titles(await db.query<TodoRow>(PROJECT_TODOS_SQL, [id]))).toEqual([
			'Pick the dates',
			'Book flights',
			'Rent a car',
			'Pack'
		]);
		const next = nextByProject(await db.query<TodoRow>(PROJECTS_OPEN_SQL));
		expect(next.get(id)?.title).toBe('Book flights');
	});

	it('shows a to-do on a day only when the to-do has one, and never in someday', async () => {
		const db = await openTestDb();
		await trip(db);
		expect(titles(await db.query<TodoRow>(TODAY_SQL, todayParams(TODAY)))).toEqual([]);
		const week = await db.query<TodoRow>(UPCOMING_SQL, [TODAY, '2026-11-26']);
		expect(week.map((t) => [t.title, t.project])).toEqual([
			['Book flights', 'Lisbon trip, January']
		]);
		expect(await db.query(SOMEDAY_SQL)).toEqual([]);
	});

	it('does not count the steps of its to-dos as to-dos', async () => {
		const db = await openTestDb();
		const { id, flights } = await trip(db);
		await addStep(db, DEVICE, flights, 'Check bag fees', NOW);
		const p = (await db.query<ProjectRow>(PROJECT_SQL, [id]))[0];
		expect(p.todos).toBe(4);
	});

	it('can change its sections: add, move, and take one away', async () => {
		const db = await openTestDb();
		const { id, book, before, car } = await trip(db);
		await addSection(db, DEVICE, id, 'After');
		await moveSection(db, DEVICE, id, before.id, -1);
		expect(titles((await sectionsOf(db, id)).map((s) => ({ title: s.name })))).toEqual([
			'Decide',
			'Before leaving',
			'Book',
			'After'
		]);
		// A section that goes leaves its to-dos in the project, first in the list.
		await removeSection(db, DEVICE, id, book.id);
		const todos = await db.query<TodoRow>(PROJECT_TODOS_SQL, [id]);
		expect(titles(todos)).toEqual(['Book flights', 'Rent a car', 'Pick the dates', 'Pack']);
		expect(todos.find((t) => t.id === car)?.section_id).toBeNull();
	});

	it('can be put away for someday, marked done, and deleted with its to-dos', async () => {
		const db = await openTestDb();
		const { id } = await trip(db);
		await updateProject(db, DEVICE, id, { status: 'someday' });
		let p = (await db.query<ProjectRow>(PROJECT_SQL, [id]))[0];
		expect(projectState(p)).toBe('someday');
		await updateProject(db, DEVICE, id, { done: true });
		p = (await db.query<ProjectRow>(PROJECT_SQL, [id]))[0];
		expect(projectState(p)).toBe('done');

		await deleteProject(db, DEVICE, id);
		expect(await db.query(PROJECTS_SQL)).toEqual([]);
		expect(await db.query<TodoRow>(UPCOMING_SQL, [TODAY, '2026-11-26'])).toEqual([]);
	});

	it('lets a to-do move in and out', async () => {
		const db = await openTestDb();
		const { id, book } = await trip(db);
		const loose = await addItem(db, DEVICE, { kind: 'todo', title: 'Buy a guide book', at: NOW });
		await updateTodo(db, DEVICE, loose, { project_id: id, section_id: book.id });
		expect(titles(await db.query<TodoRow>(PROJECT_TODOS_SQL, [id]))).toContain('Buy a guide book');
		await updateTodo(db, DEVICE, loose, { project_id: null });
		const row = (await db.query<TodoRow>(TODAY_SQL, todayParams(TODAY)))[0];
		expect([row.title, row.project_id, row.section_id]).toEqual(['Buy a guide book', null, null]);
	});
});

describe('nesting and order in a project', () => {
	const project = async (db: Db, id: string) => (await db.query<ProjectRow>(PROJECT_SQL, [id]))[0];
	const todosOf = async (db: Db, id: string) =>
		titles(await db.query<TodoRow>(PROJECT_TODOS_SQL, [id]));
	const one = async (db: Db, id: string) => (await db.query<TodoRow>(ONE_SQL, [id]))[0];

	it('a to-do put under another is its step, and is counted once', async () => {
		const db = await openTestDb();
		const { id, flights, car, book } = await trip(db);
		expect(await nestUnder(db, DEVICE, car, flights)).toBe(true);
		expect((await project(db, id)).todos).toBe(3);
		expect(await todosOf(db, id)).toEqual(['Pick the dates', 'Book flights', 'Pack']);
		expect(sectionsLine(await sectionsOf(db, id))).toBe(
			'Decide 0/1 · Book 0/1 · Before leaving 0/1'
		);
		expect([(await one(db, car)).project_id, (await one(db, car)).section_id]).toEqual([
			null,
			null
		]);

		// Moved out again, it is back in the project, in the section of the to-do it was under.
		expect(await nestOut(db, DEVICE, car)).toBe(true);
		const back = await one(db, car);
		expect([back.project_id, back.section_id, back.due_day]).toEqual([id, book.id, '2026-11-22']);
		expect((await project(db, id)).todos).toBe(4);
		// It is in its section again, last there.
		expect(await todosOf(db, id)).toEqual(['Pick the dates', 'Book flights', 'Rent a car', 'Pack']);
	});

	it('a step made in a project comes out into the project, not out of it', async () => {
		const db = await openTestDb();
		const { id, pack, before } = await trip(db);
		const step = (await addStep(db, DEVICE, pack, 'Find the adapter', NOW))!;
		await nestOut(db, DEVICE, step);
		const out = await one(db, step);
		expect([out.project_id, out.section_id, out.parent_id]).toEqual([id, before.id, null]);
		// It has no day, like the to-do it was under, and it is not lost to Someday.
		expect(await db.query(SOMEDAY_SQL)).toEqual([]);
		expect(await todosOf(db, id)).toContain('Find the adapter');
	});

	it('keeps the order that is given to the to-dos of a section and to steps', async () => {
		const db = await openTestDb();
		const { id, flights, car, dates } = await trip(db);
		expect(await moveTodo(db, DEVICE, car, -1)).toBe(true);
		expect(await todosOf(db, id)).toEqual(['Pick the dates', 'Rent a car', 'Book flights', 'Pack']);
		// It is first in its section now. The section before it is another list.
		expect(await moveTodo(db, DEVICE, car, -1)).toBe(false);
		expect(await moveTodo(db, DEVICE, dates, 1)).toBe(false);
		expect(await moveTodo(db, DEVICE, car, 1)).toBe(true);
		expect(await todosOf(db, id)).toEqual(['Pick the dates', 'Book flights', 'Rent a car', 'Pack']);

		const a = (await addStep(db, DEVICE, flights, 'Compare prices', NOW))!;
		const b = (await addStep(db, DEVICE, flights, 'Check bag fees', NOW + 1))!;
		await addStep(db, DEVICE, flights, 'Pay', NOW + 2);
		expect(await moveTodo(db, DEVICE, b, -1)).toBe(true);
		const steps = await db.query<TodoRow>(STEPS_SQL, stepsParams([flights]));
		expect(titles(steps)).toEqual(['Check bag fees', 'Compare prices', 'Pay']);
		expect(await moveTodo(db, DEVICE, a, 1)).toBe(true);
		expect(titles(await db.query<TodoRow>(STEPS_SQL, stepsParams([flights])))).toEqual([
			'Check bag fees',
			'Pay',
			'Compare prices'
		]);
		// Moving is not an edit of the to-do.
		const log = await db.query<ChangeRow>(HISTORY_SQL, [b]);
		expect(log.some((c) => c.col === 'position')).toBe(false);

		// A to-do in no project and under no to-do is in a list of days: time gives its order.
		const loose = await addItem(db, DEVICE, { kind: 'todo', title: 'Loose', day: TODAY, at: NOW });
		expect(await moveTodo(db, DEVICE, loose, 1)).toBe(false);
	});

	it('keeps its to-dos out of the lists of days while it is put off or done', async () => {
		const db = await openTestDb();
		const { id, pack } = await trip(db);
		await updateTodo(db, DEVICE, pack, { due_day: TODAY });
		const today = async () => titles(await db.query<TodoRow>(TODAY_SQL, todayParams(TODAY)));
		const week = async () => titles(await db.query<TodoRow>(UPCOMING_SQL, [TODAY, '2026-11-26']));
		expect([await today(), await week()]).toEqual([['Pack'], ['Book flights']]);

		await updateProject(db, DEVICE, id, { status: 'someday' });
		expect([await today(), await week()]).toEqual([[], []]);
		await updateProject(db, DEVICE, id, { status: 'active' });
		expect([await today(), await week()]).toEqual([['Pack'], ['Book flights']]);

		// What was done today still shows as done today, whatever the project is now.
		await setDone(db, DEVICE, pack, true, new Date(2026, 10, 20, 10, 0).getTime());
		await updateProject(db, DEVICE, id, { done: true });
		expect([await today(), await week()]).toEqual([['Pack'], []]);
	});
});

describe('a to-do that becomes a project', () => {
	it('keeps its ID, tags and history, and its steps become the to-dos', async () => {
		const db = await openTestDb();
		const note = await addItem(db, DEVICE, { kind: 'note', title: 'Office ideas', at: NOW });
		const move = await addItem(db, DEVICE, {
			kind: 'todo',
			title: 'Move the home office',
			tags: ['home'],
			parentId: note,
			at: NOW
		});
		await addStep(db, DEVICE, move, 'Measure the wall', NOW + 1);
		const order = await addStep(db, DEVICE, move, 'Order the shelves', NOW + 2);
		await addStep(db, DEVICE, order!, 'Pick the wood', NOW + 3);

		expect(await todoToProject(db, DEVICE, move)).toBe(true);

		const p = (await db.query<ProjectRow>(PROJECT_SQL, [move]))[0];
		expect([p.title, p.tags, p.due_day, p.todos]).toEqual([
			'Move the home office',
			'home',
			TODAY,
			2
		]);
		const todos = await db.query<TodoRow>(PROJECT_TODOS_SQL, [move]);
		expect(todos.map((t) => [t.title, t.parent_id, t.steps])).toEqual([
			['Measure the wall', null, 0],
			['Order the shelves', null, 1]
		]);
		// It is no longer a to-do of the day, and the note it was written in is now a link.
		expect(await db.query<TodoRow>(TODAY_SQL, todayParams(TODAY))).toEqual([]);
		const links = await db.query<LinkedRow>(LINKS_FROM_SQL, [move]);
		expect(links.map((l) => l.title)).toEqual(['Office ideas']);
		const history = historyLines(await db.query<ChangeRow>(HISTORY_SQL, [move]), TODAY, (ms) =>
			toDay(new Date(ms))
		);
		expect(history.map((h) => h.text)).toContain('Made a project');

		// A to-do of a project can become a project too. Something that is not a to-do cannot.
		expect(await todoToProject(db, DEVICE, todos[1].id)).toBe(true);
		const deep = await db.query<TodoRow>(PROJECT_TODOS_SQL, [todos[1].id]);
		expect(await todoToProject(db, DEVICE, 'nobody')).toBe(false);
		expect(titles(deep)).toEqual(['Pick the wood']);
	});
});

describe('the name after "+"', () => {
	it('is the project name in lower case with dashes, and finds the nearest project', () => {
		expect(projectSlug('Lisbon trip, January')).toBe('lisbon-trip-january');
		const projects = [
			{ title: 'Lisbon trip, January' },
			{ title: 'Dua Cerbo: sync' },
			{ title: 'Sync' }
		];
		expect(matchProject('lisbon-trip', projects)?.title).toBe('Lisbon trip, January');
		expect(matchProject('sync', projects)?.title).toBe('Sync');
		expect(matchProject('dua', projects)?.title).toBe('Dua Cerbo: sync');
		expect(matchProject('january', projects)?.title).toBe('Lisbon trip, January');
		expect(matchProject('garden', projects)).toBeNull();
	});
});
